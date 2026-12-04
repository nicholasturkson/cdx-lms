import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import express from 'express';
import {GoogleGenAI, Type} from '@google/genai';
import {z} from 'zod';
import {
  ADMIN_PERMISSION_KEYS,
  type AdminCommandOverview,
  type AdmissionApplication,
  type ApprovalWorkflowItem,
  type AutomationRule,
  type ClassCurriculum,
  type CounsellorCaseNote,
  type CurriculumMapEntry,
  type DisciplineIncident,
  type ExamTimetableEntry,
  type FacilityAsset,
  type FrontOfficeEnquiry,
  type FrontOfficeVisitor,
  type ItHelpdeskTicket,
  type MaintenanceWorkOrder,
  type NurseClinicVisit,
  type OrgHierarchyNode,
  type RecruitmentCandidate,
  type RecruitmentVacancy,
  type SchoolBranch,
  type SchoolLevel,
  type SecurityPrivacySettings,
  type StaffHrProfile,
  type StaffPerformanceAppraisal,
  type TimetableClash,
  type TransportGateLog,
  type UnifiedMessageRecord,
  type UserRole,
} from '../shared/types.ts';
import {type AuthenticatedRequest, hashPassword, requireAuth, requireRole} from './auth.ts';
import {appendAuditLog, generateMomoRef} from './domain.ts';

const ADMIN_LEADERSHIP_ROLES: UserRole[] = ['proprietor', 'head_principal', 'school_admin', 'school_owner'];
const STAFF_ROLES: UserRole[] = [
  'proprietor',
  'head_principal',
  'school_admin',
  'bursar',
  'teacher',
  'proctor',
  'school_owner',
];
const FAMILY_CUSTODIAN_ROLES: UserRole[] = ['head_principal', 'school_admin'];

function getUserPermissions(db: Database.Database, userId: string, schoolId: string): string[] {
  const row = db
    .prepare(`SELECT permissions_json FROM users WHERE id = ? AND school_id = ?`)
    .get(userId, schoolId) as {permissions_json?: string} | undefined;
  if (!row?.permissions_json) return [];
  try {
    const parsed = JSON.parse(row.permissions_json);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

function canAccessConfidentialScope(
  db: Database.Database,
  req: AuthenticatedRequest,
  permissionKey: 'view_counsellor_notes' | 'view_clinic_records',
): boolean {
  const auth = req.auth;
  if (!auth) return false;
  if (ADMIN_LEADERSHIP_ROLES.includes(auth.role)) return true;
  if (auth.role === 'parent' || auth.role === 'student') return false;
  const perms = getUserPermissions(db, auth.id, auth.schoolId);
  return perms.includes(permissionKey);
}

function getRequestDeviceInfo(req: express.Request): string {
  const ua = String(req.headers['user-agent'] ?? 'Web Client').slice(0, 120);
  const customDevice = typeof req.headers['x-device-label'] === 'string' ? req.headers['x-device-label'].slice(0, 60) : '';
  return customDevice || ua;
}

function computeTimetableClashes(db: Database.Database, schoolId: string): TimetableClash[] {
  const rows = db
    .prepare(
      `SELECT t.*, c.name as class_name
       FROM timetable_slots t
       LEFT JOIN classes c ON t.class_id = c.id AND c.school_id = t.school_id
       WHERE t.school_id = ?
       ORDER BY t.day_of_week, t.start_time`,
    )
    .all(schoolId) as Array<Record<string, unknown>>;

  const clashes: TimetableClash[] = [];
  const toMinutes = (hhmm: string): number => {
    const [h, m] = hhmm.split(':').map((n) => Number(n));
    return (Number.isFinite(h) ? h : 0) * 60 + (Number.isFinite(m) ? m : 0);
  };

  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      const a = rows[i];
      const b = rows[j];
      if (String(a.day_of_week) !== String(b.day_of_week)) continue;
      const aStart = toMinutes(String(a.start_time));
      const aEnd = toMinutes(String(a.end_time));
      const bStart = toMinutes(String(b.start_time));
      const bEnd = toMinutes(String(b.end_time));
      const overlaps = aStart < bEnd && bStart < aEnd;
      if (!overlaps) continue;

      const summaryA = `${String(a.class_name ?? a.class_id)} · ${String(a.subject)} (${String(a.start_time)}–${String(a.end_time)})`;
      const summaryB = `${String(b.class_name ?? b.class_id)} · ${String(b.subject)} (${String(b.start_time)}–${String(b.end_time)})`;
      const windowLabel = `${String(a.start_time)}–${String(a.end_time)} vs ${String(b.start_time)}–${String(b.end_time)}`;

      if (String(a.room).trim().toLowerCase() === String(b.room).trim().toLowerCase() && String(a.room).trim()) {
        clashes.push({
          id: `clsh_rm_${String(a.id)}_${String(b.id)}`,
          clashType: 'room',
          dayOfWeek: String(a.day_of_week),
          timeWindow: windowLabel,
          resourceName: String(a.room),
          slotIds: [String(a.id), String(b.id)],
          slotDescriptions: [summaryA, summaryB],
          severity: 'high',
        });
      }
      if (
        String(a.teacher_name).trim().toLowerCase() === String(b.teacher_name).trim().toLowerCase() &&
        String(a.teacher_name).trim()
      ) {
        clashes.push({
          id: `clsh_tch_${String(a.id)}_${String(b.id)}`,
          clashType: 'teacher',
          dayOfWeek: String(a.day_of_week),
          timeWindow: windowLabel,
          resourceName: String(a.teacher_name),
          slotIds: [String(a.id), String(b.id)],
          slotDescriptions: [summaryA, summaryB],
          severity: 'high',
        });
      }
      if (String(a.class_id) === String(b.class_id)) {
        clashes.push({
          id: `clsh_cls_${String(a.id)}_${String(b.id)}`,
          clashType: 'class',
          dayOfWeek: String(a.day_of_week),
          timeWindow: windowLabel,
          resourceName: String(a.class_name ?? a.class_id),
          slotIds: [String(a.id), String(b.id)],
          slotDescriptions: [summaryA, summaryB],
          severity: 'medium',
        });
      }
    }
  }
  return clashes;
}

function mapAdmissionRow(row: Record<string, unknown>): AdmissionApplication {
  let docs = {birthCert: 'Pending', idCard: 'Pending', previousResults: 'Pending', passportPhoto: 'Pending'};
  try {
    docs = {...docs, ...(JSON.parse(String(row.documents_json || '{}')) as typeof docs)};
  } catch {
    // ignore malformed json
  }
  let orientation = {uniformIssued: false, booksIssued: false, deviceIssued: false, idCardPrinted: false};
  try {
    orientation = {...orientation, ...(JSON.parse(String(row.orientation_json || '{}')) as typeof orientation)};
  } catch {
    // ignore malformed json
  }

  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    branchId: row.branch_id ? String(row.branch_id) : null,
    branchName: row.branch_name ? String(row.branch_name) : 'Main Campus',
    applicationNo: String(row.application_no),
    stepCompleted: Number(row.step_completed ?? 1),
    status: String(row.status) as AdmissionApplication['status'],
    firstName: String(row.first_name ?? ''),
    lastName: String(row.last_name ?? ''),
    gender: row.gender === 'M' ? 'M' : 'F',
    dob: String(row.dob ?? ''),
    previousSchool: String(row.previous_school ?? ''),
    targetLevel: String(row.target_level ?? 'Primary') as SchoolLevel,
    targetClassId: String(row.target_class_id ?? ''),
    targetClassName: row.target_class_name ? String(row.target_class_name) : 'Unassigned',
    curriculumPreference: (row.curriculum_preference ? String(row.curriculum_preference) : 'GES') as ClassCurriculum,
    programme: String(row.programme ?? ''),
    guardianName: String(row.guardian_name ?? ''),
    guardianPhone: String(row.guardian_phone ?? ''),
    guardianEmail: String(row.guardian_email ?? ''),
    guardianRelationship: String(row.guardian_relationship ?? 'Mother'),
    emergencyContactName: String(row.emergency_contact_name ?? ''),
    emergencyContactPhone: String(row.emergency_contact_phone ?? ''),
    medicalConditions: String(row.medical_conditions ?? ''),
    specialNeeds: String(row.special_needs ?? ''),
    documents: docs,
    duplicateWarning: String(row.duplicate_warning ?? ''),
    interviewDate: String(row.interview_date ?? ''),
    interviewTime: String(row.interview_time ?? ''),
    interviewVenue: String(row.interview_venue ?? ''),
    assessmentScore: row.assessment_score === null || row.assessment_score === undefined ? null : Number(row.assessment_score),
    decisionNote: String(row.decision_note ?? ''),
    offerLetterIssuedAt: row.offer_letter_issued_at ? String(row.offer_letter_issued_at) : null,
    registrationFeeGhs: Number(row.registration_fee_ghs ?? 150),
    feePaymentStatus: row.fee_payment_status === 'paid' ? 'paid' : 'unpaid',
    feePaymentChannel: String(row.fee_payment_channel ?? ''),
    feeReceiptNo: String(row.fee_receipt_no ?? ''),
    consentPhoto: Boolean(row.consent_photo),
    consentData: Boolean(row.consent_data),
    consentTrips: Boolean(row.consent_trips),
    consentSignature: String(row.consent_signature ?? ''),
    enrolledStudentId: row.enrolled_student_id ? String(row.enrolled_student_id) : null,
    provisionedStudentEmail: String(row.provisioned_student_email ?? ''),
    provisionedParentEmail: String(row.provisioned_parent_email ?? ''),
    linkedExistingParent: Boolean(row.linked_existing_parent),
    orientationChecklist: orientation,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function detectApplicantDuplicates(
  db: Database.Database,
  schoolId: string,
  firstName: string,
  lastName: string,
  dob: string,
  guardianPhone: string,
  excludeApplicationId?: string,
): string {
  const fn = firstName.trim().toLowerCase();
  const ln = lastName.trim().toLowerCase();
  const phone = guardianPhone.trim();
  const warnings: string[] = [];

  if (fn && ln) {
    const existingStudent = db
      .prepare(
        `SELECT student_code, first_name, last_name FROM students
         WHERE school_id = ? AND LOWER(first_name) = ? AND LOWER(last_name) = ? AND dob = ?`,
      )
      .get(schoolId, fn, ln, dob) as {student_code: string; first_name: string; last_name: string} | undefined;
    if (existingStudent) {
      warnings.push(`Matches enrolled learner ${existingStudent.first_name} ${existingStudent.last_name} (${existingStudent.student_code})`);
    }

    const existingApp = db
      .prepare(
        `SELECT id, application_no, first_name, last_name FROM admission_applications
         WHERE school_id = ? AND LOWER(first_name) = ? AND LOWER(last_name) = ? AND dob = ?`,
      )
      .get(schoolId, fn, ln, dob) as {id: string; application_no: string; first_name: string; last_name: string} | undefined;
    if (existingApp && existingApp.id !== excludeApplicationId) {
      warnings.push(`Repeat applicant detected (${existingApp.application_no})`);
    }
  }

  if (phone.length >= 9) {
    const siblingStudent = db
      .prepare(`SELECT COUNT(*) as c FROM students WHERE school_id = ? AND guardian_phone = ?`)
      .get(schoolId, phone) as {c: number};
    if (siblingStudent.c > 0 && warnings.length === 0) {
      warnings.push(`Guardian phone matches ${siblingStudent.c} existing enrolled sibling(s) — auto-linking available`);
    }
  }
  return warnings.join(' · ');
}

function buildCommandOverview(db: Database.Database, schoolId: string, branchId: string | null): AdminCommandOverview {
  const today = new Date().toISOString().slice(0, 10);

  const studentQuery = branchId
    ? `SELECT COUNT(*) as c FROM students WHERE school_id = ? AND status = 'active' AND branch_id = ?`
    : `SELECT COUNT(*) as c FROM students WHERE school_id = ? AND status = 'active'`;
  const totalEnrolledStudents = (
    (branchId ? db.prepare(studentQuery).get(schoolId, branchId) : db.prepare(studentQuery).get(schoolId)) as {c: number}
  ).c;

  const attRows = (
    branchId
      ? db
          .prepare(
            `SELECT a.status, COUNT(*) as c
             FROM attendance a
             JOIN students s ON a.student_id = s.id AND s.school_id = a.school_id
             WHERE a.school_id = ? AND a.date = ? AND s.branch_id = ?
             GROUP BY a.status`,
          )
          .all(schoolId, today, branchId)
      : db
          .prepare(`SELECT status, COUNT(*) as c FROM attendance WHERE school_id = ? AND date = ? GROUP BY status`)
          .all(schoolId, today)
  ) as Array<{status: string; c: number}>;

  const markedTodayCount = attRows.reduce((s, r) => s + r.c, 0);
  const presentTodayCount = attRows
    .filter((r) => r.status === 'present' || r.status === 'late')
    .reduce((s, r) => s + r.c, 0);
  const attendanceTodayPct = markedTodayCount > 0 ? Math.round((presentTodayCount / markedTodayCount) * 100) : 100;

  const feeRow = (
    branchId
      ? db
          .prepare(
            `SELECT COALESCE(SUM(f.amount_due_ghs), 0) as due, COALESCE(SUM(f.amount_paid_ghs), 0) as paid, COALESCE(SUM(f.balance_ghs), 0) as balance
             FROM fee_invoices f
             JOIN students s ON f.student_id = s.id AND s.school_id = f.school_id
             WHERE f.school_id = ? AND s.branch_id = ?`,
          )
          .get(schoolId, branchId)
      : db
          .prepare(
            `SELECT COALESCE(SUM(amount_due_ghs), 0) as due, COALESCE(SUM(amount_paid_ghs), 0) as paid, COALESCE(SUM(balance_ghs), 0) as balance
             FROM fee_invoices WHERE school_id = ?`,
          )
          .get(schoolId)
  ) as {due: number; paid: number; balance: number};

  const pendingApplicationsCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM admission_applications WHERE school_id = ? AND status NOT IN ('enrolled', 'declined')`,
      )
      .get(schoolId) as {c: number}
  ).c;

  const waitlistCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM admission_applications WHERE school_id = ? AND status = 'waitlisted'`)
      .get(schoolId) as {c: number}
  ).c;

  const openTicketsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM it_helpdesk_tickets WHERE school_id = ? AND status != 'resolved'`)
      .get(schoolId) as {c: number}
  ).c;

  const pendingAdminWf = (
    db
      .prepare(`SELECT COUNT(*) as c FROM admin_approval_workflows WHERE school_id = ? AND status IN ('pending', 'in_review')`)
      .get(schoolId) as {c: number}
  ).c;
  const pendingLeave = (
    db
      .prepare(`SELECT COUNT(*) as c FROM teacher_leave_requests WHERE school_id = ? AND status = 'pending_principal'`)
      .get(schoolId) as {c: number}
  ).c;

  const totalStaffCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role NOT IN ('parent', 'student') AND (status IS NULL OR status = 'active')`,
      )
      .get(schoolId) as {c: number}
  ).c;

  const checkedInCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM staff_hr_profiles WHERE school_id = ? AND substr(COALESCE(last_check_in_at, ''), 1, 10) = ?`)
      .get(schoolId, today) as {c: number}
  ).c;

  const activeBranchesCount = (
    db.prepare(`SELECT COUNT(*) as c FROM school_branches WHERE school_id = ? AND is_active = 1`).get(schoolId) as {c: number}
  ).c;

  const openIncidentsCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM discipline_incidents WHERE school_id = ? AND status != 'resolved'`)
      .get(schoolId) as {c: number}
  ).c;

  const clashes = computeTimetableClashes(db, schoolId);

  const hrRows = db
    .prepare(`SELECT certifications_json FROM staff_hr_profiles WHERE school_id = ?`)
    .all(schoolId) as Array<{certifications_json: string}>;
  const horizonMs = Date.now() + 45 * 86400000;
  let expiringCertificationsCount = 0;
  for (const r of hrRows) {
    try {
      const certs = JSON.parse(r.certifications_json || '[]') as Array<{expiryDate?: string}>;
      for (const c of certs) {
        if (c.expiryDate && Date.parse(c.expiryDate) <= horizonMs) {
          expiringCertificationsCount += 1;
        }
      }
    } catch {
      // ignore
    }
  }

  const activeAutomationsCount = (
    db.prepare(`SELECT COUNT(*) as c FROM automation_rules WHERE school_id = ? AND is_enabled = 1`).get(schoolId) as {c: number}
  ).c;

  return {
    generatedAt: new Date().toISOString(),
    branchFilterId: branchId,
    attendanceTodayPct,
    presentTodayCount,
    markedTodayCount,
    totalEnrolledStudents,
    pendingApplicationsCount,
    waitlistCount,
    feesCollectedGhs: Math.round(feeRow.paid * 100) / 100,
    feesOutstandingGhs: Math.round(feeRow.balance * 100) / 100,
    collectionRatePct: feeRow.due > 0 ? Math.round((feeRow.paid / feeRow.due) * 100) : 0,
    openTicketsCount,
    pendingApprovalsCount: pendingAdminWf + pendingLeave,
    staffOnDutyCount: Math.max(checkedInCount, Math.min(totalStaffCount, checkedInCount > 0 ? checkedInCount : Math.ceil(totalStaffCount * 0.8))),
    totalStaffCount,
    activeBranchesCount,
    openIncidentsCount,
    timetableClashCount: clashes.length,
    expiringCertificationsCount,
    activeAutomationsCount,
  };
}

export function registerAdminRoutes(router: express.Router, db: Database.Database): void {
  // ============================================================
  // 1. Command Centre Overview, Clash Detection, Approvals, Inbox
  // ============================================================
  router.get('/admin/overview', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const branchId = typeof req.query.branchId === 'string' && req.query.branchId.trim() ? req.query.branchId.trim() : null;
    res.json(buildCommandOverview(db, req.auth!.schoolId, branchId));
  });

  router.get('/admin/timetable-clashes', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    res.json(computeTimetableClashes(db, req.auth!.schoolId));
  });

  router.get('/admin/approvals', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM admin_approval_workflows WHERE school_id = ? ORDER BY created_at DESC`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const mapped: ApprovalWorkflowItem[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      requestType: String(r.request_type) as ApprovalWorkflowItem['requestType'],
      title: String(r.title),
      requesterId: String(r.requester_id),
      requesterName: String(r.requester_name),
      requesterRole: String(r.requester_role),
      department: String(r.department ?? ''),
      summary: String(r.summary),
      amountGhs: Number(r.amount_ghs ?? 0),
      routeChain: JSON.parse(String(r.route_chain_json || '[]')) as string[],
      currentStep: String(r.current_step),
      status: String(r.status) as ApprovalWorkflowItem['status'],
      eSignatureName: String(r.e_signature_name ?? ''),
      eSignedAt: r.e_signed_at ? String(r.e_signed_at) : null,
      decisionNote: String(r.decision_note ?? ''),
      decidedBy: r.decided_by ? String(r.decided_by) : null,
      createdAt: String(r.created_at),
    }));
    res.json(mapped);
  });

  router.post('/admin/approvals', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      requestType: z.enum(['leave', 'purchase', 'certificate', 'transfer']),
      title: z.string().min(3).max(160),
      department: z.string().max(80).default('General'),
      summary: z.string().min(3).max(500),
      amountGhs: z.number().min(0).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid approval workflow request', issues: parsed.error.issues});
      return;
    }
    const d = parsed.data;
    const chain =
      d.requestType === 'purchase' && d.amountGhs >= 1000
        ? ['Admin / IT Office', 'Head / Principal', 'Bursar', 'Proprietor']
        : ['Admin / IT Office', 'Head / Principal'];
    const id = `wf_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO admin_approval_workflows (id, school_id, branch_id, request_type, title, requester_id, requester_name, requester_role, department, summary, amount_ghs, route_chain_json, current_step, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
    ).run(
      id,
      req.auth!.schoolId,
      d.branchId ?? null,
      d.requestType,
      d.title.trim(),
      req.auth!.id,
      req.auth!.fullName,
      req.auth!.role,
      d.department.trim(),
      d.summary.trim(),
      d.amountGhs,
      JSON.stringify(chain),
      chain[0],
      now,
    );
    appendAuditLog(db, {
      schoolId: req.auth!.schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'admin.workflow_submitted',
      entityType: 'approval_workflow',
      entityId: id,
      details: {requestType: d.requestType, title: d.title.trim(), device: getRequestDeviceInfo(req)},
    });
    res.status(201).json({id, status: 'pending', routeChain: chain, currentStep: chain[0], createdAt: now});
  });

  router.patch(
    '/admin/approvals/:id/decision',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES, 'bursar'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        decision: z.enum(['approved', 'rejected', 'in_review']),
        eSignatureName: z.string().min(2).max(120),
        decisionNote: z.string().max(400).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Provide decision and digital e-signature name'});
        return;
      }
      const id = String(req.params.id);
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare(`SELECT * FROM admin_approval_workflows WHERE id = ? AND school_id = ?`)
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Approval workflow item not found'});
        return;
      }
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE admin_approval_workflows
         SET status = ?, e_signature_name = ?, e_signed_at = ?, decision_note = ?, decided_by = ?, current_step = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.decision,
        parsed.data.eSignatureName.trim(),
        now,
        parsed.data.decisionNote.trim(),
        req.auth!.fullName,
        parsed.data.decision === 'approved' ? 'Completed & E-Signed' : parsed.data.decision === 'rejected' ? 'Closed (Rejected)' : 'In Review',
        id,
        schoolId,
      );
      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: `admin.workflow_${parsed.data.decision}`,
        entityType: 'approval_workflow',
        entityId: id,
        details: {eSignature: parsed.data.eSignatureName.trim(), device: getRequestDeviceInfo(req)},
      });
      res.json({id, status: parsed.data.decision, eSignatureName: parsed.data.eSignatureName.trim(), eSignedAt: now});
    },
  );

  // Unified Inbox (Email, SMS, WhatsApp, In-App)
  router.get('/admin/messages', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM admin_unified_messages WHERE school_id = ? ORDER BY created_at DESC LIMIT 80`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const mapped: UnifiedMessageRecord[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      channel: String(r.channel) as UnifiedMessageRecord['channel'],
      recipientGroup: String(r.recipient_group),
      recipientName: String(r.recipient_name),
      recipientContact: String(r.recipient_contact ?? ''),
      templateName: String(r.template_name ?? 'Custom'),
      subject: String(r.subject),
      body: String(r.body),
      status: String(r.status) as UnifiedMessageRecord['status'],
      senderName: String(r.sender_name),
      createdAt: String(r.created_at),
    }));
    res.json(mapped);
  });

  router.post('/admin/messages', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      channel: z.enum(['Email', 'SMS', 'WhatsApp', 'In-App']),
      recipientGroup: z.string().min(2).max(100),
      recipientName: z.string().min(2).max(120),
      recipientContact: z.string().max(120).default(''),
      templateName: z.string().max(80).default('Custom'),
      subject: z.string().min(2).max(160),
      body: z.string().min(3).max(2000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid unified message payload', issues: parsed.error.issues});
      return;
    }
    const d = parsed.data;
    const id = `umsg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO admin_unified_messages (id, school_id, branch_id, channel, recipient_group, recipient_name, recipient_contact, template_name, subject, body, status, sender_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'sent', ?, ?)`,
    ).run(
      id,
      req.auth!.schoolId,
      d.branchId ?? null,
      d.channel,
      d.recipientGroup.trim(),
      d.recipientName.trim(),
      d.recipientContact.trim(),
      d.templateName.trim(),
      d.subject.trim(),
      d.body.trim(),
      req.auth!.fullName,
      now,
    );
    appendAuditLog(db, {
      schoolId: req.auth!.schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'admin.message_dispatched',
      entityType: 'unified_message',
      entityId: id,
      details: {channel: d.channel, recipientGroup: d.recipientGroup, device: getRequestDeviceInfo(req)},
    });
    res.status(201).json({id, ...d, status: 'sent', senderName: req.auth!.fullName, createdAt: now});
  });

  // Facilities & Assets + Maintenance Work Orders
  router.get('/admin/facilities', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const assetsRows = db
      .prepare(
        `SELECT a.*, b.name as branch_name
         FROM facility_assets a
         LEFT JOIN school_branches b ON a.branch_id = b.id AND b.school_id = a.school_id
         WHERE a.school_id = ?
         ORDER BY a.asset_type, a.name`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const woRows = db
      .prepare(`SELECT * FROM maintenance_work_orders WHERE school_id = ? ORDER BY created_at DESC`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

    const assets: FacilityAsset[] = assetsRows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      branchName: r.branch_name ? String(r.branch_name) : 'Main Campus',
      assetCode: String(r.asset_code),
      name: String(r.name),
      assetType: String(r.asset_type) as FacilityAsset['assetType'],
      location: String(r.location),
      capacity: Number(r.capacity ?? 0),
      conditionStatus: String(r.condition_status) as FacilityAsset['conditionStatus'],
      assignedTo: String(r.assigned_to ?? ''),
      serialOrTag: String(r.serial_or_tag ?? ''),
      lastInspectionDate: String(r.last_inspection_date ?? ''),
      updatedAt: String(r.updated_at),
    }));

    const workOrders: MaintenanceWorkOrder[] = woRows.map((w) => ({
      id: String(w.id),
      schoolId: String(w.school_id),
      branchId: w.branch_id ? String(w.branch_id) : null,
      assetId: w.asset_id ? String(w.asset_id) : null,
      assetName: String(w.asset_name),
      title: String(w.title),
      priority: String(w.priority) as MaintenanceWorkOrder['priority'],
      reportedBy: String(w.reported_by),
      assignedTechnician: String(w.assigned_technician ?? ''),
      status: String(w.status) as MaintenanceWorkOrder['status'],
      estimatedCostGhs: Number(w.estimated_cost_ghs ?? 0),
      resolutionNote: String(w.resolution_note ?? ''),
      createdAt: String(w.created_at),
      resolvedAt: w.resolved_at ? String(w.resolved_at) : null,
    }));

    res.json({assets, workOrders});
  });

  router.post(
    '/admin/facilities/assets',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        branchId: z.string().nullable().optional(),
        assetCode: z.string().min(2).max(40),
        name: z.string().min(2).max(120),
        assetType: z.enum(['Room', 'Lab', 'Device', 'Vehicle', 'Equipment']),
        location: z.string().min(2).max(120),
        capacity: z.number().int().min(0).default(0),
        conditionStatus: z.enum(['operational', 'maintenance_due', 'out_of_service']).default('operational'),
        assignedTo: z.string().max(100).default(''),
        serialOrTag: z.string().max(80).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid asset details', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const id = `ast_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      const code = d.assetCode.trim().toUpperCase();
      try {
        db.prepare(
          `INSERT INTO facility_assets (id, school_id, branch_id, asset_code, name, asset_type, location, capacity, condition_status, assigned_to, serial_or_tag, last_inspection_date, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          req.auth!.schoolId,
          d.branchId ?? null,
          code,
          d.name.trim(),
          d.assetType,
          d.location.trim(),
          d.capacity,
          d.conditionStatus,
          d.assignedTo.trim(),
          d.serialOrTag.trim(),
          now.slice(0, 10),
          now,
        );
      } catch {
        res.status(409).json({error: `Asset code ${code} already exists in this school`});
        return;
      }
      res.status(201).json({...d, id, assetCode: code, updatedAt: now});
    },
  );

  router.post('/admin/facilities/work-orders', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      assetId: z.string().nullable().optional(),
      assetName: z.string().min(2).max(120),
      title: z.string().min(3).max(200),
      priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
      assignedTechnician: z.string().max(100).default('Estate Maintenance Unit'),
      estimatedCostGhs: z.number().min(0).default(0),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid maintenance work order payload', issues: parsed.error.issues});
      return;
    }
    const d = parsed.data;
    const id = `wo_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO maintenance_work_orders (id, school_id, branch_id, asset_id, asset_name, title, priority, reported_by, assigned_technician, status, estimated_cost_ghs, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    ).run(
      id,
      req.auth!.schoolId,
      d.branchId ?? null,
      d.assetId ?? null,
      d.assetName.trim(),
      d.title.trim(),
      d.priority,
      req.auth!.fullName,
      d.assignedTechnician.trim(),
      d.estimatedCostGhs,
      now,
    );
    if (d.assetId) {
      db.prepare(`UPDATE facility_assets SET condition_status = 'maintenance_due', updated_at = ? WHERE id = ? AND school_id = ?`).run(
        now,
        d.assetId,
        req.auth!.schoolId,
      );
    }
    res.status(201).json({id, ...d, status: 'open', reportedBy: req.auth!.fullName, createdAt: now});
  });

  router.patch(
    '/admin/facilities/work-orders/:id',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['open', 'in_progress', 'resolved']),
        resolutionNote: z.string().max(300).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid work order update'});
        return;
      }
      const id = String(req.params.id);
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare(`SELECT * FROM maintenance_work_orders WHERE id = ? AND school_id = ?`)
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Work order not found'});
        return;
      }
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE maintenance_work_orders SET status = ?, resolution_note = ?, resolved_at = ? WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.status,
        parsed.data.resolutionNote.trim(),
        parsed.data.status === 'resolved' ? now : null,
        id,
        schoolId,
      );
      if (parsed.data.status === 'resolved' && existing.asset_id) {
        db.prepare(`UPDATE facility_assets SET condition_status = 'operational', updated_at = ? WHERE id = ? AND school_id = ?`).run(
          now,
          String(existing.asset_id),
          schoolId,
        );
      }
      res.json({id, status: parsed.data.status});
    },
  );

  // Incident & Discipline Log
  router.get('/admin/discipline', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT d.*, s.first_name || ' ' || s.last_name as student_name, COALESCE(c.name, 'Unassigned') as class_name
         FROM discipline_incidents d
         JOIN students s ON d.student_id = s.id AND s.school_id = d.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE d.school_id = ?
         ORDER BY d.incident_date DESC, d.created_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const mapped: DisciplineIncident[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      className: String(r.class_name),
      category: String(r.category) as DisciplineIncident['category'],
      severity: String(r.severity) as DisciplineIncident['severity'],
      title: String(r.title),
      description: String(r.description),
      actionTaken: String(r.action_taken ?? ''),
      escalatedTo: String(r.escalated_to ?? 'Head / Principal'),
      parentNotified: Boolean(r.parent_notified),
      parentNotifiedAt: r.parent_notified_at ? String(r.parent_notified_at) : null,
      status: String(r.status) as DisciplineIncident['status'],
      recordedBy: String(r.recorded_by),
      incidentDate: String(r.incident_date),
      createdAt: String(r.created_at),
    }));
    res.json(mapped);
  });

  router.post('/admin/discipline', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      category: z.enum(['Conduct', 'Bullying', 'Safety', 'Attendance', 'Academic Integrity']),
      severity: z.enum(['minor', 'moderate', 'major', 'critical']),
      title: z.string().min(3).max(160),
      description: z.string().min(4).max(1000),
      actionTaken: z.string().max(400).default(''),
      escalatedTo: z.string().max(120).default('Head / Principal'),
      notifyParent: z.boolean().default(true),
      incidentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid incident payload', issues: parsed.error.issues});
      return;
    }
    const d = parsed.data;
    const schoolId = req.auth!.schoolId;
    const stu = db
      .prepare(`SELECT id, branch_id, first_name, last_name FROM students WHERE id = ? AND school_id = ?`)
      .get(d.studentId, schoolId) as {id: string; branch_id: string | null; first_name: string; last_name: string} | undefined;
    if (!stu) {
      res.status(404).json({error: 'Student not found in this school'});
      return;
    }
    const id = `disc_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const incidentDate = d.incidentDate ?? now.slice(0, 10);

    db.transaction(() => {
      db.prepare(
        `INSERT INTO discipline_incidents (id, school_id, branch_id, student_id, category, severity, title, description, action_taken, escalated_to, parent_notified, parent_notified_at, status, recorded_by, incident_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        stu.branch_id ?? null,
        d.studentId,
        d.category,
        d.severity,
        d.title.trim(),
        d.description.trim(),
        d.actionTaken.trim(),
        d.escalatedTo.trim(),
        d.notifyParent ? 1 : 0,
        d.notifyParent ? now : null,
        req.auth!.fullName,
        incidentDate,
        now,
      );

      if (d.notifyParent) {
        db.prepare(
          `INSERT INTO behavior_notes (id, school_id, student_id, category, title, note, recorded_by, created_at)
           VALUES (?, ?, ?, 'conduct', ?, ?, ?, ?)`,
        ).run(
          `beh_${crypto.randomUUID().slice(0, 10)}`,
          schoolId,
          d.studentId,
          `[Admin Incident Alert] ${d.title.trim()}`,
          `${d.description.trim()} Action: ${d.actionTaken.trim() || 'Under administrative review.'}`,
          req.auth!.fullName,
          now,
        );
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admin.discipline_logged',
        entityType: 'discipline_incident',
        entityId: id,
        details: {studentId: d.studentId, severity: d.severity, parentNotified: d.notifyParent, device: getRequestDeviceInfo(req)},
      });
    })();

    res.status(201).json({id, studentName: `${stu.first_name} ${stu.last_name}`, status: 'open', parentNotified: d.notifyParent, incidentDate});
  });

  router.patch('/admin/discipline/:id', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      status: z.enum(['open', 'under_review', 'resolved']),
      actionTaken: z.string().max(400).optional(),
      escalatedTo: z.string().max(120).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid incident update'});
      return;
    }
    const id = String(req.params.id);
    const schoolId = req.auth!.schoolId;
    const existing = db.prepare(`SELECT * FROM discipline_incidents WHERE id = ? AND school_id = ?`).get(id, schoolId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Incident not found'});
      return;
    }
    db.prepare(
      `UPDATE discipline_incidents SET status = ?, action_taken = COALESCE(?, action_taken), escalated_to = COALESCE(?, escalated_to)
       WHERE id = ? AND school_id = ?`,
    ).run(
      parsed.data.status,
      parsed.data.actionTaken !== undefined ? parsed.data.actionTaken.trim() : null,
      parsed.data.escalatedTo !== undefined ? parsed.data.escalatedTo.trim() : null,
      id,
      schoolId,
    );
    res.json({id, status: parsed.data.status});
  });

  // ============================================================
  // 2. Multi-Branch Campuses & Org Hierarchy Tree
  // ============================================================
  router.get('/admin/branches', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT b.*, u.full_name as head_name,
          (SELECT COUNT(*) FROM students s WHERE s.school_id = b.school_id AND s.branch_id = b.id AND s.status = 'active') as student_count,
          (SELECT COUNT(*) FROM users us WHERE us.school_id = b.school_id AND us.branch_id = b.id AND us.role NOT IN ('parent', 'student')) as staff_count
         FROM school_branches b
         LEFT JOIN users u ON b.head_user_id = u.id AND u.school_id = b.school_id
         WHERE b.school_id = ?
         ORDER BY b.is_primary DESC, b.name ASC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const branches: SchoolBranch[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      code: String(r.code),
      name: String(r.name),
      campusType: String(r.campus_type) as SchoolBranch['campusType'],
      address: String(r.address ?? ''),
      phone: String(r.phone ?? ''),
      headUserId: r.head_user_id ? String(r.head_user_id) : null,
      headName: r.head_name ? String(r.head_name) : 'Unassigned',
      capacity: Number(r.capacity ?? 300),
      studentCount: Number(r.student_count ?? 0),
      staffCount: Number(r.staff_count ?? 0),
      isPrimary: Boolean(r.is_primary),
      isActive: Boolean(r.is_active),
      createdAt: String(r.created_at),
    }));
    res.json(branches);
  });

  router.post(
    '/admin/branches',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_admin', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        code: z.string().min(2).max(20),
        name: z.string().min(3).max(120),
        campusType: z.enum(['Main Campus', 'Annex Campus', 'TVET Wing', 'Boarding Campus']).default('Annex Campus'),
        address: z.string().min(2).max(200),
        phone: z.string().max(30).default(''),
        headUserId: z.string().nullable().optional(),
        capacity: z.number().int().min(10).max(5000).default(250),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid branch details', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const code = d.code.trim().toUpperCase().replace(/\s+/g, '-');
      const id = `brn_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();

      if (d.headUserId) {
        const u = db.prepare(`SELECT id FROM users WHERE id = ? AND school_id = ?`).get(d.headUserId, schoolId);
        if (!u) {
          res.status(404).json({error: 'Selected branch head user does not belong to this school'});
          return;
        }
      }

      try {
        db.prepare(
          `INSERT INTO school_branches (id, school_id, code, name, campus_type, address, phone, head_user_id, capacity, is_primary, is_active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?)`,
        ).run(
          id,
          schoolId,
          code,
          d.name.trim(),
          d.campusType,
          d.address.trim(),
          d.phone.trim(),
          d.headUserId ?? null,
          d.capacity,
          now,
        );
      } catch {
        res.status(409).json({error: `Branch code ${code} already exists in this school`});
        return;
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admin.branch_created',
        entityType: 'school_branch',
        entityId: id,
        details: {code, name: d.name.trim(), campusType: d.campusType, device: getRequestDeviceInfo(req)},
      });

      res.status(201).json({
        id,
        schoolId,
        code,
        name: d.name.trim(),
        campusType: d.campusType,
        address: d.address.trim(),
        phone: d.phone.trim(),
        headUserId: d.headUserId ?? null,
        capacity: d.capacity,
        isPrimary: false,
        isActive: true,
        createdAt: now,
      });
    },
  );

  router.get('/admin/hierarchy', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role, u.status, u.designation, u.department, u.branch_id,
                u.reports_to_user_id, u.permissions_json, b.name as branch_name, sup.full_name as reports_to_name
         FROM users u
         LEFT JOIN school_branches b ON u.branch_id = b.id AND b.school_id = u.school_id
         LEFT JOIN users sup ON u.reports_to_user_id = sup.id AND sup.school_id = u.school_id
         WHERE u.school_id = ? AND u.role NOT IN ('parent', 'student')
         ORDER BY CASE u.role
           WHEN 'proprietor' THEN 1
           WHEN 'school_owner' THEN 1
           WHEN 'head_principal' THEN 2
           WHEN 'school_admin' THEN 3
           WHEN 'bursar' THEN 4
           WHEN 'proctor' THEN 5
           WHEN 'teacher' THEN 6
           ELSE 7
         END, u.full_name ASC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const directCounts = new Map<string, number>();
    for (const r of rows) {
      if (r.reports_to_user_id) {
        const supId = String(r.reports_to_user_id);
        directCounts.set(supId, (directCounts.get(supId) ?? 0) + 1);
      }
    }

    const nodes: OrgHierarchyNode[] = rows.map((r) => {
      let perms: string[] = [];
      try {
        const parsed = JSON.parse(String(r.permissions_json || '[]'));
        perms = Array.isArray(parsed) ? parsed.map(String) : [];
      } catch {
        perms = [];
      }
      return {
        userId: String(r.id),
        fullName: String(r.full_name),
        email: String(r.email),
        phone: String(r.phone),
        role: String(r.role) as UserRole,
        designation: String(r.designation || ''),
        department: String(r.department || ''),
        branchId: r.branch_id ? String(r.branch_id) : null,
        branchName: r.branch_name ? String(r.branch_name) : 'School-Wide',
        reportsToUserId: r.reports_to_user_id ? String(r.reports_to_user_id) : null,
        reportsToName: r.reports_to_name ? String(r.reports_to_name) : null,
        permissions: perms,
        status: r.status === 'suspended' ? 'suspended' : 'active',
        directReportsCount: directCounts.get(String(r.id)) ?? 0,
      };
    });
    res.json(nodes);
  });

  router.patch(
    '/admin/hierarchy/users/:userId',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        branchId: z.string().nullable().optional(),
        designation: z.string().max(100).optional(),
        department: z.string().max(100).optional(),
        reportsToUserId: z.string().nullable().optional(),
        permissions: z.array(z.enum(ADMIN_PERMISSION_KEYS)).optional(),
        twoFactorEnabled: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid hierarchy assignment payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const targetUserId = String(req.params.userId);
      const existing = db
        .prepare(`SELECT * FROM users WHERE id = ? AND school_id = ?`)
        .get(targetUserId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Staff member not found in this school'});
        return;
      }
      if (d.reportsToUserId === targetUserId) {
        res.status(400).json({error: 'A staff member cannot report to themselves'});
        return;
      }
      if (d.reportsToUserId) {
        const sup = db.prepare(`SELECT id FROM users WHERE id = ? AND school_id = ?`).get(d.reportsToUserId, schoolId);
        if (!sup) {
          res.status(400).json({error: 'Selected supervisor does not belong to this school'});
          return;
        }
      }
      if (d.branchId) {
        const br = db.prepare(`SELECT id FROM school_branches WHERE id = ? AND school_id = ?`).get(d.branchId, schoolId);
        if (!br) {
          res.status(400).json({error: 'Selected branch does not belong to this school'});
          return;
        }
      }

      db.prepare(
        `UPDATE users
         SET branch_id = ?, designation = ?, department = ?, reports_to_user_id = ?, permissions_json = ?, two_factor_enabled = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        d.branchId !== undefined ? d.branchId : existing.branch_id ?? null,
        d.designation !== undefined ? d.designation.trim() : String(existing.designation ?? ''),
        d.department !== undefined ? d.department.trim() : String(existing.department ?? ''),
        d.reportsToUserId !== undefined ? d.reportsToUserId : existing.reports_to_user_id ?? null,
        d.permissions !== undefined ? JSON.stringify(d.permissions) : String(existing.permissions_json ?? '[]'),
        d.twoFactorEnabled !== undefined ? (d.twoFactorEnabled ? 1 : 0) : Number(existing.two_factor_enabled ?? 0),
        targetUserId,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admin.hierarchy_updated',
        entityType: 'user',
        entityId: targetUserId,
        details: {
          designation: d.designation,
          branchId: d.branchId,
          reportsToUserId: d.reportsToUserId,
          permissionsCount: d.permissions?.length,
          device: getRequestDeviceInfo(req),
        },
      });

      res.json({ok: true, userId: targetUserId});
    },
  );

  // ============================================================
  // 3. Learner Registration & First-Time Enrolment (Admissions Portal)
  // ============================================================
  router.get('/admin/admissions', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, b.name as branch_name, c.name as target_class_name
         FROM admission_applications a
         LEFT JOIN school_branches b ON a.branch_id = b.id AND b.school_id = a.school_id
         LEFT JOIN classes c ON a.target_class_id = c.id AND c.school_id = a.school_id
         WHERE a.school_id = ?
         ORDER BY a.updated_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(rows.map(mapAdmissionRow));
  });

  router.post(
    '/admin/admissions',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES, 'bursar'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        branchId: z.string().nullable().optional(),
        stepCompleted: z.number().int().min(1).max(4).default(1),
        status: z.enum(['draft', 'submitted', 'under_review', 'waitlisted']).default('submitted'),
        firstName: z.string().min(1).max(60),
        lastName: z.string().min(1).max(60),
        gender: z.enum(['M', 'F']).default('F'),
        dob: z.string().default('2015-01-01'),
        previousSchool: z.string().max(120).default(''),
        targetLevel: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']).default('Primary'),
        targetClassId: z.string().default(''),
        curriculumPreference: z.enum(['GES', 'International', 'TVET/Vocational']).default('GES'),
        programme: z.string().max(100).default(''),
        guardianName: z.string().max(120).default(''),
        guardianPhone: z.string().max(30).default(''),
        guardianEmail: z.string().max(120).default(''),
        guardianRelationship: z.string().max(60).default('Mother'),
        emergencyContactName: z.string().max(120).default(''),
        emergencyContactPhone: z.string().max(30).default(''),
        medicalConditions: z.string().max(300).default('None declared'),
        specialNeeds: z.string().max(300).default('None'),
        documents: z
          .object({
            birthCert: z.string().default('Uploaded'),
            idCard: z.string().default('Pending'),
            previousResults: z.string().default('Uploaded'),
            passportPhoto: z.string().default('Uploaded'),
          })
          .optional(),
        registrationFeeGhs: z.number().min(0).default(200),
        consentPhoto: z.boolean().default(true),
        consentData: z.boolean().default(true),
        consentTrips: z.boolean().default(false),
        consentSignature: z.string().max(120).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid admission application payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `adm_${crypto.randomUUID().slice(0, 10)}`;
      const appNo = `ADM-${new Date().getFullYear()}-${String(Math.floor(1000 + Math.random() * 9000))}`;
      const now = new Date().toISOString();

      // Auto-check capacity on target class -> auto-waitlist if requested class is at capacity
      let effectiveStatus: AdmissionApplication['status'] = d.status;
      if (d.targetClassId && effectiveStatus === 'submitted') {
        const clsRow = db
          .prepare(
            `SELECT c.capacity, (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.school_id = c.school_id AND s.status = 'active') as enrolled
             FROM classes c WHERE c.id = ? AND c.school_id = ?`,
          )
          .get(d.targetClassId, schoolId) as {capacity?: number; enrolled?: number} | undefined;
        if (clsRow && Number(clsRow.enrolled ?? 0) >= Number(clsRow.capacity ?? 40)) {
          effectiveStatus = 'waitlisted';
        }
      }

      const dupWarning = detectApplicantDuplicates(db, schoolId, d.firstName, d.lastName, d.dob, d.guardianPhone);
      const docs = d.documents ?? {
        birthCert: 'Uploaded',
        idCard: 'Uploaded',
        previousResults: 'Uploaded',
        passportPhoto: 'Uploaded',
      };

      db.prepare(
        `INSERT INTO admission_applications (
          id, school_id, branch_id, application_no, step_completed, status,
          first_name, last_name, gender, dob, previous_school, target_level, target_class_id,
          curriculum_preference, programme, guardian_name, guardian_phone, guardian_email, guardian_relationship,
          emergency_contact_name, emergency_contact_phone, medical_conditions, special_needs,
          documents_json, duplicate_warning, registration_fee_ghs,
          consent_photo, consent_data, consent_trips, consent_signature, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.branchId ?? null,
        appNo,
        d.stepCompleted,
        effectiveStatus,
        d.firstName.trim(),
        d.lastName.trim(),
        d.gender,
        d.dob,
        d.previousSchool.trim(),
        d.targetLevel,
        d.targetClassId,
        d.curriculumPreference,
        d.programme.trim(),
        d.guardianName.trim(),
        d.guardianPhone.trim(),
        d.guardianEmail.trim(),
        d.guardianRelationship.trim(),
        d.emergencyContactName.trim(),
        d.emergencyContactPhone.trim(),
        d.medicalConditions.trim(),
        d.specialNeeds.trim(),
        JSON.stringify(docs),
        dupWarning,
        d.registrationFeeGhs,
        d.consentPhoto ? 1 : 0,
        d.consentData ? 1 : 0,
        d.consentTrips ? 1 : 0,
        d.consentSignature.trim(),
        now,
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admissions.application_created',
        entityType: 'admission_application',
        entityId: id,
        details: {applicationNo: appNo, status: effectiveStatus, duplicateWarning: dupWarning, device: getRequestDeviceInfo(req)},
      });

      const created = db
        .prepare(
          `SELECT a.*, b.name as branch_name, c.name as target_class_name
           FROM admission_applications a
           LEFT JOIN school_branches b ON a.branch_id = b.id AND b.school_id = a.school_id
           LEFT JOIN classes c ON a.target_class_id = c.id AND c.school_id = a.school_id
           WHERE a.id = ?`,
        )
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapAdmissionRow(created));
    },
  );

  router.patch(
    '/admin/admissions/:id',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        stepCompleted: z.number().int().min(1).max(4).optional(),
        status: z
          .enum(['draft', 'submitted', 'under_review', 'interview_scheduled', 'offered', 'accepted', 'declined', 'waitlisted'])
          .optional(),
        targetClassId: z.string().optional(),
        interviewDate: z.string().optional(),
        interviewTime: z.string().optional(),
        interviewVenue: z.string().optional(),
        assessmentScore: z.number().min(0).max(100).nullable().optional(),
        decisionNote: z.string().max(400).optional(),
        consentPhoto: z.boolean().optional(),
        consentData: z.boolean().optional(),
        consentTrips: z.boolean().optional(),
        consentSignature: z.string().max(120).optional(),
        orientationChecklist: z
          .object({
            uniformIssued: z.boolean(),
            booksIssued: z.boolean(),
            deviceIssued: z.boolean(),
            idCardPrinted: z.boolean(),
          })
          .optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid admission update payload', issues: parsed.error.issues});
        return;
      }
      const id = String(req.params.id);
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare(`SELECT * FROM admission_applications WHERE id = ? AND school_id = ?`)
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Admission application not found'});
        return;
      }

      const d = parsed.data;
      const now = new Date().toISOString();
      const nextStatus = d.status ?? String(existing.status);
      const offerIssuedAt =
        nextStatus === 'offered' && !existing.offer_letter_issued_at
          ? now
          : existing.offer_letter_issued_at
            ? String(existing.offer_letter_issued_at)
            : null;

      db.prepare(
        `UPDATE admission_applications
         SET step_completed = ?, status = ?, target_class_id = ?, interview_date = ?, interview_time = ?, interview_venue = ?,
             assessment_score = ?, decision_note = ?, offer_letter_issued_at = ?, consent_photo = ?, consent_data = ?,
             consent_trips = ?, consent_signature = ?, orientation_json = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        d.stepCompleted ?? Number(existing.step_completed ?? 1),
        nextStatus,
        d.targetClassId ?? String(existing.target_class_id ?? ''),
        d.interviewDate !== undefined ? d.interviewDate : String(existing.interview_date ?? ''),
        d.interviewTime !== undefined ? d.interviewTime : String(existing.interview_time ?? ''),
        d.interviewVenue !== undefined ? d.interviewVenue : String(existing.interview_venue ?? ''),
        d.assessmentScore !== undefined ? d.assessmentScore : existing.assessment_score,
        d.decisionNote !== undefined ? d.decisionNote.trim() : String(existing.decision_note ?? ''),
        offerIssuedAt,
        d.consentPhoto !== undefined ? (d.consentPhoto ? 1 : 0) : Number(existing.consent_photo ?? 0),
        d.consentData !== undefined ? (d.consentData ? 1 : 0) : Number(existing.consent_data ?? 1),
        d.consentTrips !== undefined ? (d.consentTrips ? 1 : 0) : Number(existing.consent_trips ?? 0),
        d.consentSignature !== undefined ? d.consentSignature.trim() : String(existing.consent_signature ?? ''),
        d.orientationChecklist ? JSON.stringify(d.orientationChecklist) : String(existing.orientation_json ?? '{}'),
        now,
        id,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admissions.application_updated',
        entityType: 'admission_application',
        entityId: id,
        details: {status: nextStatus, device: getRequestDeviceInfo(req)},
      });

      const updated = db
        .prepare(
          `SELECT a.*, b.name as branch_name, c.name as target_class_name
           FROM admission_applications a
           LEFT JOIN school_branches b ON a.branch_id = b.id AND b.school_id = a.school_id
           LEFT JOIN classes c ON a.target_class_id = c.id AND c.school_id = a.school_id
           WHERE a.id = ?`,
        )
        .get(id) as Record<string, unknown>;
      res.json(mapAdmissionRow(updated));
    },
  );

  router.post(
    '/admin/admissions/:id/pay-fee',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES, 'bursar'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        channel: z.enum(['MTN MoMo', 'Telecel Cash', 'Bank Transfer', 'Visa / Mastercard']),
        reference: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid registration fee payment payload'});
        return;
      }
      const id = String(req.params.id);
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare(`SELECT * FROM admission_applications WHERE id = ? AND school_id = ?`)
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Application not found'});
        return;
      }
      const receiptNo = `RCP-ADM-${String(Math.floor(10000 + Math.random() * 89999))}`;
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE admission_applications
         SET fee_payment_status = 'paid', fee_payment_channel = ?, fee_receipt_no = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(parsed.data.channel, receiptNo, now, id, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'admissions.fee_paid',
        entityType: 'admission_application',
        entityId: id,
        details: {channel: parsed.data.channel, receiptNo, amountGhs: existing.registration_fee_ghs, device: getRequestDeviceInfo(req)},
      });
      res.json({id, feePaymentStatus: 'paid', feePaymentChannel: parsed.data.channel, feeReceiptNo: receiptNo});
    },
  );

  router.post(
    '/admin/admissions/:id/enrol',
    requireAuth,
    requireRole(...FAMILY_CUSTODIAN_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1).optional(),
        house: z.string().max(60).default('Nkrumah House'),
        tuitionDueGhs: z.number().min(0).default(1750),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid enrolment confirmation payload'});
        return;
      }
      const id = String(req.params.id);
      const schoolId = req.auth!.schoolId;
      const appRow = db
        .prepare(`SELECT * FROM admission_applications WHERE id = ? AND school_id = ?`)
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!appRow) {
        res.status(404).json({error: 'Admission application not found'});
        return;
      }
      if (String(appRow.status) === 'enrolled' && appRow.enrolled_student_id) {
        res.status(409).json({error: 'Applicant is already enrolled in the student register'});
        return;
      }

      const targetClassId = parsed.data.classId ?? String(appRow.target_class_id || '');
      const clsRow = db
        .prepare(`SELECT id, name, branch_id FROM classes WHERE id = ? AND school_id = ?`)
        .get(targetClassId, schoolId) as {id: string; name: string; branch_id: string | null} | undefined;
      if (!clsRow) {
        res.status(400).json({error: 'Select a valid destination class before completing enrolment'});
        return;
      }

      const schoolRow = db.prepare(`SELECT code, active_term, academic_year FROM schools WHERE id = ?`).get(schoolId) as {
        code: string;
        active_term: string;
        academic_year: string;
      };

      const now = new Date().toISOString();
      const studentId = `stu_${crypto.randomUUID().slice(0, 10)}`;
      const studentCode = String(Math.floor(3000 + Math.random() * 6900));
      const momoRef = generateMomoRef(schoolRow.code, studentCode, schoolRow.active_term);
      const firstName = String(appRow.first_name).trim();
      const lastName = String(appRow.last_name).trim();
      const guardianName = String(appRow.guardian_name || `${firstName} Guardian`).trim();
      const guardianPhone = String(appRow.guardian_phone || '0240000000').trim();
      const rawGuardianEmail = String(appRow.guardian_email || '').trim().toLowerCase();
      const domainSlug = schoolRow.code.toLowerCase().replace(/[^a-z0-9]/g, '') || 'school';
      const studentEmail = `${firstName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${lastName.toLowerCase().replace(/[^a-z0-9]/g, '')}.${studentCode}@${domainSlug}.edu.gh`;
      const parentEmail = rawGuardianEmail || `parent.${studentCode}@${domainSlug}.edu.gh`;
      const tempPassword = `Welcome#${studentCode}`;
      const tempPassHash = hashPassword(tempPassword);

      let linkedExistingParent = false;

      db.transaction(() => {
        db.prepare(
          `INSERT INTO students (
             id, school_id, branch_id, class_id, curriculum_override, student_code, momo_ref,
             first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship,
             dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?)`,
        ).run(
          studentId,
          schoolId,
          appRow.branch_id ?? clsRow.branch_id ?? null,
          clsRow.id,
          String(appRow.curriculum_preference || 'GES'),
          studentCode,
          momoRef,
          firstName,
          lastName,
          String(appRow.gender || 'F'),
          String(appRow.dob || '2014-01-01'),
          parsed.data.house,
          guardianName,
          guardianPhone,
          parentEmail,
          String(appRow.guardian_relationship || 'Mother'),
          appRow.consent_data ? 1 : 0,
          appRow.consent_photo ? 1 : 0,
          now,
          now,
        );

        const due = parsed.data.tuitionDueGhs;
        db.prepare(
          `INSERT INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`,
        ).run(
          `inv_${studentId}`,
          schoolId,
          studentId,
          schoolRow.active_term,
          schoolRow.academic_year,
          momoRef,
          due,
          due,
          due > 0 ? 'unpaid' : 'paid',
          now,
        );

        // Auto-provision Student Portal account
        db.prepare(
          `INSERT INTO users (id, school_id, branch_id, email, phone, full_name, role, status, designation, department, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
           VALUES (?, ?, ?, ?, ?, ?, 'student', 'active', 'Learner', ?, ?, ?, ?, ?)`,
        ).run(
          `usr_stu_${crypto.randomUUID().slice(0, 8)}`,
          schoolId,
          appRow.branch_id ?? clsRow.branch_id ?? null,
          studentEmail,
          guardianPhone,
          `${firstName} ${lastName}`,
          clsRow.name,
          tempPassHash,
          JSON.stringify([clsRow.id]),
          JSON.stringify([studentId]),
          now,
        );

        // Parent Portal account: link to existing parent (multi-child) if email or phone already exists, else create
        const existingParent = db
          .prepare(
            `SELECT id, email, linked_student_ids_json FROM users
             WHERE school_id = ? AND role = 'parent' AND (LOWER(email) = LOWER(?) OR phone = ?)`,
          )
          .get(schoolId, parentEmail, guardianPhone) as
          | {id: string; email: string; linked_student_ids_json: string}
          | undefined;

        if (existingParent) {
          linkedExistingParent = true;
          const prevIds = JSON.parse(existingParent.linked_student_ids_json || '[]') as string[];
          const nextIds = Array.from(new Set([...prevIds, studentId]));
          db.prepare(`UPDATE users SET linked_student_ids_json = ? WHERE id = ? AND school_id = ?`).run(
            JSON.stringify(nextIds),
            existingParent.id,
            schoolId,
          );
        } else {
          db.prepare(
            `INSERT INTO users (id, school_id, branch_id, email, phone, full_name, role, status, designation, department, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
             VALUES (?, ?, ?, ?, ?, ?, 'parent', 'active', 'Parent / Guardian', 'Family Portal', ?, '[]', ?, ?)`,
          ).run(
            `usr_par_${crypto.randomUUID().slice(0, 8)}`,
            schoolId,
            appRow.branch_id ?? clsRow.branch_id ?? null,
            parentEmail,
            guardianPhone,
            guardianName,
            tempPassHash,
            JSON.stringify([studentId]),
            now,
          );
        }

        db.prepare(
          `UPDATE admission_applications
           SET status = 'enrolled', target_class_id = ?, enrolled_student_id = ?, provisioned_student_email = ?,
               provisioned_parent_email = ?, linked_existing_parent = ?, updated_at = ?
           WHERE id = ? AND school_id = ?`,
        ).run(clsRow.id, studentId, studentEmail, parentEmail, linkedExistingParent ? 1 : 0, now, id, schoolId);

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'admissions.learner_enrolled_with_portals',
          entityType: 'admission_application',
          entityId: id,
          details: {
            studentId,
            studentCode,
            momoRef,
            studentEmail,
            parentEmail,
            linkedExistingParent,
            device: getRequestDeviceInfo(req),
          },
        });
      })();

      res.status(201).json({
        enrolled: true,
        applicationId: id,
        studentId,
        studentCode,
        momoRef,
        className: clsRow.name,
        studentEmail,
        parentEmail,
        linkedExistingParent,
        temporaryPortalPassword: tempPassword,
      });
    },
  );

  // Admissions Document OCR Auto-Fill (Gemini 4 Hydrogen)
  router.post(
    '/admin/admissions/ocr-extract',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        imageDataUrl: z.string().max(8_000_000).optional(),
        documentText: z.string().max(6000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.imageDataUrl && !parsed.data.documentText?.trim())) {
        res.status(400).json({error: 'Upload a birth certificate/transcript image or paste document text.'});
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY under Settings > Secrets in AI Studio to use Admissions Document OCR.',
        });
        return;
      }

      try {
        const ai = new GoogleGenAI({apiKey, httpOptions: {headers: {'User-Agent': 'aistudio-build'}}});
        const parts: Array<Record<string, unknown>> = [];
        if (parsed.data.imageDataUrl) {
          const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(parsed.data.imageDataUrl);
          if (!match) {
            res.status(400).json({error: 'Unsupported image format. Use PNG, JPEG, or WebP.'});
            return;
          }
          parts.push({inlineData: {mimeType: match[1], data: match[2]}});
        }
        parts.push({
          text:
            `Extract school admissions form fields from this birth certificate, ID, or school report` +
            (parsed.data.documentText ? `:\n${parsed.data.documentText.trim()}` : '.') +
            `\nReturn JSON with firstName, lastName, gender ('M' or 'F'), dob (YYYY-MM-DD), previousSchool, guardianName, guardianPhone, medicalNotes.`,
        });
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [{role: 'user', parts}],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                firstName: {type: Type.STRING},
                lastName: {type: Type.STRING},
                gender: {type: Type.STRING},
                dob: {type: Type.STRING},
                previousSchool: {type: Type.STRING},
                guardianName: {type: Type.STRING},
                guardianPhone: {type: Type.STRING},
                medicalNotes: {type: Type.STRING},
              },
              required: ['firstName', 'lastName', 'gender', 'dob', 'previousSchool', 'guardianName', 'guardianPhone', 'medicalNotes'],
            },
          },
        });
        const rawText = response.text;
        if (!rawText) {
          res.status(502).json({error: 'Admissions OCR returned an empty response.'});
          return;
        }
        res.json(JSON.parse(rawText));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Admissions OCR failed';
        res.status(502).json({error: `Gemini Admissions OCR failed: ${message}`});
      }
    },
  );

  // ============================================================
  // 4. Staff HR Profiles, Recruitment, Appraisals & Check-in
  // ============================================================
  router.get('/admin/staff-hr', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT u.id as user_id, u.school_id, u.full_name, u.email, u.phone, u.role, u.designation, u.department,
                u.branch_id, u.reports_to_user_id, u.two_factor_enabled,
                b.name as branch_name, sup.full_name as reports_to_name,
                hr.id as hr_id, hr.employee_code, hr.qualifications, hr.contract_type, hr.contract_start_date,
                hr.contract_end_date, hr.certifications_json, hr.onboarding_json, hr.offboarding_json,
                hr.annual_leave_balance, hr.last_check_in_at, hr.last_check_in_method, hr.last_check_in_geo, hr.updated_at
         FROM users u
         LEFT JOIN school_branches b ON u.branch_id = b.id AND b.school_id = u.school_id
         LEFT JOIN users sup ON u.reports_to_user_id = sup.id AND sup.school_id = u.school_id
         LEFT JOIN staff_hr_profiles hr ON u.id = hr.user_id AND hr.school_id = u.school_id
         WHERE u.school_id = ? AND u.role NOT IN ('parent', 'student')
         ORDER BY u.full_name ASC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const profiles: StaffHrProfile[] = rows.map((r) => ({
      id: r.hr_id ? String(r.hr_id) : `hr_${String(r.user_id)}`,
      schoolId: String(r.school_id),
      userId: String(r.user_id),
      fullName: String(r.full_name),
      email: String(r.email),
      phone: String(r.phone),
      role: String(r.role) as UserRole,
      designation: String(r.designation || ''),
      department: String(r.department || ''),
      branchId: r.branch_id ? String(r.branch_id) : null,
      branchName: r.branch_name ? String(r.branch_name) : 'School-Wide',
      reportsToUserId: r.reports_to_user_id ? String(r.reports_to_user_id) : null,
      reportsToName: r.reports_to_name ? String(r.reports_to_name) : null,
      employeeCode: String(r.employee_code || `EMP-${String(r.user_id).slice(-4).toUpperCase()}`),
      qualifications: String(r.qualifications || ''),
      contractType: (r.contract_type ? String(r.contract_type) : 'Full-Time') as StaffHrProfile['contractType'],
      contractStartDate: String(r.contract_start_date || '2025-09-01'),
      contractEndDate: String(r.contract_end_date || ''),
      certifications: JSON.parse(String(r.certifications_json || '[]')),
      onboardingChecklist: JSON.parse(
        String(
          r.onboarding_json ||
            '[{"label":"Contract & Safeguarding NDA Signed","completed":true},{"label":"Portal Credentials & 2FA Issued","completed":true}]',
        ),
      ),
      offboardingChecklist: JSON.parse(
        String(
          r.offboarding_json ||
            '[{"label":"Return Keys & School Devices","completed":false},{"label":"Revoke Portal Access","completed":false}]',
        ),
      ),
      annualLeaveBalance: Number(r.annual_leave_balance ?? 18),
      lastCheckInAt: r.last_check_in_at ? String(r.last_check_in_at) : null,
      lastCheckInMethod: String(r.last_check_in_method || ''),
      lastCheckInGeo: String(r.last_check_in_geo || ''),
      twoFactorEnabled: Boolean(r.two_factor_enabled),
      updatedAt: String(r.updated_at || new Date().toISOString()),
    }));

    res.json(profiles);
  });

  router.patch(
    '/admin/staff-hr/:userId',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        employeeCode: z.string().max(40).optional(),
        qualifications: z.string().max(400).optional(),
        contractType: z.enum(['Full-Time', 'Part-Time', 'Contract', 'National Service']).optional(),
        contractStartDate: z.string().optional(),
        contractEndDate: z.string().optional(),
        annualLeaveBalance: z.number().int().min(0).max(60).optional(),
        certifications: z
          .array(z.object({name: z.string(), issuer: z.string(), expiryDate: z.string()}))
          .optional(),
        onboardingChecklist: z.array(z.object({label: z.string(), completed: z.boolean()})).optional(),
        offboardingChecklist: z.array(z.object({label: z.string(), completed: z.boolean()})).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid HR profile update', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const userId = String(req.params.userId);
      const userRow = db.prepare(`SELECT id FROM users WHERE id = ? AND school_id = ?`).get(userId, schoolId);
      if (!userRow) {
        res.status(404).json({error: 'Staff member not found in this school'});
        return;
      }

      const existing = db
        .prepare(`SELECT * FROM staff_hr_profiles WHERE user_id = ? AND school_id = ?`)
        .get(userId, schoolId) as Record<string, unknown> | undefined;
      const now = new Date().toISOString();

      if (existing) {
        db.prepare(
          `UPDATE staff_hr_profiles
           SET employee_code = ?, qualifications = ?, contract_type = ?, contract_start_date = ?, contract_end_date = ?,
               annual_leave_balance = ?, certifications_json = ?, onboarding_json = ?, offboarding_json = ?, updated_at = ?
           WHERE user_id = ? AND school_id = ?`,
        ).run(
          d.employeeCode ?? String(existing.employee_code),
          d.qualifications ?? String(existing.qualifications),
          d.contractType ?? String(existing.contract_type),
          d.contractStartDate ?? String(existing.contract_start_date),
          d.contractEndDate ?? String(existing.contract_end_date),
          d.annualLeaveBalance ?? Number(existing.annual_leave_balance),
          d.certifications ? JSON.stringify(d.certifications) : String(existing.certifications_json),
          d.onboardingChecklist ? JSON.stringify(d.onboardingChecklist) : String(existing.onboarding_json),
          d.offboardingChecklist ? JSON.stringify(d.offboardingChecklist) : String(existing.offboarding_json),
          now,
          userId,
          schoolId,
        );
      } else {
        db.prepare(
          `INSERT INTO staff_hr_profiles (id, school_id, user_id, employee_code, qualifications, contract_type, contract_start_date, contract_end_date, certifications_json, onboarding_json, offboarding_json, annual_leave_balance, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          `hr_${crypto.randomUUID().slice(0, 8)}`,
          schoolId,
          userId,
          d.employeeCode ?? `EMP-${userId.slice(-4).toUpperCase()}`,
          d.qualifications ?? '',
          d.contractType ?? 'Full-Time',
          d.contractStartDate ?? now.slice(0, 10),
          d.contractEndDate ?? '',
          JSON.stringify(d.certifications ?? []),
          JSON.stringify(d.onboardingChecklist ?? []),
          JSON.stringify(d.offboardingChecklist ?? []),
          d.annualLeaveBalance ?? 18,
          now,
        );
      }

      res.json({ok: true, userId, updatedAt: now});
    },
  );

  router.post('/admin/staff-hr/check-in', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      userId: z.string().optional(),
      method: z.enum(['QR Gate Badge', 'Geo-Fenced Mobile', 'Biometric / Office Console']).default('QR Gate Badge'),
      geoLocation: z.string().max(120).default('Verified School Campus'),
    });
    const parsed = schema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid check-in payload'});
      return;
    }
    const targetUserId =
      parsed.data.userId && ADMIN_LEADERSHIP_ROLES.includes(req.auth!.role) ? parsed.data.userId : req.auth!.id;
    const schoolId = req.auth!.schoolId;
    const now = new Date().toISOString();

    const existing = db
      .prepare(`SELECT id FROM staff_hr_profiles WHERE user_id = ? AND school_id = ?`)
      .get(targetUserId, schoolId);
    if (existing) {
      db.prepare(
        `UPDATE staff_hr_profiles SET last_check_in_at = ?, last_check_in_method = ?, last_check_in_geo = ?, updated_at = ?
         WHERE user_id = ? AND school_id = ?`,
      ).run(now, parsed.data.method, parsed.data.geoLocation.trim(), now, targetUserId, schoolId);
    } else {
      db.prepare(
        `INSERT INTO staff_hr_profiles (id, school_id, user_id, employee_code, last_check_in_at, last_check_in_method, last_check_in_geo, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `hr_${crypto.randomUUID().slice(0, 8)}`,
        schoolId,
        targetUserId,
        `EMP-${targetUserId.slice(-4).toUpperCase()}`,
        now,
        parsed.data.method,
        parsed.data.geoLocation.trim(),
        now,
      );
    }
    res.json({ok: true, userId: targetUserId, lastCheckInAt: now, method: parsed.data.method});
  });

  router.get('/admin/recruitment', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const vacRows = db
      .prepare(
        `SELECT v.*, (SELECT COUNT(*) FROM recruitment_candidates c WHERE c.vacancy_id = v.id AND c.school_id = v.school_id) as applicants_count
         FROM recruitment_vacancies v WHERE v.school_id = ? ORDER BY v.created_at DESC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;
    const candRows = db
      .prepare(
        `SELECT c.*, v.title as vacancy_title
         FROM recruitment_candidates c
         LEFT JOIN recruitment_vacancies v ON c.vacancy_id = v.id AND v.school_id = c.school_id
         WHERE c.school_id = ? ORDER BY c.created_at DESC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const vacancies: RecruitmentVacancy[] = vacRows.map((v) => ({
      id: String(v.id),
      schoolId: String(v.school_id),
      branchId: v.branch_id ? String(v.branch_id) : null,
      title: String(v.title),
      department: String(v.department),
      designation: String(v.designation),
      employmentType: String(v.employment_type) as RecruitmentVacancy['employmentType'],
      status: String(v.status) as RecruitmentVacancy['status'],
      applicantsCount: Number(v.applicants_count ?? 0),
      closingDate: String(v.closing_date),
      createdAt: String(v.created_at),
    }));

    const candidates: RecruitmentCandidate[] = candRows.map((c) => ({
      id: String(c.id),
      schoolId: String(c.school_id),
      vacancyId: String(c.vacancy_id),
      vacancyTitle: String(c.vacancy_title ?? ''),
      candidateName: String(c.candidate_name),
      email: String(c.email),
      phone: String(c.phone),
      qualificationSummary: String(c.qualification_summary ?? ''),
      interviewScore: c.interview_score === null || c.interview_score === undefined ? null : Number(c.interview_score),
      stage: String(c.stage) as RecruitmentCandidate['stage'],
      notes: String(c.notes ?? ''),
      createdAt: String(c.created_at),
    }));

    res.json({vacancies, candidates});
  });

  router.post(
    '/admin/recruitment/vacancies',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        branchId: z.string().nullable().optional(),
        title: z.string().min(3).max(140),
        department: z.string().min(2).max(100),
        designation: z.string().min(2).max(100),
        employmentType: z.enum(['Full-Time', 'Part-Time', 'Contract']).default('Full-Time'),
        closingDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid vacancy payload'});
        return;
      }
      const d = parsed.data;
      const id = `vac_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO recruitment_vacancies (id, school_id, branch_id, title, department, designation, employment_type, status, closing_date, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
      ).run(id, req.auth!.schoolId, d.branchId ?? null, d.title.trim(), d.department.trim(), d.designation.trim(), d.employmentType, d.closingDate, now);
      res.status(201).json({id, ...d, status: 'open', applicantsCount: 0, createdAt: now});
    },
  );

  router.post(
    '/admin/recruitment/candidates',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        vacancyId: z.string().min(1),
        candidateName: z.string().min(2).max(120),
        email: z.string().email(),
        phone: z.string().min(7).max(25),
        qualificationSummary: z.string().max(300).default(''),
        interviewScore: z.number().min(0).max(100).nullable().optional(),
        stage: z.enum(['applied', 'shortlisted', 'interviewed', 'offer_sent', 'hired', 'rejected']).default('applied'),
        notes: z.string().max(300).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid candidate payload'});
        return;
      }
      const d = parsed.data;
      const id = `cand_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO recruitment_candidates (id, school_id, vacancy_id, candidate_name, email, phone, qualification_summary, interview_score, stage, notes, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.auth!.schoolId,
        d.vacancyId,
        d.candidateName.trim(),
        d.email.trim(),
        d.phone.trim(),
        d.qualificationSummary.trim(),
        d.interviewScore ?? null,
        d.stage,
        d.notes.trim(),
        now,
      );
      res.status(201).json({id, ...d, createdAt: now});
    },
  );

  router.patch(
    '/admin/recruitment/candidates/:id',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        stage: z.enum(['applied', 'shortlisted', 'interviewed', 'offer_sent', 'hired', 'rejected']),
        interviewScore: z.number().min(0).max(100).nullable().optional(),
        notes: z.string().max(300).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid candidate update'});
        return;
      }
      db.prepare(
        `UPDATE recruitment_candidates SET stage = ?, interview_score = COALESCE(?, interview_score), notes = COALESCE(?, notes)
         WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.stage,
        parsed.data.interviewScore ?? null,
        parsed.data.notes ?? null,
        String(req.params.id),
        req.auth!.schoolId,
      );
      res.json({ok: true, stage: parsed.data.stage});
    },
  );

  router.get('/admin/appraisals', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT a.*, u.full_name as staff_name, u.designation
         FROM staff_appraisals a
         JOIN users u ON a.staff_user_id = u.id AND u.school_id = a.school_id
         WHERE a.school_id = ? ORDER BY a.reviewed_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: StaffPerformanceAppraisal[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      staffUserId: String(r.staff_user_id),
      staffName: String(r.staff_name),
      designation: String(r.designation || 'Staff'),
      reviewPeriod: String(r.review_period),
      goalsSummary: String(r.goals_summary),
      observationNotes: String(r.observation_notes ?? ''),
      feedback360Summary: String(r.feedback_360_summary ?? ''),
      overallScore: Number(r.overall_score ?? 80),
      rating: String(r.rating) as StaffPerformanceAppraisal['rating'],
      reviewerName: String(r.reviewer_name),
      reviewedAt: String(r.reviewed_at),
    }));
    res.json(list);
  });

  router.post(
    '/admin/appraisals',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        staffUserId: z.string().min(1),
        reviewPeriod: z.string().min(2).max(60),
        goalsSummary: z.string().min(3).max(500),
        observationNotes: z.string().max(500).default(''),
        feedback360Summary: z.string().max(500).default(''),
        overallScore: z.number().min(0).max(100),
        rating: z.enum(['Outstanding', 'Exceeds Expectations', 'Meets Expectations', 'Needs Support']),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid appraisal payload'});
        return;
      }
      const d = parsed.data;
      const id = `apr_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO staff_appraisals (id, school_id, staff_user_id, review_period, goals_summary, observation_notes, feedback_360_summary, overall_score, rating, reviewer_name, reviewed_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.auth!.schoolId,
        d.staffUserId,
        d.reviewPeriod.trim(),
        d.goalsSummary.trim(),
        d.observationNotes.trim(),
        d.feedback360Summary.trim(),
        d.overallScore,
        d.rating,
        req.auth!.fullName,
        now,
      );
      res.status(201).json({id, ...d, reviewerName: req.auth!.fullName, reviewedAt: now});
    },
  );

  // ============================================================
  // 5. Teaching & Non-Teaching Specialist Desks
  // ============================================================
  router.get('/admin/exams', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT e.*, COALESCE(c.name, 'All') as class_name
         FROM exam_timetable_entries e
         LEFT JOIN classes c ON e.class_id = c.id AND c.school_id = e.school_id
         WHERE e.school_id = ? ORDER BY e.exam_date ASC, e.start_time ASC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: ExamTimetableEntry[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      classId: String(r.class_id),
      className: String(r.class_name),
      subject: String(r.subject),
      examDate: String(r.exam_date),
      startTime: String(r.start_time),
      endTime: String(r.end_time),
      hallName: String(r.hall_name),
      invigilatorName: String(r.invigilator_name),
      markEntryStatus: String(r.mark_entry_status) as ExamTimetableEntry['markEntryStatus'],
      createdAt: String(r.created_at),
    }));
    res.json(list);
  });

  router.post('/admin/exams', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES, 'proctor', 'teacher'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      classId: z.string().min(1),
      subject: z.string().min(2).max(120),
      examDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      startTime: z.string().min(4).max(10),
      endTime: z.string().min(4).max(10),
      hallName: z.string().min(2).max(100),
      invigilatorName: z.string().min(2).max(100),
      markEntryStatus: z.enum(['locked', 'open', 'moderated', 'published']).default('open'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid exam timetable slot'});
      return;
    }
    const d = parsed.data;
    const id = `exm_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO exam_timetable_entries (id, school_id, branch_id, class_id, subject, exam_date, start_time, end_time, hall_name, invigilator_name, mark_entry_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, d.classId, d.subject.trim(), d.examDate, d.startTime, d.endTime, d.hallName.trim(), d.invigilatorName.trim(), d.markEntryStatus, now);
    res.status(201).json({id, ...d, createdAt: now});
  });

  router.patch('/admin/exams/:id', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES, 'proctor'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({markEntryStatus: z.enum(['locked', 'open', 'moderated', 'published'])});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid exam mark window status'});
      return;
    }
    db.prepare(`UPDATE exam_timetable_entries SET mark_entry_status = ? WHERE id = ? AND school_id = ?`).run(
      parsed.data.markEntryStatus,
      String(req.params.id),
      req.auth!.schoolId,
    );
    res.json({ok: true, markEntryStatus: parsed.data.markEntryStatus});
  });

  router.get('/admin/curriculum-map', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM curriculum_map_entries WHERE school_id = ? ORDER BY level, subject`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: CurriculumMapEntry[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      level: String(r.level) as SchoolLevel,
      curriculum: String(r.curriculum) as ClassCurriculum,
      subject: String(r.subject),
      standardCode: String(r.standard_code),
      strandTitle: String(r.strand_title),
      termLabel: String(r.term_label),
      pacingWeeks: String(r.pacing_weeks),
      coverageStatus: String(r.coverage_status) as CurriculumMapEntry['coverageStatus'],
      coordinatorNote: String(r.coordinator_note ?? ''),
    }));
    res.json(list);
  });

  router.post('/admin/curriculum-map', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES, 'teacher'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']),
      subject: z.string().min(2).max(100),
      standardCode: z.string().min(2).max(60),
      strandTitle: z.string().min(2).max(160),
      termLabel: z.string().default('Term 1'),
      pacingWeeks: z.string().default('Weeks 1–4'),
      coverageStatus: z.enum(['planned', 'in_progress', 'completed']).default('in_progress'),
      coordinatorNote: z.string().max(300).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid curriculum mapping payload'});
      return;
    }
    const d = parsed.data;
    const id = `cur_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO curriculum_map_entries (id, school_id, level, curriculum, subject, standard_code, strand_title, term_label, pacing_weeks, coverage_status, coordinator_note)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.level, d.curriculum, d.subject.trim(), d.standardCode.trim(), d.strandTitle.trim(), d.termLabel, d.pacingWeeks, d.coverageStatus, d.coordinatorNote.trim());
    res.status(201).json({id, ...d});
  });

  // Front Office & Secretary Desk (Visitors, Enquiries, Minutes)
  router.get('/admin/front-office', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const vRows = db
      .prepare(`SELECT * FROM front_office_visitors WHERE school_id = ? ORDER BY check_in_at DESC LIMIT 60`)
      .all(schoolId) as Array<Record<string, unknown>>;
    const eRows = db
      .prepare(`SELECT * FROM front_office_enquiries WHERE school_id = ? ORDER BY created_at DESC LIMIT 60`)
      .all(schoolId) as Array<Record<string, unknown>>;

    const visitors: FrontOfficeVisitor[] = vRows.map((v) => ({
      id: String(v.id),
      schoolId: String(v.school_id),
      branchId: v.branch_id ? String(v.branch_id) : null,
      visitorName: String(v.visitor_name),
      phone: String(v.phone),
      organization: String(v.organization ?? ''),
      purpose: String(v.purpose),
      hostStaffName: String(v.host_staff_name),
      badgeNumber: String(v.badge_number),
      checkInAt: String(v.check_in_at),
      checkOutAt: v.check_out_at ? String(v.check_out_at) : null,
      status: String(v.status) as FrontOfficeVisitor['status'],
    }));
    const enquiries: FrontOfficeEnquiry[] = eRows.map((e) => ({
      id: String(e.id),
      schoolId: String(e.school_id),
      branchId: e.branch_id ? String(e.branch_id) : null,
      entryType: String(e.entry_type) as FrontOfficeEnquiry['entryType'],
      contactName: String(e.contact_name),
      contactChannel: String(e.contact_channel),
      subject: String(e.subject),
      summary: String(e.summary),
      status: String(e.status) as FrontOfficeEnquiry['status'],
      recordedBy: String(e.recorded_by),
      createdAt: String(e.created_at),
    }));
    res.json({visitors, enquiries});
  });

  router.post('/admin/front-office/visitors', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      visitorName: z.string().min(2).max(120),
      phone: z.string().min(6).max(30),
      organization: z.string().max(120).default('Parent / Visitor'),
      purpose: z.string().min(2).max(200),
      hostStaffName: z.string().min(2).max(120),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid visitor registration payload'});
      return;
    }
    const d = parsed.data;
    const id = `vis_${crypto.randomUUID().slice(0, 8)}`;
    const badge = `VST-${String(Math.floor(100 + Math.random() * 899))}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO front_office_visitors (id, school_id, branch_id, visitor_name, phone, organization, purpose, host_staff_name, badge_number, check_in_at, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'on_site')`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, d.visitorName.trim(), d.phone.trim(), d.organization.trim(), d.purpose.trim(), d.hostStaffName.trim(), badge, now);
    res.status(201).json({id, ...d, badgeNumber: badge, checkInAt: now, status: 'on_site'});
  });

  router.patch('/admin/front-office/visitors/:id/checkout', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const now = new Date().toISOString();
    db.prepare(`UPDATE front_office_visitors SET status = 'checked_out', check_out_at = ? WHERE id = ? AND school_id = ?`).run(
      now,
      String(req.params.id),
      req.auth!.schoolId,
    );
    res.json({ok: true, status: 'checked_out', checkOutAt: now});
  });

  router.post('/admin/front-office/enquiries', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      entryType: z.enum(['enquiry', 'correspondence', 'minutes']).default('enquiry'),
      contactName: z.string().min(2).max(120),
      contactChannel: z.string().max(60).default('Phone Call'),
      subject: z.string().min(2).max(160),
      summary: z.string().min(3).max(1000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid front office entry payload'});
      return;
    }
    const d = parsed.data;
    const id = `enq_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO front_office_enquiries (id, school_id, branch_id, entry_type, contact_name, contact_channel, subject, summary, status, recorded_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, d.entryType, d.contactName.trim(), d.contactChannel.trim(), d.subject.trim(), d.summary.trim(), req.auth!.fullName, now);
    res.status(201).json({id, ...d, status: 'open', recordedBy: req.auth!.fullName, createdAt: now});
  });

  // IT Officer: Helpdesk Tickets, Password Resets, 2FA/SSO/Data Retention/Backups
  router.get('/admin/it-tickets', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM it_helpdesk_tickets WHERE school_id = ? ORDER BY created_at DESC`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const tickets: ItHelpdeskTicket[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      ticketNo: String(r.ticket_no),
      category: String(r.category) as ItHelpdeskTicket['category'],
      priority: String(r.priority) as ItHelpdeskTicket['priority'],
      subject: String(r.subject),
      description: String(r.description),
      requesterName: String(r.requester_name),
      assignedTo: String(r.assigned_to ?? 'IT Officer'),
      status: String(r.status) as ItHelpdeskTicket['status'],
      createdAt: String(r.created_at),
    }));
    res.json(tickets);
  });

  router.post('/admin/it-tickets', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      category: z.enum(['Hardware', 'Network', 'Portal Access', 'LMS Config', 'Integration']),
      priority: z.enum(['low', 'medium', 'high', 'critical']).default('medium'),
      subject: z.string().min(3).max(160),
      description: z.string().min(3).max(800),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid IT helpdesk ticket'});
      return;
    }
    const d = parsed.data;
    const id = `it_${crypto.randomUUID().slice(0, 8)}`;
    const ticketNo = `TKT-${String(Math.floor(2000 + Math.random() * 7999))}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO it_helpdesk_tickets (id, school_id, branch_id, ticket_no, category, priority, subject, description, requester_name, assigned_to, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'IT Officer', 'open', ?)`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, ticketNo, d.category, d.priority, d.subject.trim(), d.description.trim(), req.auth!.fullName, now);
    res.status(201).json({id, ticketNo, ...d, requesterName: req.auth!.fullName, status: 'open', createdAt: now});
  });

  router.patch('/admin/it-tickets/:id', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({status: z.enum(['open', 'in_progress', 'resolved'])});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid ticket status'});
      return;
    }
    db.prepare(`UPDATE it_helpdesk_tickets SET status = ? WHERE id = ? AND school_id = ?`).run(
      parsed.data.status,
      String(req.params.id),
      req.auth!.schoolId,
    );
    res.json({ok: true, status: parsed.data.status});
  });

  router.post(
    '/admin/it/reset-password',
    requireAuth,
    requireRole('school_admin', 'head_principal'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        targetUserId: z.string().min(1),
        newPassword: z.string().min(6).max(120),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Password must be at least 6 characters'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const target = db
        .prepare(`SELECT id, full_name, email, role FROM users WHERE id = ? AND school_id = ?`)
        .get(parsed.data.targetUserId, schoolId) as {id: string; full_name: string; email: string; role: UserRole} | undefined;
      if (!target) {
        res.status(404).json({error: 'Target user not found in this school'});
        return;
      }
      if (target.role === 'proprietor' || target.role === 'school_owner') {
        res.status(403).json({error: 'IT password reset cannot overwrite Proprietor root credentials'});
        return;
      }

      db.prepare(`UPDATE users SET password_hash = ? WHERE id = ? AND school_id = ?`).run(
        hashPassword(parsed.data.newPassword),
        target.id,
        schoolId,
      );
      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'it.password_reset_issued',
        entityType: 'user',
        entityId: target.id,
        details: {targetEmail: target.email, device: getRequestDeviceInfo(req)},
      });
      res.json({ok: true, targetEmail: target.email, targetName: target.full_name});
    },
  );

  router.get('/admin/security-policy', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const row = db.prepare(`SELECT * FROM school_security_policies WHERE school_id = ?`).get(schoolId) as
      | Record<string, unknown>
      | undefined;
    const policy: SecurityPrivacySettings = {
      schoolId,
      require2faForStaff: row ? Boolean(row.require_2fa_for_staff) : false,
      ssoProvider: (row?.sso_provider ? String(row.sso_provider) : 'None') as SecurityPrivacySettings['ssoProvider'],
      dataRetentionMonths: row ? Number(row.data_retention_months ?? 84) : 84,
      act843DpoName: row?.act_843_dpo_name ? String(row.act_843_dpo_name) : 'Administrator / IT Office',
      lmsPluginsEnabled: row?.lms_plugins_json
        ? (JSON.parse(String(row.lms_plugins_json)) as string[])
        : ['Attendance Sync', 'MoMo Gateway', 'Live Video Rooms'],
      preferredLanguage: (row?.preferred_language ? String(row.preferred_language) : 'English') as SecurityPrivacySettings['preferredLanguage'],
      highContrastDefault: row ? Boolean(row.high_contrast_default) : false,
      lastBackupAt: row?.last_backup_at ? String(row.last_backup_at) : null,
      openApiWebhooksCount: row ? Number(row.open_api_webhooks_count ?? 2) : 2,
    };
    res.json(policy);
  });

  router.put('/admin/security-policy', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      require2faForStaff: z.boolean(),
      ssoProvider: z.enum(['None', 'Google Workspace', 'Microsoft Entra ID']),
      dataRetentionMonths: z.number().int().min(12).max(240),
      act843DpoName: z.string().min(2).max(120),
      lmsPluginsEnabled: z.array(z.string()).default([]),
      preferredLanguage: z.enum(['English', 'Twi (Akan)', 'Ga', 'Ewe', 'French']).default('English'),
      highContrastDefault: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid security policy payload'});
      return;
    }
    const d = parsed.data;
    const schoolId = req.auth!.schoolId;
    db.prepare(
      `INSERT INTO school_security_policies (school_id, require_2fa_for_staff, sso_provider, data_retention_months, act_843_dpo_name, lms_plugins_json, preferred_language, high_contrast_default)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(school_id) DO UPDATE SET
         require_2fa_for_staff = excluded.require_2fa_for_staff,
         sso_provider = excluded.sso_provider,
         data_retention_months = excluded.data_retention_months,
         act_843_dpo_name = excluded.act_843_dpo_name,
         lms_plugins_json = excluded.lms_plugins_json,
         preferred_language = excluded.preferred_language,
         high_contrast_default = excluded.high_contrast_default`,
    ).run(
      schoolId,
      d.require2faForStaff ? 1 : 0,
      d.ssoProvider,
      d.dataRetentionMonths,
      d.act843DpoName.trim(),
      JSON.stringify(d.lmsPluginsEnabled),
      d.preferredLanguage,
      d.highContrastDefault ? 1 : 0,
    );
    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'it.security_policy_updated',
      entityType: 'security_policy',
      entityId: schoolId,
      details: {require2faForStaff: d.require2faForStaff, ssoProvider: d.ssoProvider, device: getRequestDeviceInfo(req)},
    });
    res.json({ok: true, schoolId, ...d});
  });

  router.post('/admin/it/run-backup', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO school_security_policies (school_id, last_backup_at) VALUES (?, ?)
       ON CONFLICT(school_id) DO UPDATE SET last_backup_at = excluded.last_backup_at`,
    ).run(schoolId, now);
    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'it.snapshot_backup_completed',
      entityType: 'school',
      entityId: schoolId,
      details: {backupAt: now, device: getRequestDeviceInfo(req)},
    });
    res.json({ok: true, lastBackupAt: now});
  });

  // Guidance Counsellor / Welfare Officer (Strictly Isolated Confidential Records)
  router.get('/admin/counsellor-notes', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canAccessConfidentialScope(db, req, 'view_counsellor_notes')) {
      res.status(403).json({
        error: 'Confidential Guidance & Safeguarding notes are restricted to authorized Welfare Officers and School Leadership.',
      });
      return;
    }
    const rows = db
      .prepare(
        `SELECT n.*, s.first_name || ' ' || s.last_name as student_name, COALESCE(c.name, 'Unassigned') as class_name
         FROM counsellor_case_notes n
         JOIN students s ON n.student_id = s.id AND s.school_id = n.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE n.school_id = ?
         ORDER BY n.created_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: CounsellorCaseNote[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      className: String(r.class_name),
      caseCategory: String(r.case_category) as CounsellorCaseNote['caseCategory'],
      riskLevel: String(r.risk_level) as CounsellorCaseNote['riskLevel'],
      summary: String(r.summary),
      referralTo: String(r.referral_to ?? ''),
      nextCheckInDate: String(r.next_check_in_date ?? ''),
      counsellorName: String(r.counsellor_name),
      createdAt: String(r.created_at),
    }));
    res.json(list);
  });

  router.post('/admin/counsellor-notes', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canAccessConfidentialScope(db, req, 'view_counsellor_notes')) {
      res.status(403).json({error: 'Unauthorized to record confidential safeguarding or counselling case notes.'});
      return;
    }
    const schema = z.object({
      studentId: z.string().min(1),
      caseCategory: z.enum(['Wellbeing', 'Academic Stress', 'Safeguarding', 'Family Support', 'Career Guidance']),
      riskLevel: z.enum(['low', 'moderate', 'high']),
      summary: z.string().min(4).max(1200),
      referralTo: z.string().max(120).default(''),
      nextCheckInDate: z.string().max(20).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid confidential case note payload'});
      return;
    }
    const d = parsed.data;
    const id = `cns_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO counsellor_case_notes (id, school_id, student_id, case_category, risk_level, summary, referral_to, next_check_in_date, counsellor_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.studentId, d.caseCategory, d.riskLevel, d.summary.trim(), d.referralTo.trim(), d.nextCheckInDate, req.auth!.fullName, now);
    res.status(201).json({id, ...d, counsellorName: req.auth!.fullName, createdAt: now});
  });

  // School Nurse / Health Officer (Clinic Visits, Allergies, Vaccinations)
  router.get('/admin/clinic-visits', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canAccessConfidentialScope(db, req, 'view_clinic_records')) {
      res.status(403).json({
        error: 'Learner medical clinic logs and allergy records are restricted to the School Nurse and School Leadership.',
      });
      return;
    }
    const rows = db
      .prepare(
        `SELECT v.*, s.first_name || ' ' || s.last_name as student_name, COALESCE(c.name, 'Unassigned') as class_name
         FROM nurse_clinic_visits v
         JOIN students s ON v.student_id = s.id AND s.school_id = v.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE v.school_id = ?
         ORDER BY v.visit_date DESC, v.created_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: NurseClinicVisit[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      className: String(r.class_name),
      visitDate: String(r.visit_date),
      symptoms: String(r.symptoms),
      allergyAlert: String(r.allergy_alert ?? ''),
      vaccinationNote: String(r.vaccination_note ?? ''),
      treatmentGiven: String(r.treatment_given),
      parentNotified: Boolean(r.parent_notified),
      nurseName: String(r.nurse_name),
      createdAt: String(r.created_at),
    }));
    res.json(list);
  });

  router.post('/admin/clinic-visits', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!canAccessConfidentialScope(db, req, 'view_clinic_records')) {
      res.status(403).json({error: 'Unauthorized to write clinic medical records.'});
      return;
    }
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      studentId: z.string().min(1),
      visitDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      symptoms: z.string().min(2).max(400),
      allergyAlert: z.string().max(200).default('None reported'),
      vaccinationNote: z.string().max(200).default(''),
      treatmentGiven: z.string().min(2).max(400),
      parentNotified: z.boolean().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid clinic visit payload'});
      return;
    }
    const d = parsed.data;
    const id = `nrs_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const visitDate = d.visitDate ?? now.slice(0, 10);
    db.prepare(
      `INSERT INTO nurse_clinic_visits (id, school_id, branch_id, student_id, visit_date, symptoms, allergy_alert, vaccination_note, treatment_given, parent_notified, nurse_name, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, d.studentId, visitDate, d.symptoms.trim(), d.allergyAlert.trim(), d.vaccinationNote.trim(), d.treatmentGiven.trim(), d.parentNotified ? 1 : 0, req.auth!.fullName, now);
    res.status(201).json({id, ...d, visitDate, nurseName: req.auth!.fullName, createdAt: now});
  });

  // Transport & Gate Security Logs
  router.get('/admin/transport-gate', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM transport_gate_logs WHERE school_id = ? ORDER BY logged_at DESC LIMIT 60`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const list: TransportGateLog[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      branchId: r.branch_id ? String(r.branch_id) : null,
      logType: String(r.log_type) as TransportGateLog['logType'],
      routeOrGateName: String(r.route_or_gate_name),
      vehicleOrBadge: String(r.vehicle_or_badge ?? ''),
      driverOrOfficer: String(r.driver_or_officer),
      studentsCount: Number(r.students_count ?? 0),
      status: String(r.status) as TransportGateLog['status'],
      notes: String(r.notes ?? ''),
      loggedAt: String(r.logged_at),
    }));
    res.json(list);
  });

  router.post('/admin/transport-gate', requireAuth, requireRole(...STAFF_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      branchId: z.string().nullable().optional(),
      logType: z.enum(['bus_route', 'gate_security']),
      routeOrGateName: z.string().min(2).max(120),
      vehicleOrBadge: z.string().max(60).default(''),
      driverOrOfficer: z.string().min(2).max(100),
      studentsCount: z.number().int().min(0).default(0),
      status: z.enum(['on_schedule', 'completed', 'alert']).default('on_schedule'),
      notes: z.string().max(400).default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid transport/gate log payload'});
      return;
    }
    const d = parsed.data;
    const id = `trn_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO transport_gate_logs (id, school_id, branch_id, log_type, route_or_gate_name, vehicle_or_badge, driver_or_officer, students_count, status, notes, logged_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.branchId ?? null, d.logType, d.routeOrGateName.trim(), d.vehicleOrBadge.trim(), d.driverOrOfficer.trim(), d.studentsCount, d.status, d.notes.trim(), now);
    res.status(201).json({id, ...d, loggedAt: now});
  });

  // ============================================================
  // 6. Automation Engine ("If This, Then That") & Server-Side Gemini Assistant
  // ============================================================
  router.get('/admin/automations', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const rows = db.prepare(`SELECT * FROM automation_rules WHERE school_id = ? ORDER BY name`).all(req.auth!.schoolId) as Array<
      Record<string, unknown>
    >;
    const rules: AutomationRule[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      name: String(r.name),
      triggerEvent: String(r.trigger_event) as AutomationRule['triggerEvent'],
      conditionSummary: String(r.condition_summary),
      actionType: String(r.action_type) as AutomationRule['actionType'],
      targetChannelOrRole: String(r.target_channel_or_role),
      isEnabled: Boolean(r.is_enabled),
      triggerCount: Number(r.trigger_count ?? 0),
      lastTriggeredAt: r.last_triggered_at ? String(r.last_triggered_at) : null,
      lastResult: String(r.last_result ?? ''),
    }));
    res.json(rules);
  });

  router.post('/admin/automations', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().min(3).max(140),
      triggerEvent: z.enum(['fee_overdue', 'attendance_low', 'cert_expiring', 'low_stock', 'ticket_critical']),
      conditionSummary: z.string().min(3).max(200),
      actionType: z.enum(['send_reminder', 'flag_account', 'create_task', 'notify_role']),
      targetChannelOrRole: z.string().min(2).max(100),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid automation rule payload'});
      return;
    }
    const d = parsed.data;
    const id = `auto_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(
      `INSERT INTO automation_rules (id, school_id, name, trigger_event, condition_summary, action_type, target_channel_or_role, is_enabled, trigger_count, last_result)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, 0, 'Ready to evaluate')`,
    ).run(id, req.auth!.schoolId, d.name.trim(), d.triggerEvent, d.conditionSummary.trim(), d.actionType, d.targetChannelOrRole.trim());
    res.status(201).json({id, ...d, isEnabled: true, triggerCount: 0, lastTriggeredAt: null, lastResult: 'Ready to evaluate'});
  });

  router.patch('/admin/automations/:id', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schema = z.object({isEnabled: z.boolean()});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid automation toggle payload'});
      return;
    }
    db.prepare(`UPDATE automation_rules SET is_enabled = ? WHERE id = ? AND school_id = ?`).run(
      parsed.data.isEnabled ? 1 : 0,
      String(req.params.id),
      req.auth!.schoolId,
    );
    res.json({ok: true, isEnabled: parsed.data.isEnabled});
  });

  router.post('/admin/automations/run', requireAuth, requireRole(...ADMIN_LEADERSHIP_ROLES), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const rules = db
      .prepare(`SELECT * FROM automation_rules WHERE school_id = ? AND is_enabled = 1`)
      .all(schoolId) as Array<Record<string, unknown>>;
    const now = new Date().toISOString();
    const executionSummaries: Array<{ruleId: string; name: string; matchedCount: number; result: string}> = [];

    for (const rule of rules) {
      const ev = String(rule.trigger_event);
      let matchedCount = 0;
      let result = 'No matching anomalies found';

      if (ev === 'fee_overdue') {
        const overdue = db
          .prepare(`SELECT COUNT(*) as c FROM fee_invoices WHERE school_id = ? AND balance_ghs > 0 AND status IN ('unpaid', 'partial')`)
          .get(schoolId) as {c: number};
        matchedCount = overdue.c;
        if (matchedCount > 0) {
          result = `Queued fee reminder & verified hold flags for ${matchedCount} overdue account(s)`;
        }
      } else if (ev === 'attendance_low') {
        const absent = db
          .prepare(`SELECT COUNT(DISTINCT student_id) as c FROM attendance WHERE school_id = ? AND status = 'absent'`)
          .get(schoolId) as {c: number};
        matchedCount = absent.c;
        if (matchedCount > 0) {
          result = `Flagged ${matchedCount} learner(s) with recent absences for Welfare & Parent alert`;
        }
      } else if (ev === 'cert_expiring') {
        const overview = buildCommandOverview(db, schoolId, null);
        matchedCount = overview.expiringCertificationsCount;
        if (matchedCount > 0) {
          result = `Alerted HR desk on ${matchedCount} staff license/certification(s) due within 45 days`;
        }
      } else if (ev === 'low_stock') {
        const lowStock = db
          .prepare(`SELECT COUNT(*) as c FROM inventory_items WHERE school_id = ? AND quantity_on_hand <= reorder_level`)
          .get(schoolId) as {c: number};
        matchedCount = lowStock.c;
        if (matchedCount > 0) {
          result = `Notified Store Keeper & Bursar of ${matchedCount} low-stock SKU(s)`;
        }
      } else if (ev === 'ticket_critical') {
        const crit = db
          .prepare(`SELECT COUNT(*) as c FROM it_helpdesk_tickets WHERE school_id = ? AND priority IN ('high', 'critical') AND status != 'resolved'`)
          .get(schoolId) as {c: number};
        matchedCount = crit.c;
        if (matchedCount > 0) {
          result = `Escalated ${matchedCount} high/critical IT ticket(s) to Admin / IT Office`;
        }
      }

      db.prepare(
        `UPDATE automation_rules SET trigger_count = trigger_count + ?, last_triggered_at = ?, last_result = ? WHERE id = ? AND school_id = ?`,
      ).run(matchedCount > 0 ? 1 : 0, now, result, String(rule.id), schoolId);

      executionSummaries.push({ruleId: String(rule.id), name: String(rule.name), matchedCount, result});
    }

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'admin.automation_engine_executed',
      entityType: 'automation_engine',
      entityId: schoolId,
      details: {rulesEvaluated: executionSummaries.length, device: getRequestDeviceInfo(req)},
    });

    res.json({executedAt: now, results: executionSummaries});
  });

  // Server-Side Gemini AI Assistant for Administration Hub (Letters, Reports, Staff Q&A, At-Risk Prediction)
  router.post(
    '/admin/ai-assist',
    requireAuth,
    requireRole(...ADMIN_LEADERSHIP_ROLES, 'bursar'),
    async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        mode: z.enum(['draft_letter', 'summarize_report', 'staff_query', 'predict_at_risk']),
        prompt: z.string().min(2).max(1500),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Enter a clear prompt or question for the Administration AI Assistant.'});
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error:
            'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY under Settings > Secrets in AI Studio to use Administration AI Assistant.',
        });
        return;
      }

      const schoolId = req.auth!.schoolId;
      const schoolRow = db.prepare(`SELECT name, active_term, academic_year, region, district FROM schools WHERE id = ?`).get(schoolId) as Record<
        string,
        unknown
      >;
      const overview = buildCommandOverview(db, schoolId, null);

      const atRiskContext =
        parsed.data.mode === 'predict_at_risk'
          ? db
              .prepare(
                `SELECT s.student_code, s.first_name || ' ' || s.last_name as name,
                   COALESCE((SELECT ROUND(AVG(g.total_score), 1) FROM grades g WHERE g.student_id = s.id), 0) as avg_score,
                   COALESCE((SELECT COUNT(*) FROM attendance a WHERE a.student_id = s.id AND a.status = 'absent'), 0) as absences,
                   COALESCE((SELECT balance_ghs FROM fee_invoices f WHERE f.student_id = s.id ORDER BY updated_at DESC LIMIT 1), 0) as fee_balance
                 FROM students s WHERE s.school_id = ? AND s.status = 'active' LIMIT 20`,
              )
              .all(schoolId)
          : [];

      try {
        const ai = new GoogleGenAI({apiKey, httpOptions: {headers: {'User-Agent': 'aistudio-build'}}});
        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents:
            `You are a senior Ghanaian school administration & operations analyst assisting ${String(schoolRow.name)} (${String(schoolRow.active_term)} ${String(schoolRow.academic_year)}, ${String(schoolRow.district)}).\n` +
            `Task mode: ${parsed.data.mode}\n` +
            `Live Command Centre Snapshot: ${JSON.stringify(overview)}\n` +
            (atRiskContext.length > 0 ? `Active Learners Metrics: ${JSON.stringify(atRiskContext)}\n` : '') +
            `Request: ${parsed.data.prompt.trim()}\n` +
            `Return JSON with title (string), content (polished letter, executive summary, answer, or intervention plan), and bulletInsights (array of 3 concise actionable bullets).`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                title: {type: Type.STRING},
                content: {type: Type.STRING},
                bulletInsights: {type: Type.ARRAY, items: {type: Type.STRING}},
              },
              required: ['title', 'content', 'bulletInsights'],
            },
          },
        });
        const rawText = response.text;
        if (!rawText) {
          res.status(502).json({error: 'Gemini returned an empty administration response.'});
          return;
        }
        res.json({...JSON.parse(rawText), mode: parsed.data.mode, generatedAt: new Date().toISOString()});
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Administration AI error';
        res.status(502).json({error: `Gemini Administration Assistant failed: ${msg}`});
      }
    },
  );
}
