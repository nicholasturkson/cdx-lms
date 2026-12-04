import crypto from 'node:crypto';
import express from 'express';
import type Database from 'better-sqlite3';
import {z} from 'zod';
import type {
  AuthUser,
  ClassCurriculum,
  ClassRevenueBreakdown,
  EnrollmentSnapshotPoint,
  ExpenseCategory,
  ExternalConferenceProvider,
  GesCompliancePacket,
  GradingConfig,
  LibraryBook,
  LibraryLoan,
  LiveClassMode,
  LiveClassSession,
  LiveClassStatus,
  OwnerBriefingSummary,
  OwnerBroadcast,
  PayrollRun,
  PayrollRunItem,
  School,
  SchoolExpense,
  SchoolLevel,
  StaffAssignableRole,
  StaffAssignmentRequest,
  StaffAssignmentStatus,
  StaffPayrollProfile,
  StudentRestriction,
  TeacherActivityRosterItem,
  TeacherAssessmentType,
  TeacherClassSubjectOption,
  TeacherCpdCategory,
  TeacherCpdStatus,
  TeacherDepartmentProfile,
  TeacherLeaveStatus,
  TeacherLeaveType,
  UserRole,
} from '../shared/types.ts';
import {
  isFamilyPortalRole,
  isStaffAssignableRole,
  sanitizeSafeExternalConferenceUrl,
} from '../shared/types.ts';
import {
  CURRICULUM_FRAMEWORK_MAP,
  compileLessonSectionsToContent,
  isCurriculumFrameworkId,
  resolveBucketForAssessment,
  resolveCurriculumFramework,
  type CurriculumFrameworkId,
} from '../shared/curriculumTemplates.ts';
import {
  GRADING_PRESETS,
  appendAuditLog,
  computeGradeFromScores,
  ensureAccessiblePalette,
  generateMomoRef,
  reconcileMomoPayment,
  syncAttendanceBatch,
  verifyAuditChain,
} from './domain.ts';
import {
  type AuthenticatedRequest,
  hashPassword,
  requireAuth,
  requireRole,
  signAuthToken,
  verifyPassword,
} from './auth.ts';
import {DEFAULT_ONBOARDING_TEST_PASSWORD} from './db.ts';
import {
  MIN_LEARNER_DIRECT_AGE,
  buildConferenceSummaryForUser,
  conferenceRoomManager,
  evaluateConferenceAccess,
  mapLiveSessionRow,
} from './conference.ts';
import {registerBursaryRoutes} from './bursary.ts';
import {registerAdminRoutes} from './admin.ts';

const sseClientsBySchool = new Map<string, Set<express.Response>>();

function broadcastSchoolEvent(schoolId: string, event: string, payload: unknown): void {
  const clients = sseClientsBySchool.get(schoolId);
  if (!clients || clients.size === 0) return;
  const serialized = `event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const client of clients) {
    try {
      client.write(serialized);
    } catch {
      clients.delete(client);
    }
  }
}

function mapRestrictionRow(row: Record<string, unknown>): StudentRestriction {
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    studentId: String(row.student_id),
    studentName: row.student_name ? String(row.student_name) : undefined,
    studentCode: row.student_code ? String(row.student_code) : undefined,
    className: row.class_name ? String(row.class_name) : undefined,
    category: String(row.category) as StudentRestriction['category'],
    reason: String(row.reason),
    blockPortal: Boolean(row.block_portal),
    blockGrades: Boolean(row.block_grades),
    blockLibrary: Boolean(row.block_library),
    blockHomework: Boolean(row.block_homework),
    isActive: Boolean(row.is_active),
    restrictedById: String(row.restricted_by_id),
    restrictedByName: String(row.restricted_by_name),
    restrictedByRole: String(row.restricted_by_role) as UserRole,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    liftedAt: row.lifted_at ? String(row.lifted_at) : null,
  };
}

function getActiveStudentRestrictions(
  db: Database.Database,
  schoolId: string,
  studentIds?: string[],
): StudentRestriction[] {
  const rows = db
    .prepare(
      `SELECT r.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
       FROM student_restrictions r
       JOIN students s ON r.student_id = s.id AND s.school_id = r.school_id
       LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
       WHERE r.school_id = ? AND r.is_active = 1
       ORDER BY r.updated_at DESC`,
    )
    .all(schoolId) as Array<Record<string, unknown>>;

  const mapped = rows.map(mapRestrictionRow);
  if (!studentIds) return mapped;
  const allowed = new Set(studentIds);
  return mapped.filter((r) => allowed.has(r.studentId));
}

function checkStudentAccess(
  req: AuthenticatedRequest,
  res: express.Response,
  db: Database.Database,
  scope: 'portal' | 'grades' | 'library' | 'homework',
  targetStudentId?: string,
): boolean {
  if (!req.auth || req.auth.role !== 'student') return true;
  if (targetStudentId && !req.auth.linkedStudentIds.includes(targetStudentId)) {
    res.status(403).json({error: 'Students may only access their own academic profile'});
    return false;
  }
  const active = getActiveStudentRestrictions(db, req.auth.schoolId, req.auth.linkedStudentIds);
  const matching = active.filter((r) => {
    if (r.blockPortal) return true;
    if (scope === 'grades') return r.blockGrades;
    if (scope === 'library') return r.blockLibrary;
    if (scope === 'homework') return r.blockHomework;
    return false;
  });

  if (matching.length > 0) {
    res.status(403).json({
      error: matching[0].reason || 'Access restricted in real time by school administration',
      restricted: true,
      scope,
      restrictions: matching,
    });
    return false;
  }
  return true;
}

function mapSchoolRow(row: Record<string, unknown>): School {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    motto: String(row.motto),
    levels: JSON.parse(String(row.levels_json)) as SchoolLevel[],
    curriculumTrack: String(row.curriculum_track ?? 'Ghana National (NaCCA / BECE / WASSCE)'),
    region: String(row.region),
    district: String(row.district),
    logoUrl: String(row.logo_url),
    palette: JSON.parse(String(row.palette_json)),
    gradingConfig: JSON.parse(String(row.grading_config_json)) as GradingConfig,
    activeTerm: String(row.active_term),
    academicYear: String(row.academic_year),
    momoMerchantCode: String(row.momo_merchant_code),
    bankName: String(row.bank_name ?? ''),
    bankAccountName: String(row.bank_account_name ?? ''),
    bankAccountNumber: String(row.bank_account_number ?? ''),
    bankBranch: String(row.bank_branch ?? ''),
    staffApprovalDelegated: Boolean(row.staff_approval_delegated),
    staffApprovalDelegatedBy: row.staff_approval_delegated_by ? String(row.staff_approval_delegated_by) : null,
    staffApprovalDelegatedAt: row.staff_approval_delegated_at ? String(row.staff_approval_delegated_at) : null,
    createdAt: String(row.created_at),
  };
}

function defaultCurriculumFromTrack(track: string): ClassCurriculum {
  if (track.startsWith('TVET')) return 'TVET/Vocational';
  return track.startsWith('Ghana National') ? 'GES' : 'International';
}

function resolveCurriculum(
  studentOverride: unknown,
  classCurriculum: unknown,
  schoolTrack?: unknown,
): ClassCurriculum {
  if (
    studentOverride === 'GES' ||
    studentOverride === 'International' ||
    studentOverride === 'TVET/Vocational'
  ) {
    return studentOverride;
  }
  if (
    classCurriculum === 'GES' ||
    classCurriculum === 'International' ||
    classCurriculum === 'TVET/Vocational'
  ) {
    return classCurriculum;
  }
  return typeof schoolTrack === 'string' ? defaultCurriculumFromTrack(schoolTrack) : 'GES';
}

function mapUserRow(row: Record<string, unknown>): AuthUser {
  let perms: string[] = [];
  if (typeof row.permissions_json === 'string' && row.permissions_json) {
    try {
      const parsed = JSON.parse(row.permissions_json);
      if (Array.isArray(parsed)) perms = parsed.map(String);
    } catch {
      perms = [];
    }
  }
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    email: String(row.email),
    phone: String(row.phone),
    fullName: String(row.full_name),
    role: String(row.role) as UserRole,
    status: row.status === 'suspended' ? 'suspended' : 'active',
    assignedClassIds: JSON.parse(String(row.assigned_class_ids_json)) as string[],
    linkedStudentIds: JSON.parse(String(row.linked_student_ids_json)) as string[],
    branchId: row.branch_id ? String(row.branch_id) : null,
    branchName: row.branch_name ? String(row.branch_name) : null,
    designation: row.designation ? String(row.designation) : '',
    department: row.department ? String(row.department) : '',
    reportsToUserId: row.reports_to_user_id ? String(row.reports_to_user_id) : null,
    reportsToName: row.reports_to_name ? String(row.reports_to_name) : null,
    permissions: perms,
    twoFactorEnabled: Boolean(row.two_factor_enabled),
  };
}

function mapStaffAssignmentRow(row: Record<string, unknown>): StaffAssignmentRequest {
  return {
    id: String(row.id),
    schoolId: String(row.school_id),
    actionType: row.action_type === 'role_change' ? 'role_change' : 'new_account',
    targetUserId: row.target_user_id ? String(row.target_user_id) : null,
    fullName: String(row.full_name),
    email: String(row.email),
    phone: String(row.phone),
    requestedRole: String(row.requested_role) as StaffAssignableRole,
    previousRole: row.previous_role ? (String(row.previous_role) as UserRole) : null,
    assignedClassIds: JSON.parse(String(row.assigned_class_ids_json ?? '[]')) as string[],
    rationale: String(row.rationale ?? ''),
    status: String(row.status) as StaffAssignmentStatus,
    requestedById: String(row.requested_by_id),
    requestedByName: String(row.requested_by_name),
    requestedByRole: String(row.requested_by_role) as UserRole,
    requestedAt: String(row.requested_at),
    principalValidatedBy: row.principal_validated_by ? String(row.principal_validated_by) : null,
    principalValidatedAt: row.principal_validated_at ? String(row.principal_validated_at) : null,
    principalNote: String(row.principal_note ?? ''),
    adminItValidatedBy: row.admin_it_validated_by ? String(row.admin_it_validated_by) : null,
    adminItValidatedAt: row.admin_it_validated_at ? String(row.admin_it_validated_at) : null,
    adminItNote: String(row.admin_it_note ?? ''),
    finalizedBy: row.finalized_by ? String(row.finalized_by) : null,
    finalizedAt: row.finalized_at ? String(row.finalized_at) : null,
    finalizedVia:
      row.finalized_via === 'proprietor' || row.finalized_via === 'delegated' ? row.finalized_via : null,
    rejectedBy: row.rejected_by ? String(row.rejected_by) : null,
    rejectedAt: row.rejected_at ? String(row.rejected_at) : null,
    rejectionReason: row.rejection_reason ? String(row.rejection_reason) : null,
  };
}

function hasBothOperationalGatekeepers(db: Database.Database, schoolId: string): boolean {
  const headCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'head_principal' AND (status IS NULL OR status = 'active')`,
      )
      .get(schoolId) as {c: number}
  ).c;
  const adminCount = (
    db
      .prepare(
        `SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'school_admin' AND (status IS NULL OR status = 'active')`,
      )
      .get(schoolId) as {c: number}
  ).c;
  return headCount >= 1 && adminCount >= 1;
}

function isOperationalStudentCustodian(role: UserRole): boolean {
  return role === 'head_principal' || role === 'school_admin';
}

function activateStaffAssignmentTx(
  db: Database.Database,
  reqRow: Record<string, unknown>,
  schoolId: string,
  actor: {id: string; fullName: string; role: UserRole},
  finalizedBy: string,
  finalizedVia: 'proprietor' | 'delegated',
): {createdUserId: string} {
  const now = new Date().toISOString();
  const actionType = String(reqRow.action_type);
  const requestedRole = String(reqRow.requested_role) as StaffAssignableRole;
  const assignedClassJson = String(reqRow.assigned_class_ids_json ?? '[]');
  let resultingUserId = reqRow.target_user_id ? String(reqRow.target_user_id) : '';

  if (actionType === 'role_change') {
    if (!resultingUserId) {
      throw new Error('Target user ID missing for role change request');
    }
    const target = db
      .prepare('SELECT id FROM users WHERE id = ? AND school_id = ?')
      .get(resultingUserId, schoolId);
    if (!target) {
      throw new Error('Target user no longer exists in this school');
    }
    db.prepare(
      `UPDATE users SET role = ?, assigned_class_ids_json = ? WHERE id = ? AND school_id = ?`,
    ).run(requestedRole, assignedClassJson, resultingUserId, schoolId);
  } else {
    const emailLower = String(reqRow.email).trim().toLowerCase();
    const dup = db
      .prepare('SELECT id FROM users WHERE school_id = ? AND LOWER(email) = LOWER(?)')
      .get(schoolId, emailLower);
    if (dup) {
      throw new Error(`Email ${emailLower} is already active in this school`);
    }
    resultingUserId = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const passHash = String(reqRow.password_hash || hashPassword(crypto.randomUUID()));
    db.prepare(
      `INSERT INTO users (id, school_id, email, phone, full_name, role, status, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, '[]', ?)`,
    ).run(
      resultingUserId,
      schoolId,
      emailLower,
      String(reqRow.phone).trim(),
      String(reqRow.full_name).trim(),
      requestedRole,
      passHash,
      assignedClassJson,
      now,
    );
  }

  db.prepare(
    `UPDATE staff_assignment_requests
     SET status = 'approved', finalized_by = ?, finalized_at = ?, finalized_via = ?, target_user_id = ?
     WHERE id = ? AND school_id = ?`,
  ).run(finalizedBy, now, finalizedVia, resultingUserId, String(reqRow.id), schoolId);

  appendAuditLog(db, {
    schoolId,
    actorId: actor.id,
    actorName: actor.fullName,
    actorRole: actor.role,
    action: finalizedVia === 'delegated' ? 'staff_assignment.approved_delegated' : 'staff_assignment.approved',
    entityType: 'staff_assignment_request',
    entityId: String(reqRow.id),
    details: {
      actionType,
      resultingUserId,
      requestedRole,
      finalizedVia,
      finalizedBy,
    },
  });

  return {createdUserId: resultingUserId};
}

function withIdempotency(
  db: Database.Database,
  req: AuthenticatedRequest,
  res: express.Response,
  endpoint: string,
  handler: () => {status: number; body: unknown},
): void {
  const schoolId = req.auth?.schoolId ?? 'public';
  const rawKey = req.header('Idempotency-Key');
  const key = rawKey ? rawKey.trim().slice(0, 128) : '';

  if (key) {
    const existing = db
      .prepare('SELECT response_status, response_body FROM idempotency_keys WHERE school_id = ? AND key = ? AND endpoint = ?')
      .get(schoolId, key, endpoint) as {response_status: number; response_body: string} | undefined;
    if (existing) {
      res.setHeader('X-Idempotent-Replay', 'true');
      res.status(existing.response_status).json(JSON.parse(existing.response_body));
      return;
    }
  }

  const result = handler();
  if (key && result.status < 500) {
    try {
      db.prepare(
        `INSERT INTO idempotency_keys (id, school_id, key, endpoint, response_status, response_body, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(`idem_${crypto.randomUUID().slice(0, 12)}`, schoolId, key, endpoint, result.status, JSON.stringify(result.body), new Date().toISOString());
    } catch {
      // Ignore race on duplicate idempotency key
    }
  }
  res.status(result.status).json(result.body);
}

export function createApiRouter(db: Database.Database): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    res.json({ok: true, service: 'codex-lms', timestamp: new Date().toISOString()});
  });

  // --- Real-Time SSE Stream for Live Student Restrictions & School Updates ---
  router.get('/realtime/stream', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clients = sseClientsBySchool.get(schoolId);
    if (!clients) {
      clients = new Set();
      sseClientsBySchool.set(schoolId, clients);
    }
    clients.add(res);

    const initialRestrictions =
      req.auth!.role === 'student' || req.auth!.role === 'parent'
        ? getActiveStudentRestrictions(db, schoolId, req.auth!.linkedStudentIds)
        : getActiveStudentRestrictions(db, schoolId);

    res.write(`event: snapshot\ndata: ${JSON.stringify({restrictions: initialRestrictions})}\n\n`);

    const heartbeat = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeat);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      clients?.delete(res);
    });
  });

  // --- Auth & Multi-School Onboarding ---
  router.get('/auth/sandbox-profiles', (_req, res) => {
    if (process.env.DEMO_SANDBOX_ENABLED === 'false') {
      res.status(404).json({error: 'Sandbox disabled'});
      return;
    }
    const schools = db
      .prepare(
        `SELECT id, code, name, motto, levels_json, curriculum_track, region, logo_url, palette_json
         FROM schools
         WHERE id IN ('sch_accra_ridge', 'sch_kumasi_royal')
         ORDER BY created_at ASC`,
      )
      .all() as Array<Record<string, unknown>>;
    const users = db
      .prepare(
        `SELECT id, school_id, full_name, email, role, linked_student_ids_json
         FROM users
         WHERE school_id IN ('sch_accra_ridge', 'sch_kumasi_royal')
         ORDER BY school_id,
           CASE role
             WHEN 'proprietor' THEN 1
             WHEN 'school_owner' THEN 1
             WHEN 'head_principal' THEN 2
             WHEN 'school_admin' THEN 3
             WHEN 'bursar' THEN 4
             WHEN 'teacher' THEN 5
             WHEN 'parent' THEN 6
             WHEN 'student' THEN 7
             ELSE 8
           END,
           full_name ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const restrictedRows = db
      .prepare(`SELECT school_id, student_id FROM student_restrictions WHERE is_active = 1`)
      .all() as Array<{school_id: string; student_id: string}>;
    const restrictedSet = new Set(restrictedRows.map((r) => `${r.school_id}:${r.student_id}`));

    const onboardingSchools = db
      .prepare(
        `SELECT id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json
         FROM schools
         WHERE id IN ('sch_ges_adenta', 'sch_intl_eastlegon', 'sch_tvet_takoradi')
         ORDER BY CASE id
           WHEN 'sch_ges_adenta' THEN 1
           WHEN 'sch_intl_eastlegon' THEN 2
           WHEN 'sch_tvet_takoradi' THEN 3
           ELSE 4
         END`,
      )
      .all() as Array<Record<string, unknown>>;

    const onboardingUsers = db
      .prepare(
        `SELECT id, school_id, full_name, email, phone, role
         FROM users
         WHERE school_id IN ('sch_ges_adenta', 'sch_intl_eastlegon', 'sch_tvet_takoradi')
         ORDER BY school_id,
           CASE role
             WHEN 'proprietor' THEN 1
             WHEN 'teacher' THEN 2
             ELSE 3
           END,
           full_name ASC`,
      )
      .all() as Array<Record<string, unknown>>;

    const onboardingClassCountsRaw = db
      .prepare(
        `SELECT school_id, COUNT(*) as c
         FROM classes
         WHERE school_id IN ('sch_ges_adenta', 'sch_intl_eastlegon', 'sch_tvet_takoradi')
         GROUP BY school_id`,
      )
      .all() as Array<{school_id: string; c: number}>;
    const onboardingClassCountMap = new Map(onboardingClassCountsRaw.map((r) => [r.school_id, Number(r.c)]));

    const curriculumMetaBySchool: Record<string, {type: 'GES' | 'International' | 'TVET/Vocational'; label: string}> = {
      sch_ges_adenta: {type: 'GES', label: 'GES (NaCCA / BECE / WASSCE)'},
      sch_intl_eastlegon: {type: 'International', label: 'International (Cambridge / IB / AP)'},
      sch_tvet_takoradi: {type: 'TVET/Vocational', label: 'TVET / Technical & Vocational'},
    };

    res.json({
      schools: schools.map((s) => ({
        id: s.id,
        code: s.code,
        name: s.name,
        motto: s.motto,
        levels: JSON.parse(String(s.levels_json)),
        curriculumTrack: String(s.curriculum_track ?? 'Ghana National (NaCCA / BECE / WASSCE)'),
        region: s.region,
        logoUrl: s.logo_url,
        palette: JSON.parse(String(s.palette_json)),
      })),
      users: users.map((u) => {
        const linked = JSON.parse(String(u.linked_student_ids_json ?? '[]')) as string[];
        const hasActiveRestriction =
          String(u.role) === 'student' &&
          linked.some((stuId) => restrictedSet.has(`${String(u.school_id)}:${stuId}`));
        return {
          id: u.id,
          schoolId: u.school_id,
          fullName: u.full_name,
          email: u.email,
          role: u.role,
          hasActiveRestriction,
        };
      }),
      onboardingSuites: onboardingSchools.map((s) => {
        const sid = String(s.id);
        const meta = curriculumMetaBySchool[sid] ?? {type: 'GES', label: String(s.curriculum_track ?? 'GES')};
        const suiteUsers = onboardingUsers
          .filter((u) => String(u.school_id) === sid)
          .map((u) => ({
            id: String(u.id),
            schoolId: sid,
            schoolCode: String(s.code),
            fullName: String(u.full_name),
            email: String(u.email),
            phone: String(u.phone),
            role: String(u.role),
            testPassword: DEFAULT_ONBOARDING_TEST_PASSWORD,
          }));
        return {
          curriculumType: meta.type,
          curriculumLabel: meta.label,
          school: {
            id: sid,
            code: String(s.code),
            name: String(s.name),
            motto: String(s.motto),
            levels: JSON.parse(String(s.levels_json)) as SchoolLevel[],
            curriculumTrack: String(s.curriculum_track),
            region: String(s.region),
            district: String(s.district),
            classCount: onboardingClassCountMap.get(sid) ?? 0,
          },
          users: suiteUsers,
        };
      }),
    });
  });

  router.post('/auth/sandbox-switch', (req, res) => {
    if (process.env.DEMO_SANDBOX_ENABLED === 'false') {
      res.status(403).json({error: 'Sandbox switching disabled in production'});
      return;
    }
    const schema = z.object({userId: z.string().min(1)});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid userId'});
      return;
    }
    const row = db.prepare('SELECT * FROM users WHERE id = ?').get(parsed.data.userId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({error: 'Demo profile not found'});
      return;
    }
    const user = mapUserRow(row);
    if (user.status === 'suspended') {
      res.status(403).json({error: 'Account suspended by school proprietor'});
      return;
    }
    const schoolRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(user.schoolId) as Record<string, unknown>;
    const token = signAuthToken(user);
    res.json({token, user, school: mapSchoolRow(schoolRow)});
  });

  router.post('/auth/login', (req, res) => {
    const schema = z.object({
      identifier: z.string().min(3),
      password: z.string().min(4),
      schoolCode: z.string().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Email/phone and password are required'});
      return;
    }
    const {identifier, password, schoolCode} = parsed.data;
    const rows = (
      schoolCode
        ? db
            .prepare(
              `SELECT u.* FROM users u JOIN schools s ON u.school_id = s.id
               WHERE UPPER(s.code) = UPPER(?) AND (LOWER(u.email) = LOWER(?) OR u.phone = ?)`,
            )
            .all(schoolCode.trim(), identifier.trim(), identifier.trim())
        : db.prepare(`SELECT * FROM users WHERE LOWER(email) = LOWER(?) OR phone = ?`).all(identifier.trim(), identifier.trim())
    ) as Array<Record<string, unknown>>;

    const matchedRow = rows.find((r) => verifyPassword(password, String(r.password_hash)));
    if (!matchedRow) {
      res.status(401).json({error: 'Invalid credentials'});
      return;
    }
    const user = mapUserRow(matchedRow);
    if (user.status === 'suspended') {
      res.status(403).json({error: 'This account has been suspended by the School Proprietor'});
      return;
    }
    const schoolRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(user.schoolId) as Record<string, unknown>;
    const token = signAuthToken(user);
    res.json({token, user, school: mapSchoolRow(schoolRow)});
  });

  router.post('/auth/register-school', (req, res) => {
    const schema = z.object({
      schoolName: z.string().min(3).max(120),
      schoolCode: z.string().min(2).max(6),
      motto: z.string().min(2).max(140),
      levels: z.array(z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET'])).min(1),
      curriculumTrack: z.string().min(2).max(100).optional(),
      gradingPreset: z
        .enum(['nacca', 'bece', 'wassce', 'cambridge_igcse', 'british_eyfs', 'ib_myp', 'american_gpa', 'tvet_cbt'])
        .optional(),
      region: z.string().min(2),
      district: z.string().min(2),
      logoUrl: z.string().max(1500000).optional(),
      primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      brandPresetId: z.enum(['quantum_indigo', 'solar_coral', 'emerald_growth', 'custom']).optional(),
      ownerName: z.string().min(2),
      ownerEmail: z.string().email(),
      ownerPhone: z.string().min(8),
      password: z.string().min(6),
      momoMerchantCode: z.string().min(2).max(40).optional(),
      bankName: z.string().max(100).optional(),
      bankAccountName: z.string().max(120).optional(),
      bankAccountNumber: z
        .string()
        .max(34)
        .regex(/^[A-Za-z0-9\-\s]*$/, 'Account number may contain letters, numbers, spaces, or hyphens only')
        .optional(),
      bankBranch: z.string().max(100).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid school onboarding fields', issues: parsed.error.issues});
      return;
    }
    const data = parsed.data;
    const rawLogo = data.logoUrl?.trim() ?? '';
    if (rawLogo && !rawLogo.startsWith('data:image/') && !rawLogo.startsWith('/')) {
      res.status(400).json({error: 'School logo must be a valid image upload'});
      return;
    }

    const code = data.schoolCode.toUpperCase().replace(/[^A-Z0-9]/g, '');
    const dupCode = db.prepare('SELECT id FROM schools WHERE code = ?').get(code);
    if (dupCode) {
      res.status(409).json({error: `School code ${code} is already registered`});
      return;
    }

    const schoolId = `sch_${crypto.randomUUID().slice(0, 10)}`;
    const ownerId = `usr_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const palette = {
      ...ensureAccessiblePalette(data.primaryColor ?? '#065F46', data.secondaryColor ?? '#84CC16'),
      ...(data.brandPresetId ? {presetId: data.brandPresetId} : {}),
    };
    const presetKey =
      data.gradingPreset ??
      (data.curriculumTrack?.startsWith('TVET') || (data.levels.includes('TVET') && data.levels.length === 1)
        ? 'tvet_cbt'
        : data.levels.includes('SHS')
          ? 'wassce'
          : data.levels.includes('JHS')
            ? 'bece'
            : data.levels.includes('TVET')
              ? 'tvet_cbt'
              : 'nacca');
    const gradingConfig = GRADING_PRESETS[presetKey];
    const curriculumTrack = data.curriculumTrack?.trim() || 'Ghana National (NaCCA / BECE / WASSCE)';

    const bankName = data.bankName?.trim() ?? '';
    const bankAccountNumber = data.bankAccountNumber?.trim() ?? '';
    const bankAccountName =
      data.bankAccountName?.trim() || (bankAccountNumber || bankName ? data.schoolName.trim() : '');
    const bankBranch = data.bankBranch?.trim() ?? '';
    const momoMerchantCode =
      data.momoMerchantCode?.trim() || `MTN-${Math.floor(100000 + Math.random() * 899999)}`;

    const runCreate = db.transaction(() => {
      db.prepare(
        `INSERT INTO schools (id, code, name, motto, levels_json, curriculum_track, region, district, logo_url, palette_json, grading_preset, grading_config_json, active_term, academic_year, momo_merchant_code, bank_name, bank_account_name, bank_account_number, bank_branch, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Term 1', '2026/2027', ?, ?, ?, ?, ?, ?)`,
      ).run(
        schoolId,
        code,
        data.schoolName.trim(),
        data.motto.trim(),
        JSON.stringify(data.levels),
        curriculumTrack,
        data.region.trim(),
        data.district.trim(),
        rawLogo,
        JSON.stringify(palette),
        presetKey,
        JSON.stringify(gradingConfig),
        momoMerchantCode,
        bankName,
        bankAccountName,
        bankAccountNumber,
        bankBranch,
        now,
      );

      db.prepare(
        `INSERT INTO users (id, school_id, email, phone, full_name, role, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, 'proprietor', ?, '[]', '[]', ?)`,
      ).run(ownerId, schoolId, data.ownerEmail.trim(), data.ownerPhone.trim(), data.ownerName.trim(), hashPassword(data.password), now);

      const defaultClassCurr = defaultCurriculumFromTrack(curriculumTrack);
      for (const lvl of data.levels) {
        const clsName =
          lvl === 'Nursery'
            ? 'Nursery 1'
            : lvl === 'KG'
              ? 'KG 1'
              : lvl === 'Primary'
                ? 'Basic 1A'
                : lvl === 'JHS'
                  ? 'JHS 1A'
                  : lvl === 'TVET'
                    ? 'TVET Workshop Year 1'
                    : 'SHS 1 General';
        const lvlCurr: ClassCurriculum = lvl === 'TVET' ? 'TVET/Vocational' : defaultClassCurr;
        db.prepare(`INSERT INTO classes (id, school_id, name, level, curriculum, stream, teacher_id, academic_year) VALUES (?, ?, ?, ?, ?, 'A', ?, '2026/2027')`).run(
          `cls_${crypto.randomUUID().slice(0, 8)}`,
          schoolId,
          clsName,
          lvl,
          lvlCurr,
          ownerId,
        );
        db.prepare(
          `INSERT INTO fee_structures (id, school_id, level, term, academic_year, tuition_ghs, pta_ghs, feeding_ghs, ict_lab_ghs, total_ghs)
           VALUES (?, ?, ?, 'Term 1', '2026/2027', 1200, 100, 300, 100, 1700)`,
        ).run(`fs_${crypto.randomUUID().slice(0, 8)}`, schoolId, lvl);
      }

      const starterCurr: ClassCurriculum =
        defaultClassCurr === 'TVET/Vocational' || data.levels[0] === 'TVET'
          ? 'TVET/Vocational'
          : defaultClassCurr;
      const starterLevel =
        starterCurr === 'TVET/Vocational' && data.levels.includes('TVET')
          ? 'TVET'
          : (data.levels[0] ?? 'Primary');
      db.prepare(
        `INSERT INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
         VALUES (?, ?, '978-9988000011', ?, 'School Academic Board', 'Textbook', ?, ?, ?, 15, 15, 'LIB-01', ?)`,
      ).run(
        `lib_${crypto.randomUUID().slice(0, 8)}`,
        schoolId,
        starterCurr === 'TVET/Vocational'
          ? 'CTVET Practical Workshop & Technical Drawing Manual'
          : starterCurr === 'International'
            ? 'Cambridge / International Mathematics Core'
            : 'Ghana NaCCA Mathematics Learner Book',
        starterCurr,
        starterLevel,
        starterCurr === 'TVET/Vocational' ? 'Technical & Vocational Skills' : 'Core Mathematics',
        now,
      );

      db.prepare(
        `INSERT INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
         VALUES (?, ?, '978-9988000022', 'English Language & Literacy Companion', 'Curriculum Press', 'Reference', ?, ?, 'English Language', 12, 12, 'LIB-02', ?)`,
      ).run(`lib_${crypto.randomUUID().slice(0, 8)}`, schoolId, starterCurr, starterLevel, now);

      appendAuditLog(db, {
        schoolId,
        actorId: ownerId,
        actorName: data.ownerName.trim(),
        actorRole: 'proprietor',
        action: 'school.registered',
        entityType: 'school',
        entityId: schoolId,
        details: {code, levels: data.levels},
      });
    });

    runCreate();
    const schoolRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>;
    const userRow = db.prepare('SELECT * FROM users WHERE id = ?').get(ownerId) as Record<string, unknown>;
    const user = mapUserRow(userRow);
    const token = signAuthToken(user);
    res.status(201).json({token, user, school: mapSchoolRow(schoolRow)});
  });

  router.get('/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(req.auth!.schoolId) as Record<string, unknown> | undefined;
    if (!schoolRow) {
      res.status(404).json({error: 'School not found'});
      return;
    }
    res.json({user: req.auth, school: mapSchoolRow(schoolRow)});
  });

  router.post('/auth/change-password', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      currentPassword: z.string().min(4),
      newPassword: z.string().min(6).max(128),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Current password and a new password (min 6 characters) are required'});
      return;
    }
    const row = db
      .prepare('SELECT id, school_id, email, full_name, role, password_hash FROM users WHERE id = ? AND school_id = ?')
      .get(req.auth!.id, req.auth!.schoolId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({error: 'Account not found'});
      return;
    }
    if (!verifyPassword(parsed.data.currentPassword, String(row.password_hash))) {
      res.status(401).json({error: 'Current password is incorrect'});
      return;
    }
    const nextHash = hashPassword(parsed.data.newPassword);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ? AND school_id = ?').run(
      nextHash,
      req.auth!.id,
      req.auth!.schoolId,
    );
    appendAuditLog(db, {
      schoolId: req.auth!.schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'auth.password_updated',
      entityType: 'user',
      entityId: req.auth!.id,
      details: {email: req.auth!.email},
    });
    res.json({updated: true, email: req.auth!.email});
  });

  // --- School Setup & Auto-Branding ---
  router.get('/school', requireAuth, (req: AuthenticatedRequest, res) => {
    const row = db.prepare('SELECT * FROM schools WHERE id = ?').get(req.auth!.schoolId) as Record<string, unknown> | undefined;
    if (!row) {
      res.status(404).json({error: 'School not found'});
      return;
    }
    res.json(mapSchoolRow(row));
  });

  router.put('/school', requireAuth, requireRole('proprietor', 'head_principal', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(120).optional(),
      motto: z.string().min(2).max(160).optional(),
      levels: z.array(z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET'])).min(1).optional(),
      curriculumTrack: z.string().min(2).max(100).optional(),
      region: z.string().min(2).optional(),
      district: z.string().min(2).optional(),
      logoUrl: z.string().min(1).max(600000).optional(),
      primaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      secondaryColor: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      brandPresetId: z.enum(['quantum_indigo', 'solar_coral', 'emerald_growth', 'custom']).optional(),
      ctaBg: z.string().regex(/^#[0-9A-Fa-f]{6}$/).optional(),
      activeTerm: z.string().min(2).optional(),
      academicYear: z.string().min(4).optional(),
      momoMerchantCode: z.string().min(2).optional(),
      bankName: z.string().max(100).optional(),
      bankAccountName: z.string().max(120).optional(),
      bankAccountNumber: z
        .string()
        .max(34)
        .regex(/^[A-Za-z0-9\-\s]*$/, 'Account number may contain letters, numbers, spaces, or hyphens only')
        .optional(),
      bankBranch: z.string().max(100).optional(),
      gradingConfig: z
        .object({
          preset: z.enum([
            'nacca',
            'bece',
            'wassce',
            'cambridge_igcse',
            'british_eyfs',
            'ib_myp',
            'american_gpa',
            'tvet_cbt',
            'custom',
          ]),
          label: z.string().min(2),
          classWeight: z.number().min(0).max(100),
          examWeight: z.number().min(0).max(100),
          maxClassScore: z.number().min(1).max(200),
          maxExamScore: z.number().min(1).max(200),
          boundaries: z
            .array(
              z.object({
                min: z.number().min(0).max(100),
                max: z.number().min(0).max(100),
                grade: z.string().min(1),
                remark: z.string().min(1),
                pass: z.boolean(),
              }),
            )
            .min(2),
        })
        .optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid school settings', issues: parsed.error.issues});
      return;
    }

    const schoolId = req.auth!.schoolId;
    const currentRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>;
    const current = mapSchoolRow(currentRow);
    const data = parsed.data;

    if (
      req.auth!.role === 'head_principal' &&
      (data.name !== undefined ||
        data.momoMerchantCode !== undefined ||
        data.bankName !== undefined ||
        data.bankAccountName !== undefined ||
        data.bankAccountNumber !== undefined ||
        data.bankBranch !== undefined ||
        data.primaryColor !== undefined ||
        data.logoUrl !== undefined)
    ) {
      res.status(403).json({
        error:
          'Only the Proprietor can modify school ownership, branding, MoMo merchant ID, or receiving bank account. Head/Principal may update academic terms and grading boundaries.',
      });
      return;
    }

    if (data.logoUrl && !data.logoUrl.startsWith('/') && !data.logoUrl.startsWith('data:image/')) {
      res.status(400).json({error: 'Logo must be a valid image upload or local asset path'});
      return;
    }

    const basePalette = data.primaryColor
      ? ensureAccessiblePalette(data.primaryColor, data.secondaryColor ?? current.palette.secondary)
      : current.palette;
    const nextPalette = {
      ...basePalette,
      ...(data.brandPresetId ? {presetId: data.brandPresetId} : {}),
      ...(data.ctaBg ? {ctaBg: data.ctaBg} : {}),
    };

    const nextGrading = data.gradingConfig ?? current.gradingConfig;

    db.prepare(
      `UPDATE schools SET name = ?, motto = ?, levels_json = ?, curriculum_track = ?, region = ?, district = ?, logo_url = ?, palette_json = ?, grading_preset = ?, grading_config_json = ?, active_term = ?, academic_year = ?, momo_merchant_code = ?, bank_name = ?, bank_account_name = ?, bank_account_number = ?, bank_branch = ?
       WHERE id = ?`,
    ).run(
      data.name ?? current.name,
      data.motto ?? current.motto,
      JSON.stringify(data.levels ?? current.levels),
      data.curriculumTrack ?? current.curriculumTrack,
      data.region ?? current.region,
      data.district ?? current.district,
      data.logoUrl ?? current.logoUrl,
      JSON.stringify(nextPalette),
      nextGrading.preset,
      JSON.stringify(nextGrading),
      data.activeTerm ?? current.activeTerm,
      data.academicYear ?? current.academicYear,
      data.momoMerchantCode ?? current.momoMerchantCode,
      data.bankName !== undefined ? data.bankName.trim() : current.bankName,
      data.bankAccountName !== undefined ? data.bankAccountName.trim() : current.bankAccountName,
      data.bankAccountNumber !== undefined ? data.bankAccountNumber.trim() : current.bankAccountNumber,
      data.bankBranch !== undefined ? data.bankBranch.trim() : current.bankBranch,
      schoolId,
    );

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'school.settings_updated',
      entityType: 'school',
      entityId: schoolId,
      details: {updatedFields: Object.keys(data), primaryColor: nextPalette.primary, gradingPreset: nextGrading.preset},
    });

    const updated = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>;
    res.json(mapSchoolRow(updated));
  });

  // --- Classes ---
  router.get('/classes', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT c.*, u.full_name as teacher_name,
          (SELECT COUNT(*) FROM students s WHERE s.class_id = c.id AND s.school_id = c.school_id AND s.status = 'active') as student_count
         FROM classes c
         LEFT JOIN users u ON c.teacher_id = u.id AND u.school_id = c.school_id
         WHERE c.school_id = ?
         ORDER BY c.level, c.name`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        name: r.name,
        level: r.level,
        curriculum: resolveCurriculum(null, r.curriculum),
        programme: r.programme ? String(r.programme) : '',
        stream: r.stream,
        teacherId: r.teacher_id,
        teacherName: r.teacher_name ?? 'Unassigned',
        academicYear: r.academic_year,
        studentCount: Number(r.student_count ?? 0),
      })),
    );
  });

  router.post('/classes', requireAuth, requireRole('proprietor', 'head_principal', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      name: z.string().min(2).max(60),
      level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']).optional(),
      programme: z.string().max(100).optional(),
      stream: z.string().min(1).max(30).default('A'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid class input'});
      return;
    }
    const schoolId = req.auth!.schoolId;
    const schoolRow = db.prepare('SELECT curriculum_track FROM schools WHERE id = ?').get(schoolId) as
      | {curriculum_track: string}
      | undefined;
    const curriculum =
      parsed.data.curriculum ??
      (parsed.data.level === 'TVET'
        ? 'TVET/Vocational'
        : defaultCurriculumFromTrack(schoolRow?.curriculum_track ?? ''));
    const programme = parsed.data.programme?.trim() ?? '';
    const id = `cls_${crypto.randomUUID().slice(0, 8)}`;
    db.prepare(`INSERT INTO classes (id, school_id, name, level, curriculum, programme, stream, teacher_id, academic_year) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, '2026/2027')`).run(
      id,
      schoolId,
      parsed.data.name.trim(),
      parsed.data.level,
      curriculum,
      programme,
      parsed.data.stream.trim(),
    );
    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'class.created',
      entityType: 'class',
      entityId: id,
      details: {name: parsed.data.name.trim(), level: parsed.data.level, curriculum, programme},
    });
    res.status(201).json({id, schoolId, ...parsed.data, curriculum, programme});
  });

  router.patch('/classes/:id', requireAuth, requireRole('proprietor', 'head_principal', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const classId = String(req.params.id);
    const schema = z.object({
      name: z.string().min(2).max(60).optional(),
      level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']).optional(),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']).optional(),
      programme: z.string().max(100).optional(),
      stream: z.string().min(1).max(30).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid class or department update'});
      return;
    }
    const existing = db.prepare('SELECT * FROM classes WHERE id = ? AND school_id = ?').get(classId, schoolId) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({error: 'Class or department not found in this school'});
      return;
    }
    const nextName = parsed.data.name?.trim() ?? String(existing.name);
    const nextLevel = parsed.data.level ?? (String(existing.level) as SchoolLevel);
    const nextCurriculum =
      parsed.data.curriculum ?? resolveCurriculum(null, existing.curriculum);
    const nextProgramme =
      parsed.data.programme !== undefined ? parsed.data.programme.trim() : String(existing.programme ?? '');
    const nextStream = parsed.data.stream?.trim() ?? String(existing.stream);

    db.prepare(
      `UPDATE classes SET name = ?, level = ?, curriculum = ?, programme = ?, stream = ? WHERE id = ? AND school_id = ?`,
    ).run(nextName, nextLevel, nextCurriculum, nextProgramme, nextStream, classId, schoolId);

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'class.updated',
      entityType: 'class',
      entityId: classId,
      details: {name: nextName, level: nextLevel, curriculum: nextCurriculum, programme: nextProgramme, stream: nextStream},
    });

    res.json({
      id: classId,
      schoolId,
      name: nextName,
      level: nextLevel,
      curriculum: nextCurriculum,
      programme: nextProgramme,
      stream: nextStream,
    });
  });

  // --- Dashboard KPIs ---
  router.get('/dashboard', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const today = new Date().toISOString().slice(0, 10);

    const totalStudents = (
      db.prepare(`SELECT COUNT(*) as c FROM students WHERE school_id = ? AND status = 'active'`).get(schoolId) as {c: number}
    ).c;

    const feeTotals = db
      .prepare(
        `SELECT COALESCE(SUM(amount_due_ghs), 0) as due, COALESCE(SUM(amount_paid_ghs), 0) as paid, COALESCE(SUM(balance_ghs), 0) as balance
         FROM fee_invoices WHERE school_id = ?`,
      )
      .get(schoolId) as {due: number; paid: number; balance: number};

    const momoByProvider = db
      .prepare(
        `SELECT provider, COUNT(*) as tx_count, COALESCE(SUM(amount_ghs), 0) as total_ghs
         FROM momo_transactions WHERE school_id = ? GROUP BY provider`,
      )
      .all(schoolId) as Array<{provider: string; tx_count: number; total_ghs: number}>;

    const suspenseCount = (
      db.prepare(`SELECT COUNT(*) as c FROM momo_transactions WHERE school_id = ? AND match_status = 'unmatched_suspense'`).get(schoolId) as {
        c: number;
      }
    ).c;

    const attRows = db
      .prepare(`SELECT status, COUNT(*) as c FROM attendance WHERE school_id = ? AND date = ? GROUP BY status`)
      .all(schoolId, today) as Array<{status: string; c: number}>;

    const attTotal = attRows.reduce((acc, r) => acc + r.c, 0);
    const attPresent = attRows.filter((r) => r.status === 'present' || r.status === 'late').reduce((acc, r) => acc + r.c, 0);
    const attendanceRate = attTotal > 0 ? Math.round((attPresent / attTotal) * 100) : 100;

    const avgScoreRow = db.prepare(`SELECT AVG(total_score) as avg_score, COUNT(*) as grade_count FROM grades WHERE school_id = ?`).get(schoolId) as {
      avg_score: number | null;
      grade_count: number;
    };

    const recentJobs = db
      .prepare(`SELECT id, school_id, job_type, status, attempts, result_summary, created_at, completed_at FROM background_jobs WHERE school_id = ? ORDER BY created_at DESC LIMIT 6`)
      .all(schoolId) as Array<Record<string, unknown>>;

    res.json({
      totalStudents,
      feeDueGhs: Math.round(feeTotals.due * 100) / 100,
      feePaidGhs: Math.round(feeTotals.paid * 100) / 100,
      feeBalanceGhs: Math.round(feeTotals.balance * 100) / 100,
      collectionRate: feeTotals.due > 0 ? Math.round((feeTotals.paid / feeTotals.due) * 100) : 0,
      momoByProvider,
      suspenseCount,
      todayAttendanceRate: attendanceRate,
      todayMarkedCount: attTotal,
      averageGradeScore: avgScoreRow.avg_score ? Math.round(avgScoreRow.avg_score * 10) / 10 : 0,
      gradedEntriesCount: avgScoreRow.grade_count,
      recentJobs: recentJobs.map((j) => ({
        id: j.id,
        schoolId: j.school_id,
        jobType: j.job_type,
        status: j.status,
        attempts: j.attempts,
        resultSummary: j.result_summary,
        createdAt: j.created_at,
        completedAt: j.completed_at,
      })),
    });
  });

  // --- Students & Guardians + DPA ---
  router.get('/students', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    let rows = db
      .prepare(
        `SELECT s.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum
         FROM students s
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.school_id = ?
         ${classId ? 'AND s.class_id = ?' : ''}
         ORDER BY c.level, s.last_name, s.first_name`,
      )
      .all(...(classId ? [schoolId, classId] : [schoolId])) as Array<Record<string, unknown>>;

    if (req.auth!.role === 'parent' || req.auth!.role === 'student') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      rows = rows.filter((r) => allowed.has(String(r.id)));
    }

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        classId: r.class_id,
        className: r.class_name ?? 'Unassigned',
        level: r.class_level ?? 'Primary',
        curriculum: resolveCurriculum(r.curriculum_override, r.class_curriculum),
        curriculumOverride:
          r.curriculum_override === 'GES' ||
          r.curriculum_override === 'International' ||
          r.curriculum_override === 'TVET/Vocational'
            ? r.curriculum_override
            : null,
        studentCode: r.student_code,
        momoRef: r.momo_ref,
        firstName: r.first_name,
        lastName: r.last_name,
        gender: r.gender,
        dob: r.dob,
        house: r.house,
        guardianName: r.guardian_name,
        guardianPhone: r.guardian_phone,
        guardianEmail: r.guardian_email,
        guardianRelationship: r.guardian_relationship,
        dpaConsentSms: Boolean(r.dpa_consent_sms),
        dpaConsentPhoto: Boolean(r.dpa_consent_photo),
        dpaConsentUpdatedAt: r.dpa_consent_updated_at,
        status: r.status,
        version: Number(r.version),
        updatedAt: r.updated_at,
      })),
    );
  });

  router.post(
    '/students',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_admin', 'bursar', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      studentCode: z.string().min(2).max(20),
      firstName: z.string().min(1).max(60),
      lastName: z.string().min(1).max(60),
      gender: z.enum(['M', 'F']),
      dob: z.string().default('2014-01-01'),
      house: z.string().default('Unity House'),
      guardianName: z.string().min(2),
      guardianPhone: z.string().min(8),
      guardianEmail: z.string().default(''),
      guardianRelationship: z.string().default('Parent'),
      curriculumOverride: z.enum(['GES', 'International', 'TVET/Vocational']).nullable().optional(),
      dpaConsentSms: z.boolean().default(true),
      dpaConsentPhoto: z.boolean().default(false),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid student fields', issues: parsed.error.issues});
      return;
    }

    withIdempotency(db, req, res, 'POST:/api/students', () => {
      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const cls = db.prepare('SELECT id, level FROM classes WHERE id = ? AND school_id = ?').get(d.classId, schoolId) as
        | {id: string; level: SchoolLevel}
        | undefined;
      if (!cls) {
        return {status: 404, body: {error: 'Class not found in this school'}};
      }

      const school = db.prepare('SELECT code, active_term, academic_year FROM schools WHERE id = ?').get(schoolId) as {
        code: string;
        active_term: string;
        academic_year: string;
      };
      const cleanCode = d.studentCode.trim().toUpperCase();
      const dup = db.prepare('SELECT id FROM students WHERE school_id = ? AND student_code = ?').get(schoolId, cleanCode);
      if (dup) {
        return {status: 409, body: {error: `Student code ${cleanCode} already exists`}};
      }

      const id = `stu_${crypto.randomUUID().slice(0, 10)}`;
      const momoRef = generateMomoRef(school.code, cleanCode, school.active_term);
      const now = new Date().toISOString();

      const feeStruct = db
        .prepare('SELECT total_ghs FROM fee_structures WHERE school_id = ? AND level = ? AND term = ?')
        .get(schoolId, cls.level, school.active_term) as {total_ghs: number} | undefined;
      const amountDue = feeStruct?.total_ghs ?? 1500;

      db.transaction(() => {
        db.prepare(
          `INSERT INTO students (id, school_id, class_id, curriculum_override, student_code, momo_ref, first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship, dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', 1, ?)`,
        ).run(
          id,
          schoolId,
          d.classId,
          d.curriculumOverride ?? null,
          cleanCode,
          momoRef,
          d.firstName.trim(),
          d.lastName.trim(),
          d.gender,
          d.dob,
          d.house.trim(),
          d.guardianName.trim(),
          d.guardianPhone.trim(),
          d.guardianEmail.trim(),
          d.guardianRelationship.trim(),
          d.dpaConsentSms ? 1 : 0,
          d.dpaConsentPhoto ? 1 : 0,
          now,
          now,
        );

        db.prepare(
          `INSERT INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'unpaid', ?)`,
        ).run(`inv_${id}`, schoolId, id, school.active_term, school.academic_year, momoRef, amountDue, amountDue, now);

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'student.enrolled',
          entityType: 'student',
          entityId: id,
          details: {studentCode: cleanCode, momoRef, classId: d.classId},
        });
      })();

      return {status: 201, body: {id, momoRef, studentCode: cleanCode}};
    });
  });

  router.patch(
    '/students/:id',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_admin', 'bursar', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1).optional(),
        firstName: z.string().min(1).max(60).optional(),
        lastName: z.string().min(1).max(60).optional(),
        house: z.string().min(1).max(60).optional(),
        guardianName: z.string().min(2).max(120).optional(),
        guardianPhone: z.string().min(8).max(20).optional(),
        guardianEmail: z.string().max(120).optional(),
        guardianRelationship: z.string().min(2).max(60).optional(),
        status: z.enum(['active', 'graduated', 'transferred']).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid student record update payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const studentId = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM students WHERE id = ? AND school_id = ?')
        .get(studentId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Student record not found in this school'});
        return;
      }

      const d = parsed.data;
      if (d.classId) {
        const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(d.classId, schoolId);
        if (!cls) {
          res.status(404).json({error: 'Target class not found in this school'});
          return;
        }
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE students
         SET class_id = ?, first_name = ?, last_name = ?, house = ?,
             guardian_name = ?, guardian_phone = ?, guardian_email = ?, guardian_relationship = ?,
             status = ?, version = version + 1, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        d.classId ?? String(existing.class_id),
        d.firstName?.trim() ?? String(existing.first_name),
        d.lastName?.trim() ?? String(existing.last_name),
        d.house?.trim() ?? String(existing.house),
        d.guardianName?.trim() ?? String(existing.guardian_name),
        d.guardianPhone?.trim() ?? String(existing.guardian_phone),
        d.guardianEmail !== undefined ? d.guardianEmail.trim() : String(existing.guardian_email),
        d.guardianRelationship?.trim() ?? String(existing.guardian_relationship),
        d.status ?? String(existing.status),
        now,
        studentId,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'student.record_updated',
        entityType: 'student',
        entityId: studentId,
        details: {fields: Object.keys(d)},
      });

      const updated = db
        .prepare(
          `SELECT s.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum
           FROM students s
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE s.id = ? AND s.school_id = ?`,
        )
        .get(studentId, schoolId) as Record<string, unknown>;

      res.json({
        id: updated.id,
        schoolId: updated.school_id,
        classId: updated.class_id,
        className: updated.class_name ?? 'Unassigned',
        level: updated.class_level ?? 'Primary',
        curriculum: resolveCurriculum(updated.curriculum_override, updated.class_curriculum),
        curriculumOverride:
          updated.curriculum_override === 'GES' ||
          updated.curriculum_override === 'International' ||
          updated.curriculum_override === 'TVET/Vocational'
            ? updated.curriculum_override
            : null,
        studentCode: updated.student_code,
        momoRef: updated.momo_ref,
        firstName: updated.first_name,
        lastName: updated.last_name,
        gender: updated.gender,
        dob: updated.dob,
        house: updated.house,
        guardianName: updated.guardian_name,
        guardianPhone: updated.guardian_phone,
        guardianEmail: updated.guardian_email,
        guardianRelationship: updated.guardian_relationship,
        dpaConsentSms: Boolean(updated.dpa_consent_sms),
        dpaConsentPhoto: Boolean(updated.dpa_consent_photo),
        dpaConsentUpdatedAt: updated.dpa_consent_updated_at,
        status: updated.status,
        version: Number(updated.version),
        updatedAt: updated.updated_at,
      });
    },
  );

  router.post('/students/bulk-import', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'bursar', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const rowSchema = z.object({
      studentCode: z.string().min(2),
      firstName: z.string().min(1),
      lastName: z.string().min(1),
      gender: z.enum(['M', 'F']).default('F'),
      className: z.string().min(1),
      guardianName: z.string().min(2),
      guardianPhone: z.string().min(8),
      house: z.string().optional(),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']).optional(),
    });
    const schema = z.object({rows: z.array(rowSchema).min(1).max(500)});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid CSV/Excel import rows', issues: parsed.error.issues});
      return;
    }

    withIdempotency(db, req, res, 'POST:/api/students/bulk-import', () => {
      const schoolId = req.auth!.schoolId;
      const school = db.prepare('SELECT code, active_term, academic_year FROM schools WHERE id = ?').get(schoolId) as {
        code: string;
        active_term: string;
        academic_year: string;
      };
      const classes = db.prepare('SELECT id, name, level FROM classes WHERE school_id = ?').all(schoolId) as Array<{
        id: string;
        name: string;
        level: SchoolLevel;
      }>;
      const now = new Date().toISOString();
      let inserted = 0;
      const skipped: Array<{studentCode: string; reason: string}> = [];

      db.transaction(() => {
        for (const row of parsed.data.rows) {
          const cleanCode = row.studentCode.trim().toUpperCase();
          const exists = db.prepare('SELECT id FROM students WHERE school_id = ? AND student_code = ?').get(schoolId, cleanCode);
          if (exists) {
            skipped.push({studentCode: cleanCode, reason: 'Duplicate student code'});
            continue;
          }
          const matchedClass =
            classes.find((c) => c.name.toLowerCase() === row.className.trim().toLowerCase()) ?? classes[0];
          if (!matchedClass) {
            skipped.push({studentCode: cleanCode, reason: 'No matching class found'});
            continue;
          }
          const id = `stu_${crypto.randomUUID().slice(0, 10)}`;
          const momoRef = generateMomoRef(school.code, cleanCode, school.active_term);
          const feeStruct = db
            .prepare('SELECT total_ghs FROM fee_structures WHERE school_id = ? AND level = ? AND term = ?')
            .get(schoolId, matchedClass.level, school.active_term) as {total_ghs: number} | undefined;
          const amountDue = feeStruct?.total_ghs ?? 1500;

          db.prepare(
            `INSERT INTO students (id, school_id, class_id, curriculum_override, student_code, momo_ref, first_name, last_name, gender, dob, house, guardian_name, guardian_phone, guardian_email, guardian_relationship, dpa_consent_sms, dpa_consent_photo, dpa_consent_updated_at, status, version, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '2014-01-01', ?, ?, ?, '', 'Guardian', 1, 0, ?, 'active', 1, ?)`,
          ).run(
            id,
            schoolId,
            matchedClass.id,
            row.curriculum ?? null,
            cleanCode,
            momoRef,
            row.firstName.trim(),
            row.lastName.trim(),
            row.gender,
            row.house?.trim() || 'Unity House',
            row.guardianName.trim(),
            row.guardianPhone.trim(),
            now,
            now,
          );

          db.prepare(
            `INSERT INTO fee_invoices (id, school_id, student_id, term, academic_year, momo_ref, amount_due_ghs, amount_paid_ghs, balance_ghs, status, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'unpaid', ?)`,
          ).run(`inv_${id}`, schoolId, id, school.active_term, school.academic_year, momoRef, amountDue, amountDue, now);
          inserted++;
        }

        db.prepare(
          `INSERT INTO background_jobs (id, school_id, job_type, payload_json, status, attempts, result_summary, created_at, completed_at)
           VALUES (?, ?, 'csv_import', ?, 'completed', 1, ?, ?, ?)`,
        ).run(
          `job_${crypto.randomUUID().slice(0, 10)}`,
          schoolId,
          JSON.stringify({totalRows: parsed.data.rows.length}),
          `Imported ${inserted} pupils (${skipped.length} skipped)`,
          now,
          now,
        );

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'students.bulk_imported',
          entityType: 'student_batch',
          entityId: schoolId,
          details: {inserted, skippedCount: skipped.length},
        });
      })();

      return {status: 201, body: {inserted, skipped}};
    });
  });

  router.patch('/students/:id/consent', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'parent', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = String(req.params.id);
    if (req.auth!.role === 'parent' && !req.auth!.linkedStudentIds.includes(studentId)) {
      res.status(403).json({error: 'Not authorized for this pupil'});
      return;
    }
    const schema = z.object({dpaConsentSms: z.boolean(), dpaConsentPhoto: z.boolean()});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid consent fields'});
      return;
    }
    const now = new Date().toISOString();
    const result = db
      .prepare(
        `UPDATE students SET dpa_consent_sms = ?, dpa_consent_photo = ?, dpa_consent_updated_at = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      )
      .run(parsed.data.dpaConsentSms ? 1 : 0, parsed.data.dpaConsentPhoto ? 1 : 0, now, now, studentId, schoolId);
    if (result.changes === 0) {
      res.status(404).json({error: 'Student not found'});
      return;
    }
    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'dpa.consent_updated',
      entityType: 'student',
      entityId: studentId,
      details: parsed.data,
    });
    res.json({ok: true, updatedAt: now});
  });

  router.patch('/students/:id/curriculum', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = String(req.params.id);
    const schema = z.object({curriculumOverride: z.enum(['GES', 'International', 'TVET/Vocational']).nullable()});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid curriculum track'});
      return;
    }
    const now = new Date().toISOString();
    const result = db
      .prepare(`UPDATE students SET curriculum_override = ?, updated_at = ? WHERE id = ? AND school_id = ?`)
      .run(parsed.data.curriculumOverride, now, studentId, schoolId);
    if (result.changes === 0) {
      res.status(404).json({error: 'Student not found'});
      return;
    }
    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'student.curriculum_updated',
      entityType: 'student',
      entityId: studentId,
      details: {curriculumOverride: parsed.data.curriculumOverride},
    });
    const row = db
      .prepare(
        `SELECT s.curriculum_override, c.curriculum as class_curriculum
         FROM students s
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.id = ? AND s.school_id = ?`,
      )
      .get(studentId, schoolId) as {curriculum_override: string | null; class_curriculum: string | null} | undefined;
    const curriculum = resolveCurriculum(row?.curriculum_override, row?.class_curriculum);
    res.json({ok: true, curriculum, curriculumOverride: parsed.data.curriculumOverride, updatedAt: now});
  });

  router.get('/students/:id/export', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'parent', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = String(req.params.id);
    if (req.auth!.role === 'parent' && !req.auth!.linkedStudentIds.includes(studentId)) {
      res.status(403).json({error: 'Not authorized for this pupil'});
      return;
    }
    const student = db.prepare('SELECT * FROM students WHERE id = ? AND school_id = ?').get(studentId, schoolId);
    if (!student) {
      res.status(404).json({error: 'Student not found'});
      return;
    }
    const grades = db.prepare('SELECT * FROM grades WHERE student_id = ? AND school_id = ?').all(studentId, schoolId);
    const attendance = db.prepare('SELECT * FROM attendance WHERE student_id = ? AND school_id = ?').all(studentId, schoolId);
    const invoices = db.prepare('SELECT * FROM fee_invoices WHERE student_id = ? AND school_id = ?').all(studentId, schoolId);

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'dpa.data_exported',
      entityType: 'student',
      entityId: studentId,
      details: {act: 'Ghana Data Protection Act 2012 (Act 843) DSAR'},
    });

    res.json({
      exportedAt: new Date().toISOString(),
      complianceFramework: 'Ghana Data Protection Act, 2012 (Act 843)',
      student,
      grades,
      attendance,
      invoices,
    });
  });

  // --- Offline-First Attendance ---
  router.get('/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const date = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);

    const rows = db
      .prepare(
        `SELECT * FROM attendance WHERE school_id = ? AND date = ? ${classId ? 'AND class_id = ?' : ''}`,
      )
      .all(...(classId ? [schoolId, date, classId] : [schoolId, date])) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        studentId: r.student_id,
        classId: r.class_id,
        date: r.date,
        status: r.status,
        note: r.note,
        recordedBy: r.recorded_by,
        version: Number(r.version),
        clientUpdatedAt: r.client_updated_at,
        updatedAt: r.updated_at,
      })),
    );
  });

  router.post('/attendance/sync', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      records: z
        .array(
          z.object({
            studentId: z.string().min(1),
            classId: z.string().min(1),
            date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
            status: z.enum(['present', 'absent', 'late', 'excused']),
            note: z.string().max(240).optional(),
            expectedVersion: z.number().int().min(0).optional(),
            clientUpdatedAt: z.string().optional(),
            forceOverwrite: z.boolean().optional(),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid attendance payload', issues: parsed.error.issues});
      return;
    }

    withIdempotency(db, req, res, 'POST:/api/attendance/sync', () => {
      const result = syncAttendanceBatch(
        db,
        req.auth!.schoolId,
        {id: req.auth!.id, name: req.auth!.fullName, role: req.auth!.role},
        parsed.data.records,
      );
      return {status: result.conflicts.length > 0 ? 409 : 200, body: result};
    });
  });

  // --- Configurable Grading & Terminal Report Cards ---
  router.get('/grades', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'grades')) return;
    const schoolId = req.auth!.schoolId;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const subject = typeof req.query.subject === 'string' ? req.query.subject : '';
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    const term = typeof req.query.term === 'string' ? req.query.term : '';
    let rows = db
      .prepare(
        `SELECT g.*, s.first_name || ' ' || s.last_name as student_name, s.student_code
         FROM grades g
         JOIN students s ON g.student_id = s.id AND s.school_id = g.school_id
         WHERE g.school_id = ?
         ${classId ? 'AND g.class_id = ?' : ''}
         ${subject ? 'AND g.subject = ?' : ''}
         ${studentId ? 'AND g.student_id = ?' : ''}
         ${term ? 'AND g.term = ?' : ''}
         ORDER BY g.term, s.last_name, g.subject`,
      )
      .all(
        ...[
          schoolId,
          ...(classId ? [classId] : []),
          ...(subject ? [subject] : []),
          ...(studentId ? [studentId] : []),
          ...(term ? [term] : []),
        ],
      ) as Array<Record<string, unknown>>;

    if (req.auth!.role === 'parent' || req.auth!.role === 'student') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      rows = rows.filter((r) => allowed.has(String(r.student_id)));
    }

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        studentId: r.student_id,
        studentName: r.student_name,
        studentCode: r.student_code,
        classId: r.class_id,
        subject: r.subject,
        term: r.term,
        academicYear: r.academic_year,
        classScore: Number(r.class_score),
        examScore: Number(r.exam_score),
        totalScore: Number(r.total_score),
        gradeLetter: r.grade_letter,
        gradeRemark: r.grade_remark,
        teacherRemark: r.teacher_remark,
        recordedBy: r.recorded_by,
        version: Number(r.version),
        updatedAt: r.updated_at,
      })),
    );
  });

  router.post('/grades/batch', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      subject: z.string().min(2).max(80),
      term: z.string().min(2).default('Term 1'),
      academicYear: z.string().min(4).default('2026/2027'),
      entries: z
        .array(
          z.object({
            studentId: z.string().min(1),
            classScore: z.number().min(0).max(200),
            examScore: z.number().min(0).max(200),
            teacherRemark: z.string().max(200).optional(),
          }),
        )
        .min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid grade batch', issues: parsed.error.issues});
      return;
    }

    withIdempotency(db, req, res, 'POST:/api/grades/batch', () => {
      const schoolId = req.auth!.schoolId;
      const schoolRow = db.prepare('SELECT grading_config_json FROM schools WHERE id = ?').get(schoolId) as {
        grading_config_json: string;
      };
      const config = JSON.parse(schoolRow.grading_config_json) as GradingConfig;
      const now = new Date().toISOString();
      const d = parsed.data;
      let saved = 0;

      db.transaction(() => {
        for (const entry of d.entries) {
          const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(entry.studentId, schoolId);
          if (!stu) continue;

          const computed = computeGradeFromScores(entry.classScore, entry.examScore, config);
          const existing = db
            .prepare(
              `SELECT id, version FROM grades WHERE school_id = ? AND student_id = ? AND subject = ? AND term = ? AND academic_year = ?`,
            )
            .get(schoolId, entry.studentId, d.subject.trim(), d.term, d.academicYear) as {id: string; version: number} | undefined;

          if (existing) {
            db.prepare(
              `UPDATE grades SET class_score = ?, exam_score = ?, total_score = ?, grade_letter = ?, grade_remark = ?, teacher_remark = ?, recorded_by = ?, version = ?, updated_at = ?
               WHERE id = ? AND school_id = ?`,
            ).run(
              entry.classScore,
              entry.examScore,
              computed.totalScore,
              computed.gradeLetter,
              computed.gradeRemark,
              entry.teacherRemark ?? '',
              req.auth!.fullName,
              existing.version + 1,
              now,
              existing.id,
              schoolId,
            );
          } else {
            db.prepare(
              `INSERT INTO grades (id, school_id, student_id, class_id, subject, term, academic_year, class_score, exam_score, total_score, grade_letter, grade_remark, teacher_remark, recorded_by, version, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
            ).run(
              `grd_${crypto.randomUUID().slice(0, 10)}`,
              schoolId,
              entry.studentId,
              d.classId,
              d.subject.trim(),
              d.term,
              d.academicYear,
              entry.classScore,
              entry.examScore,
              computed.totalScore,
              computed.gradeLetter,
              computed.gradeRemark,
              entry.teacherRemark ?? '',
              req.auth!.fullName,
              now,
            );
          }
          saved++;
        }

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'grades.batch_saved',
          entityType: 'grade_sheet',
          entityId: `${d.classId}:${d.subject}`,
          details: {subject: d.subject, term: d.term, savedCount: saved},
        });
      })();

      return {status: 200, body: {saved}};
    });
  });

  router.get('/report-cards/:studentId', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = String(req.params.studentId);
    if (req.auth!.role === 'parent' && !req.auth!.linkedStudentIds.includes(studentId)) {
      res.status(403).json({error: 'Not authorized to view this report card'});
      return;
    }
    if (!checkStudentAccess(req, res, db, 'grades', studentId)) return;
    const school = mapSchoolRow(db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>);
    const student = db
      .prepare(
        `SELECT s.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum
         FROM students s LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.id = ? AND s.school_id = ?`,
      )
      .get(studentId, schoolId) as Record<string, unknown> | undefined;

    if (!student) {
      res.status(404).json({error: 'Student not found'});
      return;
    }

    const reqTerm = typeof req.query.term === 'string' ? req.query.term : school.activeTerm;
    const reqYear = typeof req.query.academicYear === 'string' ? req.query.academicYear : '';

    const grades =
      reqTerm === 'ALL'
        ? (db
            .prepare('SELECT * FROM grades WHERE school_id = ? AND student_id = ? ORDER BY academic_year DESC, term DESC, subject')
            .all(schoolId, studentId) as Array<Record<string, unknown>>)
        : reqYear
          ? (db
              .prepare('SELECT * FROM grades WHERE school_id = ? AND student_id = ? AND term = ? AND academic_year = ? ORDER BY subject')
              .all(schoolId, studentId, reqTerm, reqYear) as Array<Record<string, unknown>>)
          : (db
              .prepare('SELECT * FROM grades WHERE school_id = ? AND student_id = ? AND term = ? AND academic_year = ? ORDER BY subject')
              .all(schoolId, studentId, reqTerm, school.academicYear) as Array<Record<string, unknown>>);

    const attRows = db
      .prepare('SELECT status, COUNT(*) as c FROM attendance WHERE school_id = ? AND student_id = ? GROUP BY status')
      .all(schoolId, studentId) as Array<{status: string; c: number}>;
    const totalDays = attRows.reduce((a, b) => a + b.c, 0);
    const presentDays = attRows.filter((r) => r.status === 'present' || r.status === 'late').reduce((a, b) => a + b.c, 0);

    const invoice = db
      .prepare('SELECT * FROM fee_invoices WHERE school_id = ? AND student_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(schoolId, studentId) as Record<string, unknown> | undefined;

    res.json({
      school: {
        ...school,
        activeTerm: reqTerm === 'ALL' ? school.activeTerm : reqTerm,
        academicYear: reqYear || school.academicYear,
      },
      student: {
        id: student.id,
        studentCode: student.student_code,
        momoRef: student.momo_ref,
        firstName: student.first_name,
        lastName: student.last_name,
        className: student.class_name,
        level: student.class_level,
        curriculum: resolveCurriculum(student.curriculum_override, student.class_curriculum, school.curriculumTrack),
        house: student.house,
        guardianName: student.guardian_name,
      },
      attendance: {totalDays, presentDays},
      grades: grades.map((g) => ({
        subject: g.subject,
        classScore: Number(g.class_score),
        examScore: Number(g.exam_score),
        totalScore: Number(g.total_score),
        gradeLetter: g.grade_letter,
        gradeRemark: g.grade_remark,
        teacherRemark: g.teacher_remark,
      })),
      averageScore:
        grades.length > 0 ? Math.round((grades.reduce((sum, g) => sum + Number(g.total_score), 0) / grades.length) * 10) / 10 : 0,
      feeBalanceGhs: invoice ? Number(invoice.balance_ghs) : 0,
    });
  });

  router.post('/report-cards/batch-pdf-job', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const count = (db.prepare(`SELECT COUNT(*) as c FROM students WHERE school_id = ? AND status = 'active'`).get(schoolId) as {c: number}).c;
    const id = `job_${crypto.randomUUID().slice(0, 10)}`;
    db.prepare(
      `INSERT INTO background_jobs (id, school_id, job_type, payload_json, status, attempts, result_summary, created_at)
       VALUES (?, ?, 'pdf_report_batch', ?, 'queued', 0, 'Queued for terminal PDF compilation', ?)`,
    ).run(id, schoolId, JSON.stringify({studentCount: count}), new Date().toISOString());
    res.status(202).json({jobId: id, status: 'queued', studentCount: count});
  });

  // --- Term Fees & MoMo Reconciliation ---
  router.get('/fees/structures', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM fee_structures WHERE school_id = ? ORDER BY level')
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        level: r.level,
        term: r.term,
        academicYear: r.academic_year,
        tuitionGhs: Number(r.tuition_ghs),
        ptaGhs: Number(r.pta_ghs),
        feedingGhs: Number(r.feeding_ghs),
        ictLabGhs: Number(r.ict_lab_ghs),
        totalGhs: Number(r.total_ghs),
      })),
    );
  });

  router.put('/fees/structures', requireAuth, requireRole('proprietor', 'bursar', 'school_owner', 'school_admin'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
      term: z.string().min(2),
      tuitionGhs: z.number().min(0),
      ptaGhs: z.number().min(0),
      feedingGhs: z.number().min(0),
      ictLabGhs: z.number().min(0),
      syncInvoices: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid fee structure'});
      return;
    }
    const d = parsed.data;
    const total = d.tuitionGhs + d.ptaGhs + d.feedingGhs + d.ictLabGhs;
    const schoolId = req.auth!.schoolId;

    const existing = db
      .prepare('SELECT id FROM fee_structures WHERE school_id = ? AND level = ? AND term = ?')
      .get(schoolId, d.level, d.term) as {id: string} | undefined;

    if (existing) {
      db.prepare(
        `UPDATE fee_structures SET tuition_ghs = ?, pta_ghs = ?, feeding_ghs = ?, ict_lab_ghs = ?, total_ghs = ? WHERE id = ? AND school_id = ?`,
      ).run(d.tuitionGhs, d.ptaGhs, d.feedingGhs, d.ictLabGhs, total, existing.id, schoolId);
    } else {
      db.prepare(
        `INSERT INTO fee_structures (id, school_id, level, term, academic_year, tuition_ghs, pta_ghs, feeding_ghs, ict_lab_ghs, total_ghs)
         VALUES (?, ?, ?, ?, '2026/2027', ?, ?, ?, ?, ?)`,
      ).run(`fs_${crypto.randomUUID().slice(0, 8)}`, schoolId, d.level, d.term, d.tuitionGhs, d.ptaGhs, d.feedingGhs, d.ictLabGhs, total);
    }

    let updatedInvoicesCount = 0;
    if (d.syncInvoices) {
      const now = new Date().toISOString();
      const targetInvoices = db
        .prepare(
          `SELECT i.id, i.amount_paid_ghs
           FROM fee_invoices i
           JOIN students s ON i.student_id = s.id AND s.school_id = i.school_id
           JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE i.school_id = ? AND i.term = ? AND c.level = ?`,
        )
        .all(schoolId, d.term, d.level) as Array<{id: string; amount_paid_ghs: number}>;

      const updateInvStmt = db.prepare(
        `UPDATE fee_invoices SET amount_due_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
      );
      const syncTx = db.transaction(() => {
        for (const inv of targetInvoices) {
          const paid = Number(inv.amount_paid_ghs);
          const balance = total - paid;
          const nextStatus = balance < 0 ? 'overpaid' : balance === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          updateInvStmt.run(total, balance, nextStatus, now, inv.id, schoolId);
          updatedInvoicesCount += 1;
        }
      });
      syncTx();
    }

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'fees.structure_updated',
      entityType: 'fee_structure',
      entityId: `${d.level}:${d.term}`,
      details: {totalGhs: total, syncInvoices: Boolean(d.syncInvoices), updatedInvoicesCount},
    });
    res.json({ok: true, totalGhs: total, updatedInvoicesCount});
  });

  router.get('/fees/invoices', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    let rows = db
      .prepare(
        `SELECT i.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, s.guardian_phone, c.name as class_name
         FROM fee_invoices i
         JOIN students s ON i.student_id = s.id AND s.school_id = i.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE i.school_id = ?
         ORDER BY i.balance_ghs DESC, s.last_name`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    if (req.auth!.role === 'parent' || req.auth!.role === 'student') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      rows = rows.filter((r) => allowed.has(String(r.student_id)));
    }

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        studentId: r.student_id,
        studentName: r.student_name,
        studentCode: r.student_code,
        className: r.class_name ?? 'Unassigned',
        guardianPhone: r.guardian_phone,
        term: r.term,
        academicYear: r.academic_year,
        momoRef: r.momo_ref,
        amountDueGhs: Number(r.amount_due_ghs),
        amountPaidGhs: Number(r.amount_paid_ghs),
        balanceGhs: Number(r.balance_ghs),
        status: r.status,
        updatedAt: r.updated_at,
      })),
    );
  });

  router.get('/momo/transactions', requireAuth, requireRole('proprietor', 'bursar', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(
        `SELECT m.*, s.first_name || ' ' || s.last_name as student_name
         FROM momo_transactions m
         LEFT JOIN students s ON m.matched_student_id = s.id AND s.school_id = m.school_id
         WHERE m.school_id = ?
         ORDER BY m.received_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        provider: r.provider,
        externalTxId: r.external_tx_id,
        momoRef: r.momo_ref,
        payerPhone: r.payer_phone,
        amountGhs: Number(r.amount_ghs),
        matchedStudentId: r.matched_student_id,
        matchedStudentName: r.student_name ?? null,
        matchedInvoiceId: r.matched_invoice_id,
        matchStatus: r.match_status,
        notes: r.notes,
        receivedAt: r.received_at,
      })),
    );
  });

  router.post('/momo/reconcile', requireAuth, requireRole('proprietor', 'bursar', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      provider: z.enum(['MTN MoMo', 'Telecel Cash', 'AT Money', 'Bank Transfer']),
      externalTxId: z.string().min(4).max(60),
      momoRef: z.string().min(2).max(60),
      payerPhone: z.string().min(4).max(40),
      amountGhs: z.number().positive().max(100000),
      notes: z.string().max(240).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid MoMo or bank payment payload', issues: parsed.error.issues});
      return;
    }

    const schoolId = req.auth!.schoolId;
    if (parsed.data.provider === 'Bank Transfer') {
      const schBank = db
        .prepare('SELECT bank_name, bank_account_number FROM schools WHERE id = ?')
        .get(schoolId) as {bank_name: string; bank_account_number: string} | undefined;
      if (!schBank || !String(schBank.bank_account_number ?? '').trim()) {
        res.status(400).json({error: 'Configure your school receiving bank account in School Profile before reconciling Bank Transfers.'});
        return;
      }
    }

    withIdempotency(db, req, res, 'POST:/api/momo/reconcile', () => {
      const outcome = reconcileMomoPayment(
        db,
        schoolId,
        {id: req.auth!.id, name: req.auth!.fullName, role: req.auth!.role},
        parsed.data,
      );
      return {status: outcome.duplicate ? 200 : 201, body: outcome};
    });
  });

  router.post('/momo/suspense/:txId/match', requireAuth, requireRole('proprietor', 'bursar', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({invoiceId: z.string().min(1)});
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'invoiceId required'});
      return;
    }
    const schoolId = req.auth!.schoolId;
    const txId = String(req.params.txId);

    const tx = db
      .prepare(`SELECT * FROM momo_transactions WHERE id = ? AND school_id = ? AND match_status = 'unmatched_suspense'`)
      .get(txId, schoolId) as {id: string; amount_ghs: number; external_tx_id: string} | undefined;
    if (!tx) {
      res.status(404).json({error: 'Unmatched suspense transaction not found'});
      return;
    }

    const invoice = db
      .prepare(`SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?`)
      .get(parsed.data.invoiceId, schoolId) as
      | {id: string; student_id: string; momo_ref: string; amount_due_ghs: number; amount_paid_ghs: number}
      | undefined;
    if (!invoice) {
      res.status(404).json({error: 'Invoice not found in this school'});
      return;
    }

    const now = new Date().toISOString();
    const newPaid = Math.round((invoice.amount_paid_ghs + tx.amount_ghs) * 100) / 100;
    const newBalance = Math.round((invoice.amount_due_ghs - newPaid) * 100) / 100;
    const invStatus = newBalance > 0 ? 'partial' : newBalance < 0 ? 'overpaid' : 'paid';

    db.transaction(() => {
      db.prepare(`UPDATE fee_invoices SET amount_paid_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`).run(
        newPaid,
        newBalance,
        invStatus,
        now,
        invoice.id,
        schoolId,
      );
      db.prepare(
        `UPDATE momo_transactions SET matched_student_id = ?, matched_invoice_id = ?, momo_ref = ?, match_status = 'manual_matched', notes = ? WHERE id = ? AND school_id = ?`,
      ).run(invoice.student_id, invoice.id, invoice.momo_ref, `Manually matched by ${req.auth!.fullName}`, tx.id, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'momo.suspense_matched',
        entityType: 'momo_transaction',
        entityId: tx.id,
        details: {invoiceId: invoice.id, amountGhs: tx.amount_ghs, newBalance, invStatus},
      });
    })();

    res.json({ok: true, invoiceStatus: invStatus, balanceGhs: newBalance});
  });

  // --- Weekly Parent Reports & Background Job Queue ---
  router.get('/weekly-reports', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    let rows = db
      .prepare(
        `SELECT w.*, s.first_name || ' ' || s.last_name as student_name, s.guardian_name, s.guardian_phone
         FROM weekly_reports w
         JOIN students s ON w.student_id = s.id AND s.school_id = w.school_id
         WHERE w.school_id = ?
         ORDER BY w.created_at DESC LIMIT 60`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    if (req.auth!.role === 'parent' || req.auth!.role === 'student') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      rows = rows.filter((r) => allowed.has(String(r.student_id)));
    }

    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        studentId: r.student_id,
        studentName: r.student_name,
        guardianName: r.guardian_name,
        guardianPhone: r.guardian_phone,
        weekLabel: r.week_label,
        channel: r.channel,
        summaryText: r.summary_text,
        attendanceRate: Number(r.attendance_rate),
        avgScore: Number(r.avg_score),
        feeBalanceGhs: Number(r.fee_balance_ghs),
        deliveryStatus: r.delivery_status,
        createdAt: r.created_at,
        sentAt: r.sent_at,
      })),
    );
  });

  router.post('/weekly-reports/generate', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      weekLabel: z.string().min(3).max(40).default('Week 9 · Term 1'),
      channel: z.enum(['SMS', 'WhatsApp', 'Portal']).default('WhatsApp'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid weekly report parameters'});
      return;
    }

    withIdempotency(db, req, res, 'POST:/api/weekly-reports/generate', () => {
      const schoolId = req.auth!.schoolId;
      const school = db.prepare('SELECT name FROM schools WHERE id = ?').get(schoolId) as {name: string};
      const students = db
        .prepare(
          `SELECT s.id, s.first_name, s.last_name, s.dpa_consent_sms, c.name as class_name
           FROM students s LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE s.school_id = ? AND s.status = 'active'`,
        )
        .all(schoolId) as Array<{id: string; first_name: string; last_name: string; dpa_consent_sms: number; class_name: string}>;

      const now = new Date().toISOString();
      const reportIds: string[] = [];

      db.transaction(() => {
        for (const stu of students) {
          if (parsed.data.channel !== 'Portal' && !stu.dpa_consent_sms) {
            continue; // Respect Ghana DPA SMS consent
          }
          const attRows = db
            .prepare('SELECT status, COUNT(*) as c FROM attendance WHERE school_id = ? AND student_id = ? GROUP BY status')
            .all(schoolId, stu.id) as Array<{status: string; c: number}>;
          const totalAtt = attRows.reduce((a, b) => a + b.c, 0);
          const presentAtt = attRows.filter((r) => r.status === 'present' || r.status === 'late').reduce((a, b) => a + b.c, 0);
          const attRate = totalAtt > 0 ? Math.round((presentAtt / totalAtt) * 100) : 100;

          const avgRow = db.prepare('SELECT AVG(total_score) as avg FROM grades WHERE school_id = ? AND student_id = ?').get(schoolId, stu.id) as {
            avg: number | null;
          };
          const avgScore = avgRow.avg ? Math.round(avgRow.avg * 10) / 10 : 0;

          const inv = db
            .prepare('SELECT balance_ghs FROM fee_invoices WHERE school_id = ? AND student_id = ? ORDER BY updated_at DESC LIMIT 1')
            .get(schoolId, stu.id) as {balance_ghs: number} | undefined;
          const balance = inv ? Number(inv.balance_ghs) : 0;

          const reportId = `wr_${crypto.randomUUID().slice(0, 10)}`;
          const summary = `${school.name}: ${stu.first_name} ${stu.last_name} (${stu.class_name}) — Attendance ${attRate}%, Avg ${avgScore}%, Fee Balance GHS ${balance.toFixed(2)}.`;
          db.prepare(
            `INSERT INTO weekly_reports (id, school_id, student_id, week_label, channel, summary_text, attendance_rate, avg_score, fee_balance_ghs, delivery_status, created_at, sent_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'queued', ?, NULL)`,
          ).run(reportId, schoolId, stu.id, parsed.data.weekLabel, parsed.data.channel, summary, attRate, avgScore, balance, now);
          reportIds.push(reportId);
        }

        db.prepare(
          `INSERT INTO background_jobs (id, school_id, job_type, payload_json, status, attempts, result_summary, created_at)
           VALUES (?, ?, 'weekly_digest_sms', ?, 'queued', 0, ?, ?)`,
        ).run(
          `job_${crypto.randomUUID().slice(0, 10)}`,
          schoolId,
          JSON.stringify({reportIds}),
          `Queued ${reportIds.length} digests via ${parsed.data.channel}`,
          now,
        );
      })();

      return {status: 202, body: {queuedCount: reportIds.length, channel: parsed.data.channel}};
    });
  });

  router.get('/jobs', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare('SELECT * FROM background_jobs WHERE school_id = ? ORDER BY created_at DESC LIMIT 20')
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((j) => ({
        id: j.id,
        schoolId: j.school_id,
        jobType: j.job_type,
        status: j.status,
        attempts: j.attempts,
        resultSummary: j.result_summary,
        createdAt: j.created_at,
        completedAt: j.completed_at,
      })),
    );
  });

  // --- P2 Academics: Timetable, Homework, Lesson Notes, Low-Data Library ---
  router.get('/p2/timetable', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'portal')) return;
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const rows = db
      .prepare(
        `SELECT t.*, c.name as class_name FROM timetable_slots t
         LEFT JOIN classes c ON t.class_id = c.id AND c.school_id = t.school_id
         WHERE t.school_id = ? ${classId ? 'AND t.class_id = ?' : ''}
         ORDER BY t.day_of_week, t.start_time`,
      )
      .all(...(classId ? [req.auth!.schoolId, classId] : [req.auth!.schoolId])) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        classId: r.class_id,
        className: r.class_name ?? 'Class',
        dayOfWeek: r.day_of_week,
        startTime: r.start_time,
        endTime: r.end_time,
        subject: r.subject,
        teacherName: r.teacher_name,
        room: r.room,
      })),
    );
  });

  router.post('/p2/timetable', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      dayOfWeek: z.string().min(3),
      startTime: z.string().min(4),
      endTime: z.string().min(4),
      subject: z.string().min(2),
      teacherName: z.string().min(2),
      room: z.string().min(1),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid timetable slot'});
      return;
    }
    const id = `tt_${crypto.randomUUID().slice(0, 8)}`;
    const d = parsed.data;
    db.prepare(
      `INSERT INTO timetable_slots (id, school_id, class_id, day_of_week, start_time, end_time, subject, teacher_name, room)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.classId, d.dayOfWeek, d.startTime, d.endTime, d.subject, d.teacherName, d.room);
    res.status(201).json({id, ...d});
  });

  router.get('/p2/homework', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'homework')) return;
    const rows = db
      .prepare(
        `SELECT h.*, c.name as class_name FROM homework_assignments h
         LEFT JOIN classes c ON h.class_id = c.id AND c.school_id = h.school_id
         WHERE h.school_id = ? ORDER BY h.created_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        classId: r.class_id,
        className: r.class_name ?? 'Class',
        subject: r.subject,
        title: r.title,
        instructions: r.instructions,
        dueDate: r.due_date,
        maxPoints: Number(r.max_points ?? 20),
        submissionType: r.submission_type ? String(r.submission_type) : 'online',
        curriculum: r.curriculum ? String(r.curriculum) : 'GES',
        createdBy: r.created_by,
        createdAt: r.created_at,
      })),
    );
  });

  router.post('/p2/homework', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      subject: z.string().min(2),
      title: z.string().min(3),
      instructions: z.string().min(5),
      dueDate: z.string().min(8),
      maxPoints: z.number().min(1).max(200).optional().default(20),
      submissionType: z.enum(['online', 'in_class', 'practical']).optional().default('online'),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']).optional().default('GES'),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid homework payload'});
      return;
    }
    const id = `hw_${crypto.randomUUID().slice(0, 8)}`;
    const d = parsed.data;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO homework_assignments (id, school_id, class_id, subject, title, instructions, due_date, max_points, submission_type, curriculum, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(id, req.auth!.schoolId, d.classId, d.subject, d.title, d.instructions, d.dueDate, d.maxPoints, d.submissionType, d.curriculum, req.auth!.fullName, now);
    res.status(201).json({id, ...d, createdBy: req.auth!.fullName, createdAt: now});
  });

  router.get('/p2/lesson-notes', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolRow = db.prepare('SELECT curriculum_track, grading_config_json FROM schools WHERE id = ?').get(req.auth!.schoolId) as
      | {curriculum_track?: string; grading_config_json?: string}
      | undefined;
    const schoolPreset = schoolRow?.grading_config_json
      ? (JSON.parse(schoolRow.grading_config_json) as GradingConfig).preset
      : undefined;

    const rows = db
      .prepare(
        `SELECT l.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum, ce.title as calendar_event_title
         FROM lesson_notes l
         LEFT JOIN classes c ON l.class_id = c.id AND c.school_id = l.school_id
         LEFT JOIN school_calendar_events ce ON l.calendar_event_id = ce.id AND ce.school_id = l.school_id
         WHERE l.school_id = ? ORDER BY l.updated_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => {
        const framework = resolveCurriculumFramework({
          explicitFramework: r.curriculum_framework ? String(r.curriculum_framework) : null,
          classCurriculum: r.curriculum ? String(r.curriculum) : (r.class_curriculum ? String(r.class_curriculum) : null),
          classLevel: r.class_level ? String(r.class_level) : null,
          schoolCurriculumTrack: schoolRow?.curriculum_track ?? null,
          schoolPreset,
        });
        let templateSections: Record<string, string> = {};
        try {
          const parsedSec = JSON.parse(String(r.template_sections_json ?? '{}'));
          if (parsedSec && typeof parsedSec === 'object') {
            templateSections = parsedSec as Record<string, string>;
          }
        } catch {
          templateSections = {};
        }
        return {
          id: r.id,
          schoolId: r.school_id,
          classId: r.class_id,
          className: r.class_name ?? 'Class',
          subject: r.subject,
          weekNumber: Number(r.week_number),
          strand: r.strand,
          subStrand: r.sub_strand,
          content: r.content,
          status: r.status,
          authorName: r.author_name,
          calendarEventId: r.calendar_event_id ? String(r.calendar_event_id) : null,
          calendarEventTitle: r.calendar_event_title ? String(r.calendar_event_title) : null,
          scheduledDate: r.scheduled_date ? String(r.scheduled_date) : null,
          syllabusCode: r.syllabus_code ? String(r.syllabus_code) : '',
          curriculum: r.curriculum ? String(r.curriculum) : CURRICULUM_FRAMEWORK_MAP[framework].classCurriculum,
          curriculumFramework: framework,
          templateSections,
          objectives: r.objectives ? String(r.objectives) : '',
          materials: r.materials ? String(r.materials) : '',
          assessmentPlan: r.assessment_plan ? String(r.assessment_plan) : '',
          reviewerNote: r.reviewer_note ? String(r.reviewer_note) : '',
          reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
          updatedAt: r.updated_at,
        };
      }),
    );
  });

  router.post('/p2/lesson-notes', requireAuth, requireRole('proprietor', 'head_principal', 'school_admin', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      classId: z.string().min(1),
      subject: z.string().min(2),
      weekNumber: z.number().int().min(1).max(20),
      strand: z.string().min(2),
      subStrand: z.string().min(2),
      content: z.string().optional().default(''),
      status: z.enum(['draft', 'submitted']).default('submitted'),
      calendarEventId: z.string().nullable().optional(),
      scheduledDate: z.string().nullable().optional(),
      syllabusCode: z.string().max(80).optional().default(''),
      curriculum: z.enum(['GES', 'International', 'TVET/Vocational']).optional(),
      curriculumFramework: z.string().optional(),
      templateSections: z.record(z.string(), z.string().max(3000)).optional(),
      objectives: z.string().max(600).optional().default(''),
      materials: z.string().max(600).optional().default(''),
      assessmentPlan: z.string().max(600).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid lesson note'});
      return;
    }

    const d = parsed.data;
    const schoolId = req.auth!.schoolId;
    const cls = db
      .prepare('SELECT id, level, curriculum FROM classes WHERE id = ? AND school_id = ?')
      .get(d.classId, schoolId) as {id: string; level: string; curriculum: string} | undefined;
    if (!cls) {
      res.status(404).json({error: 'Class not found in this school'});
      return;
    }

    const schoolRow = db
      .prepare('SELECT curriculum_track, grading_config_json FROM schools WHERE id = ?')
      .get(schoolId) as {curriculum_track: string; grading_config_json: string} | undefined;
    const schoolPreset = schoolRow?.grading_config_json
      ? (JSON.parse(schoolRow.grading_config_json) as GradingConfig).preset
      : undefined;

    if (d.curriculumFramework && !isCurriculumFrameworkId(d.curriculumFramework)) {
      res.status(400).json({error: 'Unsupported curriculum framework template'});
      return;
    }

    const effectiveFramework = resolveCurriculumFramework({
      explicitFramework: d.curriculumFramework ?? null,
      classCurriculum: d.curriculum ?? cls.curriculum,
      classLevel: cls.level,
      schoolCurriculumTrack: schoolRow?.curriculum_track ?? null,
      schoolPreset,
    });
    const effectiveCurriculum = d.curriculumFramework
      ? CURRICULUM_FRAMEWORK_MAP[effectiveFramework].classCurriculum
      : (d.curriculum ?? CURRICULUM_FRAMEWORK_MAP[effectiveFramework].classCurriculum);

    const cleanSections: Record<string, string> = {};
    if (d.templateSections) {
      for (const [k, v] of Object.entries(d.templateSections)) {
        if (typeof v === 'string' && v.trim()) {
          cleanSections[k] = v.trim();
        }
      }
    }

    const compiledContent = compileLessonSectionsToContent(effectiveFramework, cleanSections, d.content);
    if (compiledContent.length < 5) {
      res.status(400).json({error: 'Provide lesson delivery steps or curriculum template sections (at least 5 characters).'});
      return;
    }

    const id = `ln_${crypto.randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO lesson_notes (
         id, school_id, class_id, subject, week_number, strand, sub_strand, content, status, author_name,
         calendar_event_id, scheduled_date, syllabus_code, curriculum, curriculum_framework, template_sections_json,
         objectives, materials, assessment_plan, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      schoolId,
      d.classId,
      d.subject,
      d.weekNumber,
      d.strand,
      d.subStrand,
      compiledContent,
      d.status,
      req.auth!.fullName,
      d.calendarEventId ?? null,
      d.scheduledDate ?? null,
      d.syllabusCode.trim(),
      effectiveCurriculum,
      effectiveFramework,
      JSON.stringify(cleanSections),
      d.objectives.trim(),
      d.materials.trim(),
      d.assessmentPlan.trim(),
      now,
    );
    res.status(201).json({
      id,
      ...d,
      content: compiledContent,
      curriculum: effectiveCurriculum,
      curriculumFramework: effectiveFramework,
      templateSections: cleanSections,
      authorName: req.auth!.fullName,
      updatedAt: now,
    });
  });

  router.patch('/p2/lesson-notes/:id/status', requireAuth, requireRole('proprietor', 'head_principal', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      status: z.enum(['draft', 'submitted', 'approved', 'revision_requested']),
      reviewerNote: z.string().max(300).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid status'});
      return;
    }
    db.prepare(
      `UPDATE lesson_notes SET status = ?, reviewer_note = ?, reviewed_by = ?, updated_at = ?
       WHERE id = ? AND school_id = ?`,
    ).run(
      parsed.data.status,
      parsed.data.reviewerNote?.trim() ?? '',
      req.auth!.fullName,
      new Date().toISOString(),
      String(req.params.id),
      req.auth!.schoolId,
    );
    res.json({ok: true});
  });

  router.get('/p2/resources', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'library')) return;
    const rows = db
      .prepare('SELECT * FROM learning_resources WHERE school_id = ? ORDER BY level, subject')
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: r.id,
        schoolId: r.school_id,
        level: r.level,
        subject: r.subject,
        title: r.title,
        summary: r.summary,
        sizeKb: Number(r.size_kb),
        offlineReady: Boolean(r.offline_ready),
        contentMarkdown: r.content_markdown,
      })),
    );
  });

  router.post('/p2/resources', requireAuth, requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'), (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
      subject: z.string().min(2),
      title: z.string().min(3),
      summary: z.string().min(5),
      contentMarkdown: z.string().min(5),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid resource'});
      return;
    }
    const d = parsed.data;
    const id = `res_${crypto.randomUUID().slice(0, 8)}`;
    const sizeKb = Math.max(1, Math.ceil(Buffer.byteLength(d.contentMarkdown, 'utf8') / 1024));
    db.prepare(
      `INSERT INTO learning_resources (id, school_id, level, subject, title, summary, size_kb, offline_ready, content_markdown)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    ).run(id, req.auth!.schoolId, d.level, d.subject, d.title, d.summary, sizeKb, d.contentMarkdown);
    res.status(201).json({id, sizeKb, ...d});
  });

  // --- 7-Section School Portal & User / Role Provisioning ---
  router.get(
    '/users',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'bursar', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT u.id, u.school_id, u.email, u.phone, u.full_name, u.role, u.status,
                  u.assigned_class_ids_json, u.linked_student_ids_json, u.branch_id, u.designation,
                  u.department, u.reports_to_user_id, u.permissions_json, u.two_factor_enabled,
                  b.name as branch_name, sup.full_name as reports_to_name, u.created_at
           FROM users u
           LEFT JOIN school_branches b ON u.branch_id = b.id AND b.school_id = u.school_id
           LEFT JOIN users sup ON u.reports_to_user_id = sup.id AND sup.school_id = u.school_id
           WHERE u.school_id = ?
           ORDER BY u.role, u.full_name`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapUserRow));
    },
  );

  router.post(
    '/users',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        fullName: z.string().min(2).max(120),
        email: z.string().email(),
        phone: z.string().min(8).max(20),
        password: z.string().min(6).max(120),
        role: z.enum(['proprietor', 'head_principal', 'bursar', 'teacher', 'proctor', 'school_admin', 'parent', 'student']),
        assignedClassIds: z.array(z.string()).default([]),
        linkedStudentIds: z.array(z.string()).default([]),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid user account payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const callerRole = req.auth!.role;
      const isOwner = callerRole === 'proprietor' || callerRole === 'school_owner';

      if (isFamilyPortalRole(d.role)) {
        if (!isOperationalStudentCustodian(callerRole)) {
          res.status(403).json({
            error:
              'Parent Portal and Student Tab role assignments are restricted exclusively to the Head / Principal and Administrator / IT Office upon student registration and record updates. The Proprietor has no authority over Parent or Student roles.',
          });
          return;
        }
      } else if (isStaffAssignableRole(d.role)) {
        const bothGatekeepersPresent = hasBothOperationalGatekeepers(db, schoolId);
        if (!bothGatekeepersPresent && isOwner && (d.role === 'head_principal' || d.role === 'school_admin')) {
          // Founding bootstrap: Proprietor may appoint the initial Head / Principal and Admin / IT Office
        } else {
          res.status(403).json({
            error: bothGatekeepersPresent
              ? 'Direct staff account provisioning is locked under hierarchy governance. Submit a staff assignment request for Head / Principal and Administrator / IT Office validation before Proprietor (or delegated) approval.'
              : 'Appoint both a founding Head / Principal and Administrator / IT Office first, or route staff assignments through the Staff Assignment Hierarchy queue.',
          });
          return;
        }
      }

      const dupEmail = db
        .prepare('SELECT id FROM users WHERE school_id = ? AND LOWER(email) = LOWER(?)')
        .get(schoolId, d.email.trim());
      if (dupEmail) {
        res.status(409).json({error: `Email ${d.email.trim()} is already registered in this school`});
        return;
      }

      for (const cid of d.assignedClassIds) {
        const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(cid, schoolId);
        if (!cls) {
          res.status(400).json({error: `Class ${cid} does not belong to this school`});
          return;
        }
      }
      for (const sid of d.linkedStudentIds) {
        const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(sid, schoolId);
        if (!stu) {
          res.status(400).json({error: `Student ${sid} does not belong to this school`});
          return;
        }
      }

      const userId = `usr_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO users (id, school_id, email, phone, full_name, role, status, password_hash, assigned_class_ids_json, linked_student_ids_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, 'active', ?, ?, ?, ?)`,
      ).run(
        userId,
        schoolId,
        d.email.trim().toLowerCase(),
        d.phone.trim(),
        d.fullName.trim(),
        d.role,
        hashPassword(d.password),
        JSON.stringify(d.assignedClassIds),
        JSON.stringify(d.linkedStudentIds),
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: isFamilyPortalRole(d.role) ? 'family_portal.role_assigned' : 'user.provisioned_founding',
        entityType: 'user',
        entityId: userId,
        details: {role: d.role, fullName: d.fullName.trim(), linkedStudentIds: d.linkedStudentIds},
      });

      const createdRow = db
        .prepare(
          `SELECT id, school_id, email, phone, full_name, role, status, assigned_class_ids_json, linked_student_ids_json
           FROM users WHERE id = ? AND school_id = ?`,
        )
        .get(userId, schoolId) as Record<string, unknown>;
      res.status(201).json(mapUserRow(createdRow));
    },
  );

  router.patch(
    '/users/:userId',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        fullName: z.string().min(2).max(120).optional(),
        phone: z.string().min(8).max(20).optional(),
        role: z.enum(['proprietor', 'head_principal', 'bursar', 'teacher', 'proctor', 'school_admin', 'parent', 'student']).optional(),
        status: z.enum(['active', 'suspended']).optional(),
        assignedClassIds: z.array(z.string()).optional(),
        linkedStudentIds: z.array(z.string()).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid user update payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT * FROM users WHERE id = ? AND school_id = ?')
        .get(req.params.userId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'User account not found in this school'});
        return;
      }

      if (d.status === 'suspended' && req.params.userId === req.auth!.id) {
        res.status(400).json({error: 'You cannot suspend your own active session account'});
        return;
      }

      const callerRole = req.auth!.role;
      const isOwner = callerRole === 'proprietor' || callerRole === 'school_owner';
      const targetCurrentRole = String(existing.role);

      // Rule 1: Parent & Student Hub accounts belong exclusively to Head / Principal and Admin / IT Office
      if (isFamilyPortalRole(targetCurrentRole) || (d.role && isFamilyPortalRole(d.role))) {
        if (!isOperationalStudentCustodian(callerRole)) {
          res.status(403).json({
            error:
              'Parent Portal and Student Tab role assignments and updates are restricted exclusively to the Head / Principal and Administrator / IT Office. The Proprietor has no authority over Parent or Student roles.',
          });
          return;
        }
        if (d.role && isStaffAssignableRole(d.role)) {
          res.status(403).json({
            error: 'Cannot convert a Parent or Student account directly into a staff role.',
          });
          return;
        }
        if (isStaffAssignableRole(targetCurrentRole) && d.role && isFamilyPortalRole(d.role)) {
          res.status(403).json({
            error: 'Cannot reassign an active staff member directly to a Parent or Student portal role.',
          });
          return;
        }
      } else {
        // Rule 2: Staff role reassignments MUST go through dual validation + approval once both gatekeepers exist
        if (d.role && d.role !== targetCurrentRole) {
          const bothGatekeepersPresent = hasBothOperationalGatekeepers(db, schoolId);
          if (bothGatekeepersPresent) {
            res.status(403).json({
              error:
                'Direct staff role changes are disabled. Submit a staff role-change request through the Head / Principal and Administrator / IT Office validation workflow before Proprietor (or delegated) approval.',
            });
            return;
          }
          if (!isOwner || (d.role !== 'head_principal' && d.role !== 'school_admin')) {
            res.status(403).json({
              error: 'Only the Proprietor can appoint founding Head / Principal or Administrator / IT Office roles.',
            });
            return;
          }
        }

        // Non-role updates on executive/finance staff remain restricted from non-owners
        if (!isOwner && ['proprietor', 'school_owner', 'bursar', 'school_admin', 'head_principal'].includes(targetCurrentRole)) {
          res.status(403).json({error: 'Only the Proprietor can modify executive or finance staff account status/details directly'});
          return;
        }
      }

      if (d.assignedClassIds) {
        for (const cid of d.assignedClassIds) {
          const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(cid, schoolId);
          if (!cls) {
            res.status(400).json({error: `Class ${cid} does not belong to this school`});
            return;
          }
        }
      }
      if (d.linkedStudentIds) {
        for (const sid of d.linkedStudentIds) {
          const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(sid, schoolId);
          if (!stu) {
            res.status(400).json({error: `Student ${sid} does not belong to this school`});
            return;
          }
        }
      }

      const nextName = d.fullName?.trim() ?? String(existing.full_name);
      const nextPhone = d.phone?.trim() ?? String(existing.phone);
      const nextRole = d.role ?? targetCurrentRole;
      const nextStatus = d.status ?? (existing.status === 'suspended' ? 'suspended' : 'active');
      const nextClasses = d.assignedClassIds ? JSON.stringify(d.assignedClassIds) : String(existing.assigned_class_ids_json);
      const nextStudents = d.linkedStudentIds ? JSON.stringify(d.linkedStudentIds) : String(existing.linked_student_ids_json);

      db.prepare(
        `UPDATE users SET full_name = ?, phone = ?, role = ?, status = ?, assigned_class_ids_json = ?, linked_student_ids_json = ? WHERE id = ? AND school_id = ?`,
      ).run(nextName, nextPhone, nextRole, nextStatus, nextClasses, nextStudents, req.params.userId, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: isFamilyPortalRole(nextRole) ? 'family_portal.user_updated' : 'user.updated',
        entityType: 'user',
        entityId: req.params.userId,
        details: {role: nextRole, status: nextStatus, linkedStudentIds: d.linkedStudentIds},
      });

      const updated = db
        .prepare('SELECT id, school_id, email, phone, full_name, role, status, assigned_class_ids_json, linked_student_ids_json FROM users WHERE id = ? AND school_id = ?')
        .get(req.params.userId, schoolId) as Record<string, unknown>;
      res.json(mapUserRow(updated));
    },
  );

  // --- Real-Time Student Restrictions ---
  router.get('/student-restrictions', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    const activeOnly = req.query.activeOnly === 'true';

    const rows = db
      .prepare(
        `SELECT r.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
         FROM student_restrictions r
         JOIN students s ON r.student_id = s.id AND s.school_id = r.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE r.school_id = ?
         ${studentId ? 'AND r.student_id = ?' : ''}
         ${activeOnly ? 'AND r.is_active = 1' : ''}
         ORDER BY r.is_active DESC, r.updated_at DESC`,
      )
      .all(...(studentId ? [schoolId, studentId] : [schoolId])) as Array<Record<string, unknown>>;

    let mapped = rows.map(mapRestrictionRow);
    if (req.auth!.role === 'student' || req.auth!.role === 'parent') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      mapped = mapped.filter((r) => allowed.has(r.studentId));
    }
    res.json(mapped);
  });

  router.post(
    '/student-restrictions',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'bursar', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        studentId: z.string().min(1),
        category: z.enum(['fees_arrears', 'disciplinary', 'library_overdue', 'exam_hold', 'portal_locked']),
        reason: z.string().min(3).max(300),
        blockPortal: z.boolean().default(false),
        blockGrades: z.boolean().default(true),
        blockLibrary: z.boolean().default(true),
        blockHomework: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid student restriction payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const student = db
        .prepare('SELECT id, first_name, last_name FROM students WHERE id = ? AND school_id = ?')
        .get(d.studentId, schoolId) as {id: string; first_name: string; last_name: string} | undefined;
      if (!student) {
        res.status(404).json({error: 'Student not found in this school'});
        return;
      }

      const id = `rst_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO student_restrictions (id, school_id, student_id, category, reason, block_portal, block_grades, block_library, block_homework, is_active, restricted_by_id, restricted_by_name, restricted_by_role, created_at, updated_at, lifted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, NULL)`,
      ).run(
        id,
        schoolId,
        d.studentId,
        d.category,
        d.reason.trim(),
        d.blockPortal ? 1 : 0,
        d.blockGrades ? 1 : 0,
        d.blockLibrary ? 1 : 0,
        d.blockHomework ? 1 : 0,
        req.auth!.id,
        req.auth!.fullName,
        req.auth!.role,
        now,
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'student.restricted',
        entityType: 'student_restriction',
        entityId: id,
        details: {
          studentId: d.studentId,
          category: d.category,
          blockPortal: d.blockPortal,
          blockGrades: d.blockGrades,
          blockLibrary: d.blockLibrary,
          blockHomework: d.blockHomework,
        },
      });

      const createdRow = db
        .prepare(
          `SELECT r.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
           FROM student_restrictions r
           JOIN students s ON r.student_id = s.id AND s.school_id = r.school_id
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE r.id = ? AND r.school_id = ?`,
        )
        .get(id, schoolId) as Record<string, unknown>;
      const mapped = mapRestrictionRow(createdRow);

      broadcastSchoolEvent(schoolId, 'restriction_updated', {
        action: 'created',
        studentId: d.studentId,
        restriction: mapped,
      });

      res.status(201).json(mapped);
    },
  );

  router.patch(
    '/student-restrictions/:id',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'bursar', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        isActive: z.boolean().optional(),
        reason: z.string().min(3).max(300).optional(),
        blockPortal: z.boolean().optional(),
        blockGrades: z.boolean().optional(),
        blockLibrary: z.boolean().optional(),
        blockHomework: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid restriction update payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const restrictionId = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM student_restrictions WHERE id = ? AND school_id = ?')
        .get(restrictionId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Student restriction not found'});
        return;
      }

      const d = parsed.data;
      const now = new Date().toISOString();
      const nextActive = d.isActive !== undefined ? d.isActive : Boolean(existing.is_active);
      const nextLiftedAt = d.isActive === false ? now : d.isActive === true ? null : existing.lifted_at;

      db.prepare(
        `UPDATE student_restrictions
         SET is_active = ?, reason = ?, block_portal = ?, block_grades = ?, block_library = ?, block_homework = ?, updated_at = ?, lifted_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        nextActive ? 1 : 0,
        d.reason ? d.reason.trim() : String(existing.reason),
        d.blockPortal !== undefined ? (d.blockPortal ? 1 : 0) : Number(existing.block_portal),
        d.blockGrades !== undefined ? (d.blockGrades ? 1 : 0) : Number(existing.block_grades),
        d.blockLibrary !== undefined ? (d.blockLibrary ? 1 : 0) : Number(existing.block_library),
        d.blockHomework !== undefined ? (d.blockHomework ? 1 : 0) : Number(existing.block_homework),
        now,
        nextLiftedAt,
        restrictionId,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: nextActive ? 'student.restriction_updated' : 'student.restriction_lifted',
        entityType: 'student_restriction',
        entityId: restrictionId,
        details: {studentId: existing.student_id, isActive: nextActive},
      });

      const updatedRow = db
        .prepare(
          `SELECT r.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
           FROM student_restrictions r
           JOIN students s ON r.student_id = s.id AND s.school_id = r.school_id
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE r.id = ? AND r.school_id = ?`,
        )
        .get(restrictionId, schoolId) as Record<string, unknown>;
      const mapped = mapRestrictionRow(updatedRow);

      broadcastSchoolEvent(schoolId, 'restriction_updated', {
        action: nextActive ? 'updated' : 'lifted',
        studentId: String(existing.student_id),
        restriction: mapped,
      });

      res.json(mapped);
    },
  );

  // --- Dedicated School Library: Physical Catalog & Borrowing/Returns ---
  router.get('/library/books', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'library')) return;
    const rows = db
      .prepare('SELECT * FROM library_books WHERE school_id = ? ORDER BY curriculum, level, title')
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    const books: LibraryBook[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      isbn: String(r.isbn),
      title: String(r.title),
      author: String(r.author),
      category: String(r.category) as LibraryBook['category'],
      curriculum: resolveCurriculum(null, r.curriculum),
      level: String(r.level) as SchoolLevel,
      subject: String(r.subject),
      totalCopies: Number(r.total_copies),
      availableCopies: Number(r.available_copies),
      shelfCode: String(r.shelf_code),
      createdAt: String(r.created_at),
    }));
    res.json(books);
  });

  router.post(
    '/library/books',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        isbn: z.string().max(40).default(''),
        title: z.string().min(2).max(160),
        author: z.string().min(2).max(120),
        category: z.enum(['Textbook', 'Past Papers', 'Storybook', 'Reference']),
        curriculum: z.enum(['GES', 'International', 'TVET/Vocational']),
        level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
        subject: z.string().min(2).max(80),
        totalCopies: z.number().int().min(1).max(500),
        shelfCode: z.string().min(1).max(30).default('A1'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid library book payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `lib_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO library_books (id, school_id, isbn, title, author, category, curriculum, level, subject, total_copies, available_copies, shelf_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.isbn.trim(),
        d.title.trim(),
        d.author.trim(),
        d.category,
        d.curriculum,
        d.level,
        d.subject.trim(),
        d.totalCopies,
        d.totalCopies,
        d.shelfCode.trim(),
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'library.book_added',
        entityType: 'library_book',
        entityId: id,
        details: {title: d.title.trim(), curriculum: d.curriculum, totalCopies: d.totalCopies},
      });

      res.status(201).json({
        id,
        schoolId,
        ...d,
        availableCopies: d.totalCopies,
        createdAt: now,
      });
    },
  );

  router.get('/library/loans', requireAuth, (req: AuthenticatedRequest, res) => {
    if (!checkStudentAccess(req, res, db, 'library')) return;
    const rows = db
      .prepare(
        `SELECT l.*, b.title as book_title, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
         FROM library_loans l
         JOIN library_books b ON l.book_id = b.id AND b.school_id = l.school_id
         JOIN students s ON l.student_id = s.id AND s.school_id = l.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE l.school_id = ?
         ORDER BY CASE WHEN l.status = 'borrowed' THEN 0 ELSE 1 END, l.borrowed_at DESC`,
      )
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

    let loans: LibraryLoan[] = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      bookId: String(r.book_id),
      bookTitle: String(r.book_title),
      studentId: String(r.student_id),
      studentName: String(r.student_name),
      studentCode: String(r.student_code),
      className: r.class_name ? String(r.class_name) : 'Unassigned',
      borrowedAt: String(r.borrowed_at),
      dueDate: String(r.due_date),
      returnedAt: r.returned_at ? String(r.returned_at) : null,
      status: String(r.status) as LibraryLoan['status'],
      issuedBy: String(r.issued_by),
    }));

    if (req.auth!.role === 'student' || req.auth!.role === 'parent') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      loans = loans.filter((l) => allowed.has(l.studentId));
    }

    res.json(loans);
  });

  router.post(
    '/library/loans',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        bookId: z.string().min(1),
        studentId: z.string().min(1),
        dueDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid library loan payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const book = db
        .prepare('SELECT * FROM library_books WHERE id = ? AND school_id = ?')
        .get(d.bookId, schoolId) as {id: string; title: string; available_copies: number} | undefined;
      if (!book) {
        res.status(404).json({error: 'Library book not found in this school'});
        return;
      }
      if (book.available_copies <= 0) {
        res.status(409).json({error: 'No copies currently available for loan'});
        return;
      }

      const student = db
        .prepare('SELECT id, first_name, last_name FROM students WHERE id = ? AND school_id = ?')
        .get(d.studentId, schoolId) as {id: string; first_name: string; last_name: string} | undefined;
      if (!student) {
        res.status(404).json({error: 'Student not found in this school'});
        return;
      }

      const activeHolds = getActiveStudentRestrictions(db, schoolId, [d.studentId]).filter(
        (r) => r.blockLibrary || r.blockPortal,
      );
      if (activeHolds.length > 0) {
        res.status(403).json({
          error: `Cannot issue library copy: ${student.first_name} ${student.last_name} has an active hold (${activeHolds[0].reason})`,
          restricted: true,
          restrictions: activeHolds,
        });
        return;
      }

      const id = `loan_${crypto.randomUUID().slice(0, 10)}`;
      const today = new Date().toISOString().slice(0, 10);

      db.transaction(() => {
        db.prepare(
          `UPDATE library_books SET available_copies = available_copies - 1 WHERE id = ? AND school_id = ?`,
        ).run(d.bookId, schoolId);
        db.prepare(
          `INSERT INTO library_loans (id, school_id, book_id, student_id, borrowed_at, due_date, returned_at, status, issued_by)
           VALUES (?, ?, ?, ?, ?, ?, NULL, 'borrowed', ?)`,
        ).run(id, schoolId, d.bookId, d.studentId, today, d.dueDate, req.auth!.fullName);

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'library.loan_issued',
          entityType: 'library_loan',
          entityId: id,
          details: {bookId: d.bookId, bookTitle: book.title, studentId: d.studentId, dueDate: d.dueDate},
        });
      })();

      broadcastSchoolEvent(schoolId, 'library_updated', {action: 'loan_issued', bookId: d.bookId, studentId: d.studentId});
      res.status(201).json({id, bookId: d.bookId, studentId: d.studentId, borrowedAt: today, dueDate: d.dueDate, status: 'borrowed'});
    },
  );

  router.patch(
    '/library/loans/:id/return',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const loanId = String(req.params.id);
      const loan = db
        .prepare(`SELECT * FROM library_loans WHERE id = ? AND school_id = ?`)
        .get(loanId, schoolId) as {id: string; book_id: string; student_id: string; status: string} | undefined;
      if (!loan) {
        res.status(404).json({error: 'Library loan not found'});
        return;
      }
      if (loan.status === 'returned') {
        res.json({ok: true, alreadyReturned: true});
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      db.transaction(() => {
        db.prepare(
          `UPDATE library_loans SET status = 'returned', returned_at = ? WHERE id = ? AND school_id = ?`,
        ).run(today, loanId, schoolId);
        db.prepare(
          `UPDATE library_books SET available_copies = MIN(total_copies, available_copies + 1) WHERE id = ? AND school_id = ?`,
        ).run(loan.book_id, schoolId);
        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'library.loan_returned',
          entityType: 'library_loan',
          entityId: loanId,
          details: {bookId: loan.book_id, studentId: loan.student_id},
        });
      })();

      broadcastSchoolEvent(schoolId, 'library_updated', {action: 'loan_returned', loanId, bookId: loan.book_id});
      res.json({ok: true, returnedAt: today});
    },
  );

  // --- Parent Hub: Attendance Alerts, Cohort, Homework Tracker, Direct Messaging, MoMo Pay, Alerts, Calendar, Newsletters ---
  const verifyStudentScope = (
    req: AuthenticatedRequest,
    res: express.Response,
    studentId: string,
  ): Record<string, unknown> | null => {
    const schoolId = req.auth!.schoolId;
    if ((req.auth!.role === 'parent' || req.auth!.role === 'student') && !req.auth!.linkedStudentIds.includes(studentId)) {
      res.status(403).json({error: 'Not authorized to access this pupil profile'});
      return null;
    }
    const stu = db
      .prepare(
        `SELECT s.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum, c.stream as class_stream, c.teacher_id as class_teacher_id
         FROM students s LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.id = ? AND s.school_id = ?`,
      )
      .get(studentId, schoolId) as Record<string, unknown> | undefined;
    if (!stu) {
      res.status(404).json({error: 'Pupil not found in this school'});
      return null;
    }
    return stu;
  };

  router.get('/parent/attendance', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const rows = db
      .prepare(`SELECT * FROM attendance WHERE school_id = ? AND student_id = ? ORDER BY date DESC`)
      .all(req.auth!.schoolId, studentId) as Array<Record<string, unknown>>;

    const records = rows.map((r) => ({
      id: String(r.id),
      schoolId: String(r.school_id),
      studentId: String(r.student_id),
      classId: String(r.class_id),
      date: String(r.date),
      status: String(r.status),
      note: String(r.note ?? ''),
      recordedBy: String(r.recorded_by),
      version: Number(r.version),
      clientUpdatedAt: String(r.client_updated_at),
      updatedAt: String(r.updated_at),
    }));

    const totalDays = records.length;
    const presentDays = records.filter((r) => r.status === 'present').length;
    const lateDays = records.filter((r) => r.status === 'late').length;
    const absentDays = records.filter((r) => r.status === 'absent').length;
    const excusedDays = records.filter((r) => r.status === 'excused').length;
    const attendanceRate = totalDays > 0 ? Math.round(((presentDays + lateDays) / totalDays) * 100) : 100;

    res.json({
      records,
      summary: {totalDays, presentDays, lateDays, absentDays, excusedDays, attendanceRate},
    });
  });

  router.get('/parent/cohort', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const classId = String(stu.class_id);
    const schoolRow = db.prepare('SELECT curriculum_track FROM schools WHERE id = ?').get(schoolId) as {curriculum_track?: string} | undefined;

    const clsRow = db
      .prepare(
        `SELECT c.*, u.full_name as teacher_name, u.email as teacher_email, u.phone as teacher_phone, u.role as teacher_role, u.id as teacher_uid
         FROM classes c
         LEFT JOIN users u ON c.teacher_id = u.id AND u.school_id = c.school_id
         WHERE c.id = ? AND c.school_id = ?`,
      )
      .get(classId, schoolId) as Record<string, unknown> | undefined;

    const classmateRows = db
      .prepare(
        `SELECT s.id, s.first_name, s.last_name, s.student_code, s.house, s.curriculum_override, c.curriculum as class_curriculum
         FROM students s
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.school_id = ? AND s.class_id = ? AND s.status = 'active'
         ORDER BY s.last_name, s.first_name`,
      )
      .all(schoolId, classId) as Array<Record<string, unknown>>;

    const annRows = db
      .prepare(
        `SELECT a.*, c.name as class_name FROM announcements a
         LEFT JOIN classes c ON a.class_id = c.id AND c.school_id = a.school_id
         WHERE a.school_id = ? AND a.scope = 'class' AND a.class_id = ?
         ORDER BY a.pinned DESC, a.published_at DESC`,
      )
      .all(schoolId, classId) as Array<Record<string, unknown>>;

    const slots = db
      .prepare(`SELECT DISTINCT subject FROM timetable_slots WHERE school_id = ? AND class_id = ?`)
      .all(schoolId, classId) as Array<{subject: string}>;

    res.json({
      classInfo: clsRow
        ? {
            id: String(clsRow.id),
            schoolId: String(clsRow.school_id),
            name: String(clsRow.name),
            level: String(clsRow.level),
            curriculum: String(clsRow.curriculum),
            stream: String(clsRow.stream),
            teacherId: clsRow.teacher_id ? String(clsRow.teacher_id) : null,
            teacherName: clsRow.teacher_name ? String(clsRow.teacher_name) : undefined,
            academicYear: String(clsRow.academic_year),
            studentCount: classmateRows.length,
          }
        : null,
      homeroomTeacher:
        clsRow && clsRow.teacher_uid
          ? {
              id: String(clsRow.teacher_uid),
              fullName: String(clsRow.teacher_name),
              role: String(clsRow.teacher_role ?? 'teacher'),
              email: String(clsRow.teacher_email ?? ''),
              phone: String(clsRow.teacher_phone ?? ''),
              isHomeroom: true,
              subjects: slots.map((s) => s.subject),
            }
          : null,
      classmates: classmateRows.map((r) => ({
        id: String(r.id),
        firstName: String(r.first_name),
        lastName: String(r.last_name),
        studentCode: String(r.student_code),
        house: String(r.house),
        curriculum: resolveCurriculum(r.curriculum_override, r.class_curriculum, schoolRow?.curriculum_track),
      })),
      classAnnouncements: annRows.map((a) => ({
        id: String(a.id),
        schoolId: String(a.school_id),
        scope: String(a.scope),
        classId: a.class_id ? String(a.class_id) : null,
        className: a.class_name ? String(a.class_name) : null,
        title: String(a.title),
        category: String(a.category),
        body: String(a.body),
        authorName: String(a.author_name),
        authorRole: String(a.author_role),
        publishedAt: String(a.published_at),
        pinned: Boolean(a.pinned),
      })),
    });
  });

  router.get('/parent/homework', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    if (!checkStudentAccess(req, res, db, 'homework', studentId)) return;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const today = new Date().toISOString().slice(0, 10);
    const rows = db
      .prepare(
        `SELECT h.*, c.name as class_name, hs.status as sub_status, hs.submitted_at, hs.note as sub_note
         FROM homework_assignments h
         LEFT JOIN classes c ON h.class_id = c.id AND c.school_id = h.school_id
         LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.school_id = h.school_id AND hs.student_id = ?
         WHERE h.school_id = ? AND h.class_id = ?
         ORDER BY h.due_date ASC`,
      )
      .all(studentId, schoolId, String(stu.class_id)) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => {
        const dueDate = String(r.due_date);
        const subStatus = r.sub_status ? String(r.sub_status) : null;
        const computedStatus = subStatus
          ? subStatus === 'graded'
            ? 'graded'
            : 'submitted'
          : dueDate < today
            ? 'late'
            : 'due';
        const submittedAt = r.submitted_at ? String(r.submitted_at) : null;
        return {
          id: String(r.id),
          schoolId: String(r.school_id),
          classId: String(r.class_id),
          className: String(r.class_name ?? stu.class_name ?? 'Class'),
          subject: String(r.subject),
          title: String(r.title),
          instructions: String(r.instructions),
          dueDate,
          createdBy: String(r.created_by),
          createdAt: String(r.created_at),
          submissionStatus: computedStatus,
          submittedAt,
          submissionNote: String(r.sub_note ?? ''),
          submittedLate: Boolean(submittedAt && submittedAt.slice(0, 10) > dueDate),
        };
      }),
    );
  });

  router.post('/parent/homework/:homeworkId/submit', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      note: z.string().max(400).optional(),
      attachmentUrl: z.string().max(400).optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid homework submission payload'});
      return;
    }
    const homeworkId = String(req.params.homeworkId);
    const {studentId, note, attachmentUrl} = parsed.data;
    if (!checkStudentAccess(req, res, db, 'homework', studentId)) return;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const hw = db
      .prepare('SELECT id FROM homework_assignments WHERE id = ? AND school_id = ?')
      .get(homeworkId, schoolId);
    if (!hw) {
      res.status(404).json({error: 'Homework assignment not found'});
      return;
    }

    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT id FROM homework_submissions WHERE school_id = ? AND homework_id = ? AND student_id = ?')
      .get(schoolId, homeworkId, studentId) as {id: string} | undefined;

    if (existing) {
      db.prepare(`UPDATE homework_submissions SET status = 'submitted', note = ?, attachment_url = ?, submitted_at = ?, updated_at = ? WHERE id = ?`).run(
        note ?? '',
        attachmentUrl ?? '',
        now,
        now,
        existing.id,
      );
    } else {
      db.prepare(
        `INSERT INTO homework_submissions (id, school_id, homework_id, student_id, status, note, attachment_url, submitted_at, updated_at)
         VALUES (?, ?, ?, ?, 'submitted', ?, ?, ?, ?)`,
      ).run(`hwsub_${crypto.randomUUID().slice(0, 8)}`, schoolId, homeworkId, studentId, note ?? '', attachmentUrl ?? '', now, now);
    }

    res.json({ok: true, status: 'submitted', submittedAt: now});
  });

  router.get('/parent/teachers', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    let classId = '';
    let homeroomTeacherId: string | null = null;
    if (studentId) {
      const stu = verifyStudentScope(req, res, studentId);
      if (!stu) return;
      classId = String(stu.class_id);
      homeroomTeacherId = stu.class_teacher_id ? String(stu.class_teacher_id) : null;
    }

    const users = db
      .prepare(
        `SELECT id, full_name, role, email, phone, assigned_class_ids_json
         FROM users
         WHERE school_id = ? AND role IN ('teacher', 'head_principal', 'proprietor', 'school_owner')
         ORDER BY CASE role WHEN 'teacher' THEN 1 WHEN 'head_principal' THEN 2 ELSE 3 END, full_name`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const slots = classId
      ? (db.prepare('SELECT DISTINCT subject, teacher_name FROM timetable_slots WHERE school_id = ? AND class_id = ?').all(schoolId, classId) as Array<{
          subject: string;
          teacher_name: string;
        }>)
      : [];

    res.json(
      users.map((u) => {
        const assigned = JSON.parse(String(u.assigned_class_ids_json)) as string[];
        const fullName = String(u.full_name);
        const subjects = slots.filter((s) => s.teacher_name === fullName).map((s) => s.subject);
        return {
          id: String(u.id),
          fullName,
          role: String(u.role) as UserRole,
          email: String(u.email),
          phone: String(u.phone),
          isHomeroom: homeroomTeacherId === String(u.id) || (classId !== '' && assigned.includes(classId) && u.role === 'teacher'),
          subjects,
        };
      }),
    );
  });

  router.get('/parent/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : '';
    if (studentId) {
      const stu = verifyStudentScope(req, res, studentId);
      if (!stu) return;
    }

    let rows = db
      .prepare(
        `SELECT m.*, s.first_name || ' ' || s.last_name as student_name, t.full_name as teacher_name
         FROM parent_messages m
         JOIN students s ON m.student_id = s.id AND s.school_id = m.school_id
         LEFT JOIN users t ON m.teacher_user_id = t.id AND t.school_id = m.school_id
         WHERE m.school_id = ? ${studentId ? 'AND m.student_id = ?' : ''}
         ORDER BY m.created_at ASC`,
      )
      .all(...(studentId ? [schoolId, studentId] : [schoolId])) as Array<Record<string, unknown>>;

    if (req.auth!.role === 'parent') {
      const allowed = new Set(req.auth!.linkedStudentIds);
      rows = rows.filter((r) => allowed.has(String(r.student_id)));
    }

    res.json(
      rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        studentId: String(r.student_id),
        studentName: r.student_name ? String(r.student_name) : undefined,
        parentUserId: String(r.parent_user_id),
        teacherUserId: String(r.teacher_user_id),
        teacherName: r.teacher_name ? String(r.teacher_name) : undefined,
        senderId: String(r.sender_id),
        senderName: String(r.sender_name),
        senderRole: String(r.sender_role) as UserRole,
        subject: String(r.subject),
        body: String(r.body),
        isRead: Boolean(r.is_read),
        createdAt: String(r.created_at),
      })),
    );
  });

  router.post('/parent/messages', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      teacherUserId: z.string().min(1),
      subject: z.string().min(2).max(120),
      body: z.string().min(2).max(1500),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid message payload', issues: parsed.error.issues});
      return;
    }
    const {studentId, teacherUserId, subject, body} = parsed.data;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const teacher = db
      .prepare('SELECT id, full_name FROM users WHERE id = ? AND school_id = ?')
      .get(teacherUserId, schoolId) as {id: string; full_name: string} | undefined;
    if (!teacher) {
      res.status(404).json({error: 'Teacher / staff recipient not found'});
      return;
    }

    const parentRow =
      req.auth!.role === 'parent'
        ? {id: req.auth!.id}
        : ((db
            .prepare(`SELECT id FROM users WHERE school_id = ? AND role = 'parent' AND linked_student_ids_json LIKE ? LIMIT 1`)
            .get(schoolId, `%${studentId}%`) as {id: string} | undefined) ?? {id: req.auth!.id});

    const id = `msg_${crypto.randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO parent_messages (id, school_id, student_id, parent_user_id, teacher_user_id, sender_id, sender_name, sender_role, subject, body, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    ).run(id, schoolId, studentId, parentRow.id, teacherUserId, req.auth!.id, req.auth!.fullName, req.auth!.role, subject.trim(), body.trim(), now);

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'parent.message_sent',
      entityType: 'parent_message',
      entityId: id,
      details: {studentId, teacherUserId, subject: subject.trim()},
    });

    res.status(201).json({
      id,
      schoolId,
      studentId,
      parentUserId: parentRow.id,
      teacherUserId,
      teacherName: teacher.full_name,
      senderId: req.auth!.id,
      senderName: req.auth!.fullName,
      senderRole: req.auth!.role,
      subject: subject.trim(),
      body: body.trim(),
      isRead: false,
      createdAt: now,
    });
  });

  router.get('/parent/payments', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const invoices = db
      .prepare(
        `SELECT i.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
         FROM fee_invoices i
         JOIN students s ON i.student_id = s.id AND s.school_id = i.school_id
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE i.school_id = ? AND i.student_id = ?
         ORDER BY i.updated_at DESC`,
      )
      .all(schoolId, studentId) as Array<Record<string, unknown>>;

    const feeStructure = db
      .prepare('SELECT * FROM fee_structures WHERE school_id = ? AND level = ? ORDER BY term DESC LIMIT 1')
      .get(schoolId, String(stu.class_level ?? 'Primary')) as Record<string, unknown> | undefined;

    const transactions = db
      .prepare(
        `SELECT * FROM momo_transactions WHERE school_id = ? AND matched_student_id = ? ORDER BY received_at DESC`,
      )
      .all(schoolId, studentId) as Array<Record<string, unknown>>;

    res.json({
      invoices: invoices.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        studentId: String(r.student_id),
        studentName: String(r.student_name),
        studentCode: String(r.student_code),
        className: String(r.class_name ?? 'Class'),
        term: String(r.term),
        academicYear: String(r.academic_year),
        momoRef: String(r.momo_ref),
        amountDueGhs: Number(r.amount_due_ghs),
        amountPaidGhs: Number(r.amount_paid_ghs),
        balanceGhs: Number(r.balance_ghs),
        status: String(r.status),
        updatedAt: String(r.updated_at),
      })),
      feeStructure: feeStructure
        ? {
            id: String(feeStructure.id),
            schoolId: String(feeStructure.school_id),
            level: String(feeStructure.level),
            term: String(feeStructure.term),
            academicYear: String(feeStructure.academic_year),
            tuitionGhs: Number(feeStructure.tuition_ghs),
            ptaGhs: Number(feeStructure.pta_ghs),
            feedingGhs: Number(feeStructure.feeding_ghs),
            ictLabGhs: Number(feeStructure.ict_lab_ghs),
            totalGhs: Number(feeStructure.total_ghs),
          }
        : null,
      transactions: transactions.map((t) => ({
        id: String(t.id),
        schoolId: String(t.school_id),
        provider: String(t.provider),
        externalTxId: String(t.external_tx_id),
        momoRef: String(t.momo_ref),
        payerPhone: String(t.payer_phone),
        amountGhs: Number(t.amount_ghs),
        matchedStudentId: t.matched_student_id ? String(t.matched_student_id) : null,
        matchedInvoiceId: t.matched_invoice_id ? String(t.matched_invoice_id) : null,
        matchStatus: String(t.match_status),
        notes: String(t.notes),
        receivedAt: String(t.received_at),
      })),
    });
  });

  router.post('/parent/pay-momo', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      provider: z.enum(['MTN MoMo', 'Telecel Cash', 'AT Money', 'Bank Transfer']),
      payerPhone: z.string().min(4).max(40).optional().default(''),
      bankTransferRef: z.string().min(3).max(60).optional(),
      amountGhs: z.number().positive().max(100000),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid online payment payload', issues: parsed.error.issues});
      return;
    }
    const {studentId, provider, payerPhone, bankTransferRef, amountGhs} = parsed.data;
    if (provider !== 'Bank Transfer' && payerPhone.trim().length < 8) {
      res.status(400).json({error: 'Valid Mobile Money wallet phone number is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const schoolBank = db
      .prepare('SELECT bank_name, bank_account_name, bank_account_number, bank_branch FROM schools WHERE id = ?')
      .get(schoolId) as
      | {bank_name: string; bank_account_name: string; bank_account_number: string; bank_branch: string}
      | undefined;

    if (provider === 'Bank Transfer' && (!schoolBank || !String(schoolBank.bank_account_number ?? '').trim())) {
      res.status(400).json({
        error: 'This school has not configured a receiving bank account yet. Please pay via Mobile Money or contact the Bursar.',
      });
      return;
    }

    const inv = db
      .prepare('SELECT momo_ref FROM fee_invoices WHERE school_id = ? AND student_id = ? ORDER BY updated_at DESC LIMIT 1')
      .get(schoolId, studentId) as {momo_ref: string} | undefined;
    const momoRef = inv?.momo_ref ?? String(stu.momo_ref);
    const externalTxId =
      provider === 'Bank Transfer'
        ? (bankTransferRef?.trim().toUpperCase() || `BNK-${crypto.randomUUID().slice(0, 8).toUpperCase()}`)
        : `${provider.slice(0, 3).toUpperCase()}-WEB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;

    const effectiveContact = payerPhone.trim() || req.auth!.phone || 'Bank Depositor';
    const paymentNotes =
      provider === 'Bank Transfer' && schoolBank
        ? `Deposited to ${schoolBank.bank_name} (${schoolBank.bank_account_number})`
        : undefined;

    withIdempotency(db, req, res, 'POST:/api/parent/pay-momo', () => {
      const result = reconcileMomoPayment(
        db,
        schoolId,
        {id: req.auth!.id, name: req.auth!.fullName, role: req.auth!.role},
        {
          provider,
          externalTxId,
          momoRef,
          payerPhone: effectiveContact,
          payerName: req.auth!.fullName,
          amountGhs,
          notes: paymentNotes,
        },
      );
      return {
        status: 200,
        body: {
          ...result,
          externalTxId,
          momoRef,
          ...(provider === 'Bank Transfer' && schoolBank
            ? {
                bankAccount: {
                  bankName: schoolBank.bank_name,
                  bankAccountName: schoolBank.bank_account_name,
                  bankAccountNumber: schoolBank.bank_account_number,
                  bankBranch: schoolBank.bank_branch,
                },
              }
            : {}),
        },
      };
    });
  });

  router.get('/parent/alerts', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const userId = req.auth!.id;
    let prefRow = db
      .prepare('SELECT * FROM parent_alert_preferences WHERE school_id = ? AND user_id = ? AND student_id = ?')
      .get(schoolId, userId, studentId) as Record<string, unknown> | undefined;

    if (!prefRow) {
      const id = `pref_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT OR IGNORE INTO parent_alert_preferences (id, school_id, user_id, student_id, grade_drops, absence_lateness, missed_homework, behavior_notes, fee_reminders, grade_threshold, channel_push, channel_email, channel_sms, channel_whatsapp, channel_in_app, digest_mode, digest_time, digest_day, quiet_hours_enabled, updated_at)
         VALUES (?, ?, ?, ?, 1, 1, 1, 1, 1, 60, 1, 1, 1, 1, 1, 'instant', '17:30', 'Friday', 1, ?)`,
      ).run(id, schoolId, userId, studentId, now);
      prefRow = db
        .prepare('SELECT * FROM parent_alert_preferences WHERE school_id = ? AND user_id = ? AND student_id = ?')
        .get(schoolId, userId, studentId) as Record<string, unknown>;
    }

    const preferences = {
      id: String(prefRow.id),
      schoolId: String(prefRow.school_id),
      userId: String(prefRow.user_id),
      studentId: String(prefRow.student_id),
      gradeDrops: Boolean(prefRow.grade_drops),
      absenceLateness: Boolean(prefRow.absence_lateness),
      missedHomework: Boolean(prefRow.missed_homework),
      behaviorNotes: Boolean(prefRow.behavior_notes),
      feeReminders: Boolean(prefRow.fee_reminders),
      gradeThreshold: Number(prefRow.grade_threshold),
      channelPush: prefRow.channel_push === undefined ? true : Boolean(prefRow.channel_push),
      channelEmail: prefRow.channel_email === undefined ? true : Boolean(prefRow.channel_email),
      channelSms: Boolean(prefRow.channel_sms),
      channelWhatsapp: Boolean(prefRow.channel_whatsapp),
      channelInApp: Boolean(prefRow.channel_in_app),
      digestMode: (prefRow.digest_mode ? String(prefRow.digest_mode) : 'instant') as 'instant' | 'daily' | 'weekly',
      digestTime: prefRow.digest_time ? String(prefRow.digest_time) : '17:30',
      digestDay: prefRow.digest_day ? String(prefRow.digest_day) : 'Friday',
      quietHoursEnabled: prefRow.quiet_hours_enabled === undefined ? true : Boolean(prefRow.quiet_hours_enabled),
      updatedAt: String(prefRow.updated_at),
    };

    const alerts: Array<{
      id: string;
      type: 'grade' | 'attendance' | 'homework' | 'behavior' | 'fee';
      severity: 'info' | 'warning' | 'critical';
      title: string;
      detail: string;
      date: string;
      enabled: boolean;
    }> = [];

    // 1. Attendance absence/lateness alerts
    const attAlerts = db
      .prepare(`SELECT * FROM attendance WHERE school_id = ? AND student_id = ? AND status IN ('absent', 'late') ORDER BY date DESC LIMIT 10`)
      .all(schoolId, studentId) as Array<Record<string, unknown>>;
    for (const a of attAlerts) {
      alerts.push({
        id: `al_att_${a.id}`,
        type: 'attendance',
        severity: a.status === 'absent' ? 'critical' : 'warning',
        title: a.status === 'absent' ? `Absence recorded on ${a.date}` : `Late arrival on ${a.date}`,
        detail: String(a.note || `Marked ${a.status} by ${a.recorded_by}`),
        date: String(a.date),
        enabled: preferences.absenceLateness,
      });
    }

    // 2. Grade threshold alerts
    const lowGrades = db
      .prepare(`SELECT * FROM grades WHERE school_id = ? AND student_id = ? AND total_score < ? ORDER BY updated_at DESC`)
      .all(schoolId, studentId, preferences.gradeThreshold) as Array<Record<string, unknown>>;
    for (const g of lowGrades) {
      alerts.push({
        id: `al_grd_${g.id}`,
        type: 'grade',
        severity: 'warning',
        title: `${g.subject} score (${Number(g.total_score).toFixed(1)}%) below ${preferences.gradeThreshold}% target`,
        detail: `${g.term}: Grade ${g.grade_letter} (${g.grade_remark}). ${g.teacher_remark || ''}`.trim(),
        date: String(g.updated_at).slice(0, 10),
        enabled: preferences.gradeDrops,
      });
    }

    // 3. Missed/late homework alerts
    const today = new Date().toISOString().slice(0, 10);
    const missedHw = db
      .prepare(
        `SELECT h.* FROM homework_assignments h
         LEFT JOIN homework_submissions hs ON hs.homework_id = h.id AND hs.school_id = h.school_id AND hs.student_id = ?
         WHERE h.school_id = ? AND h.class_id = ? AND h.due_date < ? AND hs.id IS NULL
         ORDER BY h.due_date DESC`,
      )
      .all(studentId, schoolId, String(stu.class_id), today) as Array<Record<string, unknown>>;
    for (const h of missedHw) {
      alerts.push({
        id: `al_hw_${h.id}`,
        type: 'homework',
        severity: 'warning',
        title: `Overdue Homework: ${h.title}`,
        detail: `${h.subject} · Due ${h.due_date} · Assigned by ${h.created_by}`,
        date: String(h.due_date),
        enabled: preferences.missedHomework,
      });
    }

    // 4. Behavior & pastoral notes
    const behRows = db
      .prepare(`SELECT * FROM behavior_notes WHERE school_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 10`)
      .all(schoolId, studentId) as Array<Record<string, unknown>>;
    const behaviorNotes = behRows.map((b) => ({
      id: String(b.id),
      schoolId: String(b.school_id),
      studentId: String(b.student_id),
      category: String(b.category) as 'commendation' | 'behavior' | 'academic' | 'pastoral',
      title: String(b.title),
      note: String(b.note),
      recordedBy: String(b.recorded_by),
      createdAt: String(b.created_at),
    }));
    for (const b of behaviorNotes) {
      alerts.push({
        id: `al_beh_${b.id}`,
        type: 'behavior',
        severity: b.category === 'behavior' ? 'warning' : 'info',
        title: b.title,
        detail: `${b.note} — ${b.recordedBy}`,
        date: b.createdAt.slice(0, 10),
        enabled: preferences.behaviorNotes,
      });
    }

    // 5. Outstanding fee alert
    const inv = db
      .prepare(`SELECT * FROM fee_invoices WHERE school_id = ? AND student_id = ? AND balance_ghs > 0 LIMIT 1`)
      .get(schoolId, studentId) as Record<string, unknown> | undefined;
    if (inv) {
      alerts.push({
        id: `al_fee_${inv.id}`,
        type: 'fee',
        severity: 'warning',
        title: `Outstanding ${inv.term} Balance: GHS ${Number(inv.balance_ghs).toFixed(2)}`,
        detail: `Use MoMo Reference ${inv.momo_ref} for instant reconciliation.`,
        date: String(inv.updated_at).slice(0, 10),
        enabled: preferences.feeReminders,
      });
    }

    // 6. Automated Bursar Fee Reminders sent to this guardian/student
    const bursaryReminders = db
      .prepare(
        `SELECT id, subject, message, amount_ghs, created_at
         FROM bursary_communications
         WHERE school_id = ? AND channel_type = 'parent_fee_reminder' AND target_id = ?
         ORDER BY created_at DESC LIMIT 8`,
      )
      .all(schoolId, studentId) as Array<Record<string, unknown>>;
    for (const rem of bursaryReminders) {
      alerts.push({
        id: `al_brem_${rem.id}`,
        type: 'fee',
        severity: 'warning',
        title: String(rem.subject),
        detail: String(rem.message),
        date: String(rem.created_at).slice(0, 10),
        enabled: preferences.feeReminders,
      });
    }

    res.json({preferences, alerts, behaviorNotes});
  });

  router.put('/parent/alerts/preferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      gradeDrops: z.boolean(),
      absenceLateness: z.boolean(),
      missedHomework: z.boolean(),
      behaviorNotes: z.boolean(),
      feeReminders: z.boolean(),
      gradeThreshold: z.number().int().min(30).max(95),
      channelPush: z.boolean().optional().default(true),
      channelEmail: z.boolean().optional().default(true),
      channelSms: z.boolean(),
      channelWhatsapp: z.boolean(),
      channelInApp: z.boolean(),
      digestMode: z.enum(['instant', 'daily', 'weekly']).optional().default('instant'),
      digestTime: z.string().regex(/^\d{2}:\d{2}$/).optional().default('17:30'),
      digestDay: z.string().min(3).max(15).optional().default('Friday'),
      quietHoursEnabled: z.boolean().optional().default(true),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid alert preferences', issues: parsed.error.issues});
      return;
    }
    const d = parsed.data;
    const stu = verifyStudentScope(req, res, d.studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const userId = req.auth!.id;
    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT id FROM parent_alert_preferences WHERE school_id = ? AND user_id = ? AND student_id = ?')
      .get(schoolId, userId, d.studentId) as {id: string} | undefined;

    if (existing) {
      db.prepare(
        `UPDATE parent_alert_preferences
         SET grade_drops = ?, absence_lateness = ?, missed_homework = ?, behavior_notes = ?, fee_reminders = ?, grade_threshold = ?,
             channel_push = ?, channel_email = ?, channel_sms = ?, channel_whatsapp = ?, channel_in_app = ?,
             digest_mode = ?, digest_time = ?, digest_day = ?, quiet_hours_enabled = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        d.gradeDrops ? 1 : 0,
        d.absenceLateness ? 1 : 0,
        d.missedHomework ? 1 : 0,
        d.behaviorNotes ? 1 : 0,
        d.feeReminders ? 1 : 0,
        d.gradeThreshold,
        d.channelPush ? 1 : 0,
        d.channelEmail ? 1 : 0,
        d.channelSms ? 1 : 0,
        d.channelWhatsapp ? 1 : 0,
        d.channelInApp ? 1 : 0,
        d.digestMode,
        d.digestTime,
        d.digestDay,
        d.quietHoursEnabled ? 1 : 0,
        now,
        existing.id,
      );
    } else {
      db.prepare(
        `INSERT INTO parent_alert_preferences (id, school_id, user_id, student_id, grade_drops, absence_lateness, missed_homework, behavior_notes, fee_reminders, grade_threshold, channel_push, channel_email, channel_sms, channel_whatsapp, channel_in_app, digest_mode, digest_time, digest_day, quiet_hours_enabled, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `pref_${crypto.randomUUID().slice(0, 8)}`,
        schoolId,
        userId,
        d.studentId,
        d.gradeDrops ? 1 : 0,
        d.absenceLateness ? 1 : 0,
        d.missedHomework ? 1 : 0,
        d.behaviorNotes ? 1 : 0,
        d.feeReminders ? 1 : 0,
        d.gradeThreshold,
        d.channelPush ? 1 : 0,
        d.channelEmail ? 1 : 0,
        d.channelSms ? 1 : 0,
        d.channelWhatsapp ? 1 : 0,
        d.channelInApp ? 1 : 0,
        d.digestMode,
        d.digestTime,
        d.digestDay,
        d.quietHoursEnabled ? 1 : 0,
        now,
      );
    }

    res.json({ok: true, updatedAt: now});
  });

  router.post(
    '/behavior-notes',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        studentId: z.string().min(1),
        category: z.enum(['commendation', 'behavior', 'academic', 'pastoral']),
        title: z.string().min(3).max(120),
        note: z.string().min(3).max(600),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid behavior note payload'});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(d.studentId, schoolId);
      if (!stu) {
        res.status(404).json({error: 'Pupil not found'});
        return;
      }
      const id = `beh_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO behavior_notes (id, school_id, student_id, category, title, note, recorded_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, schoolId, d.studentId, d.category, d.title.trim(), d.note.trim(), req.auth!.fullName, now);
      res.status(201).json({id, schoolId, ...d, recordedBy: req.auth!.fullName, createdAt: now});
    },
  );

  router.get('/calendar', requireAuth, (req: AuthenticatedRequest, res) => {
    const rows = db
      .prepare(`SELECT * FROM school_calendar_events WHERE school_id = ? ORDER BY start_date ASC`)
      .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
    res.json(
      rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        title: String(r.title),
        eventType: String(r.event_type),
        startDate: String(r.start_date),
        endDate: String(r.end_date),
        description: String(r.description),
        level: String(r.level),
        createdAt: String(r.created_at),
      })),
    );
  });

  router.post(
    '/calendar',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(140),
        eventType: z.enum(['holiday', 'exam', 'pta', 'sports', 'term_date']),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        description: z.string().min(3).max(500),
        level: z.string().min(2).max(60).default('All School'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid calendar event'});
        return;
      }
      const d = parsed.data;
      const id = `cal_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO school_calendar_events (id, school_id, title, event_type, start_date, end_date, description, level, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, req.auth!.schoolId, d.title.trim(), d.eventType, d.startDate, d.endDate, d.description.trim(), d.level.trim(), now);
      res.status(201).json({id, schoolId: req.auth!.schoolId, ...d, createdAt: now});
    },
  );

  router.get('/announcements', requireAuth, (req: AuthenticatedRequest, res) => {
    const scope = typeof req.query.scope === 'string' ? req.query.scope : '';
    const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
    const rows = db
      .prepare(
        `SELECT a.*, c.name as class_name
         FROM announcements a
         LEFT JOIN classes c ON a.class_id = c.id AND c.school_id = a.school_id
         WHERE a.school_id = ?
         ${scope ? 'AND a.scope = ?' : ''}
         ${classId ? 'AND a.class_id = ?' : ''}
         ORDER BY a.pinned DESC, a.published_at DESC`,
      )
      .all(
        ...[req.auth!.schoolId, ...(scope ? [scope] : []), ...(classId ? [classId] : [])],
      ) as Array<Record<string, unknown>>;

    res.json(
      rows.map((a) => ({
        id: String(a.id),
        schoolId: String(a.school_id),
        scope: String(a.scope),
        classId: a.class_id ? String(a.class_id) : null,
        className: a.class_name ? String(a.class_name) : null,
        title: String(a.title),
        category: String(a.category),
        body: String(a.body),
        authorName: String(a.author_name),
        authorRole: String(a.author_role) as UserRole,
        publishedAt: String(a.published_at),
        pinned: Boolean(a.pinned),
      })),
    );
  });

  router.post(
    '/announcements',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'bursar', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        scope: z.enum(['school', 'class']).default('school'),
        classId: z.string().nullable().optional(),
        title: z.string().min(3).max(160),
        category: z.enum(['Newsletter', 'Urgent', 'PTA', 'Academic', 'Class Update']).default('Newsletter'),
        body: z.string().min(5).max(3000),
        pinned: z.boolean().default(false),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid announcement payload'});
        return;
      }
      const d = parsed.data;
      const id = `ann_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO announcements (id, school_id, scope, class_id, title, category, body, author_name, author_role, published_at, pinned)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        req.auth!.schoolId,
        d.scope,
        d.scope === 'class' ? d.classId ?? null : null,
        d.title.trim(),
        d.category,
        d.body.trim(),
        req.auth!.fullName,
        req.auth!.role,
        now,
        d.pinned ? 1 : 0,
      );
      res.status(201).json({
        id,
        schoolId: req.auth!.schoolId,
        scope: d.scope,
        classId: d.scope === 'class' ? d.classId ?? null : null,
        title: d.title.trim(),
        category: d.category,
        body: d.body.trim(),
        authorName: req.auth!.fullName,
        authorRole: req.auth!.role,
        publishedAt: now,
        pinned: d.pinned,
      });
    },
  );

  // --- Parent Hub v2: Progress Trends, Clubs/Projects, Conferences, Permission Slips & Documents Vault ---
  router.get('/parent/progress-trends', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    if (!checkStudentAccess(req, res, db, 'grades', studentId)) return;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const rows = db
      .prepare(
        `SELECT * FROM grades WHERE school_id = ? AND student_id = ?
         ORDER BY academic_year ASC, term ASC, subject ASC`,
      )
      .all(req.auth!.schoolId, studentId) as Array<Record<string, unknown>>;

    const termMap = new Map<string, {term: string; academicYear: string; rows: Array<Record<string, unknown>>}>();
    const subjectSet = new Set<string>();

    for (const r of rows) {
      const term = String(r.term);
      const academicYear = String(r.academic_year);
      const termKey = `${academicYear} · ${term}`;
      subjectSet.add(String(r.subject));
      const existing = termMap.get(termKey);
      if (existing) {
        existing.rows.push(r);
      } else {
        termMap.set(termKey, {term, academicYear, rows: [r]});
      }
    }

    const orderedEntries = Array.from(termMap.entries()).sort((a, b) => {
      const yearCmp = a[1].academicYear.localeCompare(b[1].academicYear);
      if (yearCmp !== 0) return yearCmp;
      return a[1].term.localeCompare(b[1].term);
    });

    const terms: Array<{
      termKey: string;
      term: string;
      academicYear: string;
      averageScore: number;
      deltaFromPrev: number | null;
      subjectCount: number;
      highestSubject: string | null;
      lowestSubject: string | null;
      subjects: Array<{subject: string; totalScore: number; gradeLetter: string; gradeRemark: string}>;
    }> = [];

    for (let i = 0; i < orderedEntries.length; i++) {
      const [termKey, group] = orderedEntries[i];
      const subjects = group.rows.map((r) => ({
        subject: String(r.subject),
        totalScore: Number(r.total_score),
        gradeLetter: String(r.grade_letter),
        gradeRemark: String(r.grade_remark),
      }));
      const avg =
        subjects.length > 0
          ? Math.round((subjects.reduce((acc, s) => acc + s.totalScore, 0) / subjects.length) * 10) / 10
          : 0;
      const sorted = [...subjects].sort((x, y) => y.totalScore - x.totalScore);
      const prevAvg = i > 0 ? terms[i - 1].averageScore : null;
      const deltaFromPrev = prevAvg !== null ? Math.round((avg - prevAvg) * 10) / 10 : null;
      terms.push({
        termKey,
        term: group.term,
        academicYear: group.academicYear,
        averageScore: avg,
        deltaFromPrev,
        subjectCount: subjects.length,
        highestSubject: sorted[0]?.subject ?? null,
        lowestSubject: sorted[sorted.length - 1]?.subject ?? null,
        subjects,
      });
    }

    const latestTerm = terms[terms.length - 1] ?? null;
    const prevTerm = terms.length > 1 ? terms[terms.length - 2] : null;
    const overallDelta =
      latestTerm && prevTerm ? Math.round((latestTerm.averageScore - prevTerm.averageScore) * 10) / 10 : null;

    const subjectsList = Array.from(subjectSet).sort();
    const subjectDeltas = subjectsList.map((subj) => {
      const latestMatch = latestTerm?.subjects.find((s) => s.subject === subj);
      const prevMatch = prevTerm?.subjects.find((s) => s.subject === subj);
      const latestScore = latestMatch?.totalScore ?? 0;
      const previousScore = prevMatch ? prevMatch.totalScore : null;
      const delta = previousScore !== null && latestMatch ? Math.round((latestScore - previousScore) * 10) / 10 : null;
      return {
        subject: subj,
        latestScore,
        previousScore,
        delta,
        latestGrade: latestMatch?.gradeLetter ?? '-',
      };
    });

    res.json({
      terms,
      overallDelta,
      latestAverage: latestTerm?.averageScore ?? 0,
      subjects: subjectsList,
      subjectDeltas,
    });
  });

  router.get('/parent/activities', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT a.*,
          (SELECT COUNT(*) FROM extracurricular_signups es WHERE es.school_id = a.school_id AND es.activity_id = a.id AND es.status = 'enrolled') as enrolled_count,
          my.status as my_status,
          my.project_role as my_role,
          my.guardian_note as my_note,
          my.updated_at as my_updated_at
         FROM extracurricular_activities a
         LEFT JOIN extracurricular_signups my ON my.school_id = a.school_id AND my.activity_id = a.id AND my.student_id = ?
         WHERE a.school_id = ?
         ORDER BY CASE WHEN my.status = 'enrolled' THEN 0 ELSE 1 END, a.kind, a.title`,
      )
      .all(studentId, schoolId) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        title: String(r.title),
        kind: String(r.kind),
        category: String(r.category),
        description: String(r.description),
        mentorName: String(r.mentor_name),
        scheduleText: String(r.schedule_text),
        location: String(r.location),
        levelScope: String(r.level_scope),
        capacity: Number(r.capacity),
        enrolledCount: Number(r.enrolled_count ?? 0),
        term: String(r.term),
        signupStatus: r.my_status ? String(r.my_status) : 'none',
        projectRole: r.my_role ? String(r.my_role) : 'Participant',
        guardianNote: r.my_note ? String(r.my_note) : '',
        signedUpAt: r.my_updated_at ? String(r.my_updated_at) : null,
      })),
    );
  });

  router.post('/parent/activities/:activityId/signup', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      projectRole: z.string().min(2).max(80).default('Participant'),
      guardianNote: z.string().max(300).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid activity signup payload'});
      return;
    }
    const activityId = String(req.params.activityId);
    const {studentId, projectRole, guardianNote} = parsed.data;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const act = db
      .prepare('SELECT * FROM extracurricular_activities WHERE id = ? AND school_id = ?')
      .get(activityId, schoolId) as Record<string, unknown> | undefined;
    if (!act) {
      res.status(404).json({error: 'Activity or project not found'});
      return;
    }

    const existing = db
      .prepare('SELECT id, status FROM extracurricular_signups WHERE school_id = ? AND activity_id = ? AND student_id = ?')
      .get(schoolId, activityId, studentId) as {id: string; status: string} | undefined;

    const enrolledCount = (
      db
        .prepare(`SELECT COUNT(*) as c FROM extracurricular_signups WHERE school_id = ? AND activity_id = ? AND status = 'enrolled'`)
        .get(schoolId, activityId) as {c: number}
    ).c;

    const targetStatus =
      existing?.status === 'enrolled' || enrolledCount < Number(act.capacity) ? 'enrolled' : 'waitlisted';
    const now = new Date().toISOString();

    if (existing) {
      db.prepare(
        `UPDATE extracurricular_signups SET status = ?, project_role = ?, guardian_note = ?, updated_at = ? WHERE id = ?`,
      ).run(targetStatus, projectRole.trim(), guardianNote.trim(), now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO extracurricular_signups (id, school_id, activity_id, student_id, signed_up_by_user_id, status, project_role, guardian_note, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `ecsig_${crypto.randomUUID().slice(0, 8)}`,
        schoolId,
        activityId,
        studentId,
        req.auth!.id,
        targetStatus,
        projectRole.trim(),
        guardianNote.trim(),
        now,
        now,
      );
    }

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'parent.activity_signup',
      entityType: 'extracurricular_activity',
      entityId: activityId,
      details: {studentId, status: targetStatus, projectRole},
    });

    res.status(200).json({ok: true, status: targetStatus, updatedAt: now});
  });

  router.delete('/parent/activities/:activityId/signup', requireAuth, (req: AuthenticatedRequest, res) => {
    const activityId = String(req.params.activityId);
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE extracurricular_signups SET status = 'withdrawn', updated_at = ?
       WHERE school_id = ? AND activity_id = ? AND student_id = ?`,
    ).run(now, req.auth!.schoolId, activityId, studentId);
    res.json({ok: true, status: 'withdrawn'});
  });

  router.post(
    '/activities',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(140),
        kind: z.enum(['club', 'project', 'sports', 'competition']),
        category: z.string().min(2).max(80),
        description: z.string().min(5).max(600),
        mentorName: z.string().min(2).max(100),
        scheduleText: z.string().min(3).max(100),
        location: z.string().min(2).max(100),
        levelScope: z.string().min(2).max(80).default('All Levels'),
        capacity: z.number().int().min(4).max(200).default(25),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid activity payload'});
        return;
      }
      const d = parsed.data;
      const id = `ec_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO extracurricular_activities (id, school_id, title, kind, category, description, mentor_name, schedule_text, location, level_scope, capacity, term, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Term 1', ?)`,
      ).run(id, req.auth!.schoolId, d.title.trim(), d.kind, d.category.trim(), d.description.trim(), d.mentorName.trim(), d.scheduleText.trim(), d.location.trim(), d.levelScope.trim(), d.capacity, now);
      res.status(201).json({id, ...d});
    },
  );

  router.get('/parent/conferences', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (studentId) {
      const stu = verifyStudentScope(req, res, studentId);
      if (!stu) return;
    }

    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT cs.*, u.role as teacher_role, s.first_name || ' ' || s.last_name as booked_student_name
         FROM conference_slots cs
         LEFT JOIN users u ON cs.teacher_user_id = u.id AND u.school_id = cs.school_id
         LEFT JOIN students s ON cs.booked_student_id = s.id AND s.school_id = cs.school_id
         WHERE cs.school_id = ?
         ORDER BY cs.slot_date ASC, cs.start_time ASC`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const visible = rows.filter((r) => {
      if (req.auth!.role !== 'parent') return true;
      if (r.status === 'available') return true;
      return r.booked_by_parent_id === req.auth!.id || (r.booked_student_id && req.auth!.linkedStudentIds.includes(String(r.booked_student_id)));
    });

    res.json(
      visible.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        teacherUserId: String(r.teacher_user_id),
        teacherName: String(r.teacher_name),
        teacherRole: r.teacher_role ? (String(r.teacher_role) as UserRole) : 'teacher',
        slotDate: String(r.slot_date),
        startTime: String(r.start_time),
        endTime: String(r.end_time),
        location: String(r.location),
        meetingMode: String(r.meeting_mode),
        status: String(r.status),
        bookedStudentId: r.booked_student_id ? String(r.booked_student_id) : null,
        bookedStudentName: r.booked_student_name ? String(r.booked_student_name) : null,
        bookedByParentId: r.booked_by_parent_id ? String(r.booked_by_parent_id) : null,
        agendaNote: String(r.agenda_note ?? ''),
      })),
    );
  });

  router.post('/parent/conferences/:slotId/book', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      meetingMode: z.enum(['In-Person', 'Video Call', 'Phone Call']).optional(),
      agendaNote: z.string().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid conference booking payload'});
      return;
    }
    const slotId = String(req.params.slotId);
    const {studentId, meetingMode, agendaNote} = parsed.data;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const now = new Date().toISOString();
    const slot = db
      .prepare('SELECT * FROM conference_slots WHERE id = ? AND school_id = ?')
      .get(slotId, schoolId) as Record<string, unknown> | undefined;
    if (!slot) {
      res.status(404).json({error: 'Conference slot not found'});
      return;
    }
    const result = db
      .prepare(
        `UPDATE conference_slots
         SET status = 'booked', booked_student_id = ?, booked_by_parent_id = ?, meeting_mode = COALESCE(?, meeting_mode), agenda_note = ?, updated_at = ?
         WHERE id = ? AND school_id = ? AND status = 'available'`,
      )
      .run(studentId, req.auth!.id, meetingMode ?? null, agendaNote.trim(), now, slotId, schoolId);

    if (result.changes === 0) {
      res.status(409).json({error: 'This conference slot has already been booked'});
      return;
    }

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'parent.conference_booked',
      entityType: 'conference_slot',
      entityId: slotId,
      details: {studentId, teacherName: slot.teacher_name, slotDate: slot.slot_date, startTime: slot.start_time},
    });

    res.json({ok: true, status: 'booked', updatedAt: now});
  });

  router.post('/parent/conferences/:slotId/cancel', requireAuth, (req: AuthenticatedRequest, res) => {
    const slotId = String(req.params.slotId);
    const schoolId = req.auth!.schoolId;
    const slot = db
      .prepare('SELECT * FROM conference_slots WHERE id = ? AND school_id = ?')
      .get(slotId, schoolId) as Record<string, unknown> | undefined;
    if (!slot) {
      res.status(404).json({error: 'Conference slot not found'});
      return;
    }
    if (
      req.auth!.role === 'parent' &&
      slot.booked_by_parent_id !== req.auth!.id &&
      (!slot.booked_student_id || !req.auth!.linkedStudentIds.includes(String(slot.booked_student_id)))
    ) {
      res.status(403).json({error: 'Not authorized to cancel this conference slot'});
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE conference_slots
       SET status = 'available', booked_student_id = NULL, booked_by_parent_id = NULL, agenda_note = '', updated_at = ?
       WHERE id = ? AND school_id = ?`,
    ).run(now, slotId, schoolId);

    res.json({ok: true, status: 'available'});
  });

  router.post(
    '/conferences/slots',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        slotDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        startTime: z.string().min(4).max(10),
        endTime: z.string().min(4).max(10),
        location: z.string().min(2).max(120),
        meetingMode: z.enum(['In-Person', 'Video Call', 'Phone Call']).default('In-Person'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid conference slot'});
        return;
      }
      const d = parsed.data;
      const id = `conf_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO conference_slots (id, school_id, teacher_user_id, teacher_name, slot_date, start_time, end_time, location, meeting_mode, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'available', ?, ?)`,
      ).run(id, req.auth!.schoolId, req.auth!.id, req.auth!.fullName, d.slotDate, d.startTime, d.endTime, d.location.trim(), d.meetingMode, now, now);
      res.status(201).json({id, ...d, status: 'available'});
    },
  );

  router.get('/parent/permission-slips', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const rows = db
      .prepare(
        `SELECT ps.*, c.name as class_name,
          r.status as resp_status, r.guardian_signature, r.emergency_phone, r.medical_notes, r.responded_at
         FROM permission_slips ps
         LEFT JOIN classes c ON ps.class_id = c.id AND c.school_id = ps.school_id
         LEFT JOIN permission_slip_responses r ON r.slip_id = ps.id AND r.school_id = ps.school_id AND r.student_id = ?
         WHERE ps.school_id = ? AND (ps.class_id IS NULL OR ps.class_id = ?)
         ORDER BY CASE WHEN r.status IS NULL THEN 0 ELSE 1 END, ps.due_date ASC`,
      )
      .all(studentId, schoolId, String(stu.class_id)) as Array<Record<string, unknown>>;

    res.json(
      rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        title: String(r.title),
        slipType: String(r.slip_type),
        classId: r.class_id ? String(r.class_id) : null,
        className: r.class_name ? String(r.class_name) : 'All School',
        eventDate: String(r.event_date),
        dueDate: String(r.due_date),
        summary: String(r.summary),
        fullTerms: String(r.full_terms),
        feeGhs: Number(r.fee_ghs ?? 0),
        createdBy: String(r.created_by),
        responseStatus: r.resp_status ? String(r.resp_status) : 'pending',
        guardianSignature: r.guardian_signature ? String(r.guardian_signature) : '',
        emergencyPhone: r.emergency_phone ? String(r.emergency_phone) : '',
        medicalNotes: r.medical_notes ? String(r.medical_notes) : '',
        respondedAt: r.responded_at ? String(r.responded_at) : null,
      })),
    );
  });

  router.post('/parent/permission-slips/:slipId/respond', requireAuth, (req: AuthenticatedRequest, res) => {
    const schema = z.object({
      studentId: z.string().min(1),
      status: z.enum(['approved', 'declined']),
      guardianSignature: z.string().min(2).max(120),
      emergencyPhone: z.string().max(40).optional().default(''),
      medicalNotes: z.string().max(400).optional().default(''),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({error: 'Invalid permission slip response'});
      return;
    }
    const slipId = String(req.params.slipId);
    const {studentId, status, guardianSignature, emergencyPhone, medicalNotes} = parsed.data;
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const slip = db
      .prepare('SELECT * FROM permission_slips WHERE id = ? AND school_id = ?')
      .get(slipId, schoolId) as Record<string, unknown> | undefined;
    if (!slip) {
      res.status(404).json({error: 'Permission slip not found'});
      return;
    }

    const now = new Date().toISOString();
    const existing = db
      .prepare('SELECT id FROM permission_slip_responses WHERE school_id = ? AND slip_id = ? AND student_id = ?')
      .get(schoolId, slipId, studentId) as {id: string} | undefined;

    if (existing) {
      db.prepare(
        `UPDATE permission_slip_responses
         SET status = ?, guardian_signature = ?, emergency_phone = ?, medical_notes = ?, responded_by_user_id = ?, responded_at = ?
         WHERE id = ?`,
      ).run(status, guardianSignature.trim(), emergencyPhone.trim(), medicalNotes.trim(), req.auth!.id, now, existing.id);
    } else {
      db.prepare(
        `INSERT INTO permission_slip_responses (id, school_id, slip_id, student_id, status, guardian_signature, emergency_phone, medical_notes, responded_by_user_id, responded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        `slipresp_${crypto.randomUUID().slice(0, 8)}`,
        schoolId,
        slipId,
        studentId,
        status,
        guardianSignature.trim(),
        emergencyPhone.trim(),
        medicalNotes.trim(),
        req.auth!.id,
        now,
      );
    }

    if (String(slip.slip_type) === 'photo_consent') {
      db.prepare(`UPDATE students SET dpa_consent_photo = ?, dpa_consent_updated_at = ?, updated_at = ? WHERE id = ? AND school_id = ?`).run(
        status === 'approved' ? 1 : 0,
        now,
        now,
        studentId,
        schoolId,
      );
    }

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'parent.permission_slip_signed',
      entityType: 'permission_slip',
      entityId: slipId,
      details: {studentId, status, guardianSignature: guardianSignature.trim()},
    });

    res.json({ok: true, status, respondedAt: now});
  });

  router.post(
    '/permission-slips',
    requireAuth,
    requireRole('proprietor', 'head_principal', 'teacher', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(160),
        slipType: z.enum(['field_trip', 'photo_consent', 'medical', 'sports_travel', 'club_excursion']),
        classId: z.string().nullable().optional(),
        eventDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        summary: z.string().min(5).max(500),
        fullTerms: z.string().min(5).max(1500),
        feeGhs: z.number().min(0).max(10000).default(0),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid permission slip payload'});
        return;
      }
      const d = parsed.data;
      const id = `slip_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO permission_slips (id, school_id, title, slip_type, class_id, event_date, due_date, summary, full_terms, fee_ghs, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(id, req.auth!.schoolId, d.title.trim(), d.slipType, d.classId ?? null, d.eventDate, d.dueDate, d.summary.trim(), d.fullTerms.trim(), d.feeGhs, req.auth!.fullName, now);
      res.status(201).json({id, ...d});
    },
  );

  router.get('/parent/documents', requireAuth, (req: AuthenticatedRequest, res) => {
    const studentId = typeof req.query.studentId === 'string' ? req.query.studentId : req.auth!.linkedStudentIds[0] ?? '';
    if (!studentId) {
      res.status(400).json({error: 'studentId is required'});
      return;
    }
    const stu = verifyStudentScope(req, res, studentId);
    if (!stu) return;

    const schoolId = req.auth!.schoolId;
    const school = mapSchoolRow(db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>);
    const gradeHolds = db
      .prepare(`SELECT reason FROM student_restrictions WHERE school_id = ? AND student_id = ? AND is_active = 1 AND (block_grades = 1 OR block_portal = 1)`)
      .all(schoolId, studentId) as Array<{reason: string}>;
    const lockedGrades = gradeHolds.length > 0;
    const lockReason = lockedGrades ? gradeHolds.map((h) => h.reason).join(' · ') : null;

    const termRows = db
      .prepare(
        `SELECT DISTINCT term, academic_year, MAX(updated_at) as last_updated
         FROM grades WHERE school_id = ? AND student_id = ?
         GROUP BY academic_year, term
         ORDER BY academic_year DESC, term DESC`,
      )
      .all(schoolId, studentId) as Array<{term: string; academic_year: string; last_updated: string}>;

    const studentCode = String(stu.student_code);
    const docs: Array<{
      id: string;
      kind: 'report_card' | 'transcript' | 'certificate' | 'fee_receipt';
      title: string;
      subtitle: string;
      term: string;
      academicYear: string;
      issuedAt: string;
      verificationCode: string;
      lockedByRestriction: boolean;
      lockReason: string | null;
    }> = [];

    for (const tr of termRows) {
      docs.push({
        id: `doc_rc_${tr.academic_year}_${tr.term}`.replace(/[^a-zA-Z0-9_]/g, '_'),
        kind: 'report_card',
        title: `${tr.term} Academic Report Card (${tr.academic_year})`,
        subtitle: `Subject breakdown, ${school.gradingConfig.label}, teacher remarks & attendance`,
        term: tr.term,
        academicYear: tr.academic_year,
        issuedAt: String(tr.last_updated).slice(0, 10),
        verificationCode: `CDX-RC-${studentCode}-${tr.academic_year.slice(2, 4)}${tr.term.replace(/\D/g, '') || '1'}`,
        lockedByRestriction: lockedGrades,
        lockReason,
      });
    }

    docs.push({
      id: `doc_tr_${studentId}`,
      kind: 'transcript',
      title: 'Official Cumulative Academic Transcript',
      subtitle: `Complete multi-term academic record across ${Math.max(1, termRows.length)} recorded term(s)`,
      term: 'All Terms',
      academicYear: school.academicYear,
      issuedAt: new Date().toISOString().slice(0, 10),
      verificationCode: `CDX-TR-${studentCode}-${school.code}`,
      lockedByRestriction: lockedGrades,
      lockReason,
    });

    docs.push({
      id: `doc_cert_${studentId}`,
      kind: 'certificate',
      title: 'Certificate of Enrollment, Conduct & Standing',
      subtitle: `Verified enrolment certificate for ${stu.first_name} ${stu.last_name} (${stu.class_name ?? 'Active Cohort'})`,
      term: school.activeTerm,
      academicYear: school.academicYear,
      issuedAt: new Date().toISOString().slice(0, 10),
      verificationCode: `CDX-CERT-${studentCode}-${school.code}`,
      lockedByRestriction: false,
      lockReason: null,
    });

    docs.push({
      id: `doc_fee_${studentId}`,
      kind: 'fee_receipt',
      title: `${school.activeTerm} Fee Statement & MoMo Settlement Receipt`,
      subtitle: `Itemized tuition breakdown, MoMo reference ${stu.momo_ref} & transaction ledger`,
      term: school.activeTerm,
      academicYear: school.academicYear,
      issuedAt: new Date().toISOString().slice(0, 10),
      verificationCode: `CDX-FEE-${studentCode}-${school.code}`,
      lockedByRestriction: false,
      lockReason: null,
    });

    res.json({documents: docs});
  });

  // --- School Owner / Proprietor Executive Briefing, Payroll, Expenses, GES & Broadcasts ---
  function mapPayrollProfileRow(r: Record<string, unknown>): StaffPayrollProfile {
    return {
      id: String(r.id),
      schoolId: String(r.school_id),
      userId: r.user_id ? String(r.user_id) : null,
      staffName: String(r.staff_name),
      roleTitle: String(r.role_title),
      department: String(r.department),
      baseSalaryGhs: Number(r.base_salary_ghs),
      allowancesGhs: Number(r.allowances_ghs),
      ssnitEmployeeGhs: Number(r.ssnit_employee_ghs ?? 0),
      ssnitEmployerGhs: Number(r.ssnit_employer_ghs ?? 0),
      tier3PensionGhs: Number(r.tier3_pension_ghs ?? 0),
      payeTaxGhs: Number(r.paye_tax_ghs ?? 0),
      insuranceDeductionGhs: Number(r.insurance_deduction_ghs ?? 0),
      otherDeductionsGhs: Number(r.other_deductions_ghs ?? 0),
      deductionsGhs: Number(r.deductions_ghs),
      netSalaryGhs: Number(r.net_salary_ghs),
      paymentChannel: String(r.payment_channel) as StaffPayrollProfile['paymentChannel'],
      accountRef: String(r.account_ref),
      isActive: Boolean(r.is_active),
      updatedAt: String(r.updated_at),
    };
  }

  function mapPayrollRunRow(r: Record<string, unknown>): PayrollRun {
    const rawItems = JSON.parse(String(r.items_json ?? '[]')) as Array<Partial<PayrollRunItem>>;
    const items: PayrollRunItem[] = rawItems.map((it) => ({
      profileId: String(it.profileId ?? ''),
      staffName: String(it.staffName ?? ''),
      roleTitle: String(it.roleTitle ?? ''),
      department: String(it.department ?? ''),
      baseSalaryGhs: Number(it.baseSalaryGhs ?? 0),
      allowancesGhs: Number(it.allowancesGhs ?? 0),
      ssnitEmployeeGhs: Number(it.ssnitEmployeeGhs ?? 0),
      ssnitEmployerGhs: Number(it.ssnitEmployerGhs ?? 0),
      tier3PensionGhs: Number(it.tier3PensionGhs ?? 0),
      payeTaxGhs: Number(it.payeTaxGhs ?? 0),
      insuranceDeductionGhs: Number(it.insuranceDeductionGhs ?? 0),
      otherDeductionsGhs: Number(it.otherDeductionsGhs ?? 0),
      deductionsGhs: Number(it.deductionsGhs ?? 0),
      netSalaryGhs: Number(it.netSalaryGhs ?? 0),
      paymentChannel: String(it.paymentChannel ?? ''),
      accountRef: String(it.accountRef ?? ''),
    }));
    const totalGross = Number(r.total_gross_ghs);
    const totalSsnitEr = Number(r.total_ssnit_employer_ghs ?? 0);
    return {
      id: String(r.id),
      schoolId: String(r.school_id),
      payPeriod: String(r.pay_period),
      monthLabel: String(r.month_label),
      totalGrossGhs: totalGross,
      totalSsnitEmployeeGhs: Number(r.total_ssnit_employee_ghs ?? 0),
      totalSsnitEmployerGhs: totalSsnitEr,
      totalTier3PensionGhs: Number(r.total_tier3_pension_ghs ?? 0),
      totalPayeTaxGhs: Number(r.total_paye_tax_ghs ?? 0),
      totalInsuranceGhs: Number(r.total_insurance_ghs ?? 0),
      totalDeductionsGhs: Number(r.total_deductions_ghs),
      totalNetGhs: Number(r.total_net_ghs),
      totalEmployerCostGhs: Number(r.total_employer_cost_ghs ?? (totalGross + totalSsnitEr)),
      staffCount: Number(r.staff_count),
      status: String(r.status) as PayrollRun['status'],
      processedBy: String(r.processed_by),
      processedAt: String(r.processed_at),
      principalValidatedBy: r.principal_validated_by ? String(r.principal_validated_by) : null,
      principalValidatedAt: r.principal_validated_at ? String(r.principal_validated_at) : null,
      principalValidationNote: String(r.principal_validation_note ?? ''),
      adminItValidatedBy: r.admin_it_validated_by ? String(r.admin_it_validated_by) : null,
      adminItValidatedAt: r.admin_it_validated_at ? String(r.admin_it_validated_at) : null,
      adminItValidationNote: String(r.admin_it_validation_note ?? ''),
      proprietorApprovedBy: r.proprietor_approved_by ? String(r.proprietor_approved_by) : null,
      proprietorApprovedAt: r.proprietor_approved_at ? String(r.proprietor_approved_at) : null,
      returnedBy: r.returned_by ? String(r.returned_by) : null,
      returnReason: r.return_reason ? String(r.return_reason) : null,
      paidAt: r.paid_at ? String(r.paid_at) : null,
      items,
    };
  }

  function mapExpenseRow(r: Record<string, unknown>): SchoolExpense {
    return {
      id: String(r.id),
      schoolId: String(r.school_id),
      expenseDate: String(r.expense_date),
      category: String(r.category) as ExpenseCategory,
      vendor: String(r.vendor),
      description: String(r.description),
      amountGhs: Number(r.amount_ghs),
      paymentMethod: String(r.payment_method) as SchoolExpense['paymentMethod'],
      referenceCode: String(r.reference_code),
      recordedBy: String(r.recorded_by),
      status: String(r.status) as SchoolExpense['status'],
      createdAt: String(r.created_at),
    };
  }

  function buildOwnerBriefing(schoolId: string): OwnerBriefingSummary {
    const school = mapSchoolRow(db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>);
    const passThreshold = school.gradingConfig.boundaries.find((b) => b.pass)?.min ?? 50;

    const classesRows = db
      .prepare(
        `SELECT c.*, u.full_name as teacher_name
         FROM classes c
         LEFT JOIN users u ON c.teacher_id = u.id
         WHERE c.school_id = ?
         ORDER BY c.level, c.name`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const studentRows = db
      .prepare(
        `SELECT s.*, c.level as class_level, c.curriculum as class_curriculum, c.name as class_name
         FROM students s
         LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
         WHERE s.school_id = ? AND s.status = 'active'`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const invoiceRows = db
      .prepare(
        `SELECT i.*, s.class_id
         FROM fee_invoices i
         JOIN students s ON i.student_id = s.id AND s.school_id = i.school_id
         WHERE i.school_id = ?`,
      )
      .all(schoolId) as Array<Record<string, unknown>>;

    const momoRows = db
      .prepare('SELECT provider, amount_ghs, match_status FROM momo_transactions WHERE school_id = ?')
      .all(schoolId) as Array<Record<string, unknown>>;

    const expenseRows = db
      .prepare('SELECT category, amount_ghs, expense_date FROM school_expenses WHERE school_id = ?')
      .all(schoolId) as Array<Record<string, unknown>>;

    const payrollRuns = db
      .prepare('SELECT pay_period, month_label, total_net_ghs, status FROM payroll_runs WHERE school_id = ? ORDER BY pay_period ASC')
      .all(schoolId) as Array<Record<string, unknown>>;

    const activeProfiles = db
      .prepare('SELECT net_salary_ghs FROM staff_payroll_profiles WHERE school_id = ? AND is_active = 1')
      .all(schoolId) as Array<{net_salary_ghs: number}>;

    const gradeRows = db
      .prepare('SELECT class_id, subject, total_score, term, academic_year FROM grades WHERE school_id = ?')
      .all(schoolId) as Array<Record<string, unknown>>;

    const attendanceRows = db
      .prepare('SELECT class_id, status FROM attendance WHERE school_id = ?')
      .all(schoolId) as Array<{class_id: string; status: string}>;

    const pendingLessonNotes = (
      db.prepare(`SELECT COUNT(*) as c FROM lesson_notes WHERE school_id = ? AND status = 'submitted'`).get(schoolId) as {c: number}
    ).c;

    const activeRestrictionsCount = (
      db.prepare('SELECT COUNT(*) as c FROM student_restrictions WHERE school_id = ? AND is_active = 1').get(schoolId) as {c: number}
    ).c;

    const overdueLoansCount = (
      db.prepare(`SELECT COUNT(*) as c FROM library_loans WHERE school_id = ? AND status = 'overdue'`).get(schoolId) as {c: number}
    ).c;

    const staffUsers = db
      .prepare(`SELECT role FROM users WHERE school_id = ? AND role NOT IN ('parent', 'student') AND COALESCE(status, 'active') = 'active'`)
      .all(schoolId) as Array<{role: string}>;

    // Financial KPIs
    const totalBilledGhs = Number(invoiceRows.reduce((s, r) => s + Number(r.amount_due_ghs), 0).toFixed(2));
    const totalCollectedGhs = Number(invoiceRows.reduce((s, r) => s + Number(r.amount_paid_ghs), 0).toFixed(2));
    const totalOutstandingGhs = Number(invoiceRows.reduce((s, r) => s + Math.max(0, Number(r.balance_ghs)), 0).toFixed(2));
    const collectionRate = totalBilledGhs > 0 ? Math.round((totalCollectedGhs / totalBilledGhs) * 100) : 0;

    const totalExpensesGhs = Number(expenseRows.reduce((s, r) => s + Number(r.amount_ghs), 0).toFixed(2));
    const totalPayrollPaidGhs = Number(
      payrollRuns.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.total_net_ghs), 0).toFixed(2),
    );
    const monthlyPayrollCommitmentGhs = Number(activeProfiles.reduce((s, r) => s + Number(r.net_salary_ghs), 0).toFixed(2));
    const totalOutflowsGhs = Number((totalExpensesGhs + totalPayrollPaidGhs).toFixed(2));
    const netSurplusGhs = Number((totalCollectedGhs - totalOutflowsGhs).toFixed(2));
    const operatingMarginPct = totalCollectedGhs > 0 ? Number(((netSurplusGhs / totalCollectedGhs) * 100).toFixed(1)) : 0;

    const suspenseTxs = momoRows.filter((m) => m.match_status === 'unmatched_suspense');
    const suspenseCount = suspenseTxs.length;
    const suspenseAmountGhs = Number(suspenseTxs.reduce((s, r) => s + Number(r.amount_ghs), 0).toFixed(2));

    const providerMap = new Map<string, {amountGhs: number; txCount: number}>();
    for (const m of momoRows) {
      const p = String(m.provider);
      const cur = providerMap.get(p) ?? {amountGhs: 0, txCount: 0};
      cur.amountGhs = Number((cur.amountGhs + Number(m.amount_ghs)).toFixed(2));
      cur.txCount += 1;
      providerMap.set(p, cur);
    }
    const byProvider = Array.from(providerMap.entries()).map(([provider, v]) => ({provider, ...v}));

    const revenueByClass: ClassRevenueBreakdown[] = classesRows.map((c) => {
      const cid = String(c.id);
      const clsStudents = studentRows.filter((s) => s.class_id === cid);
      const clsInvoices = invoiceRows.filter((inv) => inv.class_id === cid);
      const billed = Number(clsInvoices.reduce((sum, inv) => sum + Number(inv.amount_due_ghs), 0).toFixed(2));
      const collected = Number(clsInvoices.reduce((sum, inv) => sum + Number(inv.amount_paid_ghs), 0).toFixed(2));
      const outstanding = Number(clsInvoices.reduce((sum, inv) => sum + Math.max(0, Number(inv.balance_ghs)), 0).toFixed(2));
      return {
        classId: cid,
        className: String(c.name),
        level: String(c.level) as SchoolLevel,
        curriculum: resolveCurriculum(null, c.curriculum, school.curriculumTrack),
        studentCount: clsStudents.length,
        billedGhs: billed,
        collectedGhs: collected,
        outstandingGhs: outstanding,
        collectionRate: billed > 0 ? Math.round((collected / billed) * 100) : 0,
      };
    });

    const expCatMap = new Map<ExpenseCategory, number>();
    for (const e of expenseRows) {
      const cat = String(e.category) as ExpenseCategory;
      expCatMap.set(cat, Number(((expCatMap.get(cat) ?? 0) + Number(e.amount_ghs)).toFixed(2)));
    }
    const expenseByCategory = Array.from(expCatMap.entries())
      .map(([category, amountGhs]) => ({category, amountGhs}))
      .sort((a, b) => b.amountGhs - a.amountGhs);

    const cashflowSeries: OwnerBriefingSummary['financial']['cashflowSeries'] = payrollRuns.map((pr) => ({
      label: String(pr.month_label).split(' ')[0].slice(0, 3) + ' ' + String(pr.pay_period).slice(2, 4),
      revenueGhs: 0,
      payrollGhs: Number(pr.total_net_ghs),
      operatingExpenseGhs: 0,
    }));
    cashflowSeries.push({
      label: `${school.activeTerm} Live`,
      revenueGhs: totalCollectedGhs,
      payrollGhs: monthlyPayrollCommitmentGhs,
      operatingExpenseGhs: totalExpensesGhs,
    });

    // Academic KPIs (current term + aggregate)
    const activeGrades = gradeRows.filter(
      (g) => String(g.term) === school.activeTerm && String(g.academic_year) === school.academicYear,
    );
    const gradePool = activeGrades.length > 0 ? activeGrades : gradeRows;
    const schoolAverageScore =
      gradePool.length > 0
        ? Number((gradePool.reduce((s, g) => s + Number(g.total_score), 0) / gradePool.length).toFixed(1))
        : 0;
    const passedCount = gradePool.filter((g) => Number(g.total_score) >= passThreshold).length;
    const overallPassRate = gradePool.length > 0 ? Math.round((passedCount / gradePool.length) * 100) : 0;

    const attGood = attendanceRows.filter((a) => a.status === 'present' || a.status === 'late').length;
    const overallAttendanceRate = attendanceRows.length > 0 ? Math.round((attGood / attendanceRows.length) * 100) : 100;

    const classComparison = classesRows.map((c) => {
      const cid = String(c.id);
      const clsStudents = studentRows.filter((s) => s.class_id === cid);
      const clsGrades = gradePool.filter((g) => g.class_id === cid);
      const clsAtt = attendanceRows.filter((a) => a.class_id === cid);
      const avg = clsGrades.length > 0 ? Number((clsGrades.reduce((s, g) => s + Number(g.total_score), 0) / clsGrades.length).toFixed(1)) : 0;
      const pass = clsGrades.length > 0 ? Math.round((clsGrades.filter((g) => Number(g.total_score) >= passThreshold).length / clsGrades.length) * 100) : 0;
      const att = clsAtt.length > 0 ? Math.round((clsAtt.filter((a) => a.status === 'present' || a.status === 'late').length / clsAtt.length) * 100) : 100;
      return {
        classId: cid,
        className: String(c.name),
        level: String(c.level) as SchoolLevel,
        curriculum: resolveCurriculum(null, c.curriculum, school.curriculumTrack),
        teacherName: c.teacher_name ? String(c.teacher_name) : 'Unassigned',
        studentCount: clsStudents.length,
        gradedEntries: clsGrades.length,
        averageScore: avg,
        passRate: pass,
        attendanceRate: att,
        needsAttention: (clsGrades.length > 0 && (avg < 60 || pass < 70)) || att < 85,
      };
    });

    const subjMap = new Map<string, number[]>();
    for (const g of gradePool) {
      const subj = String(g.subject);
      const arr = subjMap.get(subj) ?? [];
      arr.push(Number(g.total_score));
      subjMap.set(subj, arr);
    }
    const subjectComparison = Array.from(subjMap.entries())
      .map(([subject, scores]) => ({
        subject,
        entriesCount: scores.length,
        averageScore: Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)),
        passRate: Math.round((scores.filter((s) => s >= passThreshold).length / scores.length) * 100),
      }))
      .sort((a, b) => b.averageScore - a.averageScore);

    // Enrollment & Compliance
    const activeStudents = studentRows.length;
    const maleCount = studentRows.filter((s) => s.gender === 'M').length;
    const femaleCount = studentRows.filter((s) => s.gender === 'F').length;
    const teachersCount = Math.max(1, staffUsers.filter((u) => u.role === 'teacher').length);
    const pupilTeacherRatio = `${(activeStudents / teachersCount).toFixed(1)} : 1`;

    const levelCounts = new Map<SchoolLevel, number>();
    const currCounts = new Map<ClassCurriculum, number>();
    for (const s of studentRows) {
      const lvl = (s.class_level as SchoolLevel) ?? 'Primary';
      levelCounts.set(lvl, (levelCounts.get(lvl) ?? 0) + 1);
      const curr = resolveCurriculum(s.curriculum_override, s.class_curriculum, school.curriculumTrack);
      currCounts.set(curr, (currCounts.get(curr) ?? 0) + 1);
    }

    const snapRows = db
      .prepare('SELECT * FROM enrollment_snapshots WHERE school_id = ? ORDER BY sort_order ASC')
      .all(schoolId) as Array<Record<string, unknown>>;

    const trend: EnrollmentSnapshotPoint[] = snapRows.map((r) => ({
      id: String(r.id),
      term: String(r.term),
      academicYear: String(r.academic_year),
      termLabel: `${String(r.academic_year).slice(2, 7)} ${String(r.term)}`,
      totalEnrolled: Number(r.total_enrolled),
      targetCapacity: Number(r.target_capacity),
      newAdmissions: Number(r.new_admissions),
      withdrawals: Number(r.withdrawals),
    }));
    const targetCapacity = Math.max(activeStudents + 4, trend[trend.length - 1]?.targetCapacity ?? 12);
    trend.push({
      id: 'snap_live',
      term: school.activeTerm,
      academicYear: school.academicYear,
      termLabel: `${school.academicYear.slice(2, 7)} ${school.activeTerm}`,
      totalEnrolled: activeStudents,
      targetCapacity,
      newAdmissions: Math.max(1, activeStudents - (trend[trend.length - 1]?.totalEnrolled ?? activeStudents)),
      withdrawals: 0,
    });

    const smsConsented = studentRows.filter((s) => Boolean(s.dpa_consent_sms)).length;
    const photoConsented = studentRows.filter((s) => Boolean(s.dpa_consent_photo)).length;
    const dpaSmsConsentRate = activeStudents > 0 ? Math.round((smsConsented / activeStudents) * 100) : 100;
    const dpaPhotoConsentRate = activeStudents > 0 ? Math.round((photoConsented / activeStudents) * 100) : 100;
    const auditVerification = verifyAuditChain(db, schoolId);

    const alerts: OwnerBriefingSummary['alerts'] = [];
    if (totalOutstandingGhs > 0) {
      alerts.push({
        id: 'alert_arrears',
        domain: 'financial',
        severity: collectionRate < 65 ? 'critical' : 'warning',
        title: `GHS ${totalOutstandingGhs.toFixed(2)} Tuition Arrears Outstanding`,
        detail: `${collectionRate}% of Term 1 billed fees collected across ${classesRows.length} classes.`,
        actionTab: 'revenue',
      });
    }
    if (suspenseCount > 0) {
      alerts.push({
        id: 'alert_suspense',
        domain: 'financial',
        severity: 'warning',
        title: `${suspenseCount} Unmatched MoMo Payment(s) in Suspense`,
        detail: `GHS ${suspenseAmountGhs.toFixed(2)} awaiting Bursar manual reference reconciliation.`,
        actionTab: 'revenue',
      });
    }
    if (activeRestrictionsCount > 0) {
      alerts.push({
        id: 'alert_holds',
        domain: 'operations',
        severity: 'info',
        title: `${activeRestrictionsCount} Active Student Portal Hold(s)`,
        detail: 'Real-time grade or library holds active pending Bursar or Principal clearance.',
        actionTab: 'academics',
      });
    }
    if (pendingLessonNotes > 0) {
      alerts.push({
        id: 'alert_notes',
        domain: 'academic',
        severity: 'info',
        title: `${pendingLessonNotes} Lesson Note(s) Awaiting Approval`,
        detail: 'Submitted weekly schemes ready for Head / Principal sign-off.',
        actionTab: 'academics',
      });
    }
    const readyRuns = payrollRuns.filter((r) => r.status === 'ready_for_proprietor');
    if (readyRuns.length > 0) {
      alerts.push({
        id: 'alert_payroll_release',
        domain: 'financial',
        severity: 'warning',
        title: `${readyRuns.length} Validated Payroll Run(s) Ready for Fund Release`,
        detail: `${String(readyRuns[0].month_label)} signed off by Head/Principal & Admin/IT Office. Approve funds to disburse.`,
        actionTab: 'payroll_pnl',
      });
    }
    const readyStaffAssignments = (
      db
        .prepare(`SELECT COUNT(*) as c FROM staff_assignment_requests WHERE school_id = ? AND status = 'ready_for_proprietor'`)
        .get(schoolId) as {c: number}
    ).c;
    if (readyStaffAssignments > 0) {
      alerts.push({
        id: 'alert_staff_assignments',
        domain: 'operations',
        severity: 'info',
        title: `${readyStaffAssignments} Validated Staff Role Assignment(s) Pending`,
        detail: 'Validated by Head / Principal and Admin / IT Office; awaiting Proprietor sign-off (or delegation).',
        actionTab: 'users',
      });
    }

    return {
      school,
      generatedAt: new Date().toISOString(),
      financial: {
        totalBilledGhs,
        totalCollectedGhs,
        totalOutstandingGhs,
        collectionRate,
        totalExpensesGhs,
        totalPayrollPaidGhs,
        monthlyPayrollCommitmentGhs,
        totalOutflowsGhs,
        netSurplusGhs,
        operatingMarginPct,
        suspenseCount,
        suspenseAmountGhs,
        byProvider,
        revenueByClass,
        expenseByCategory,
        cashflowSeries,
      },
      academics: {
        schoolAverageScore,
        overallPassRate,
        overallAttendanceRate,
        totalGradedRecords: gradePool.length,
        pendingLessonNotes,
        activeRestrictionsCount,
        classComparison,
        subjectComparison,
      },
      enrollment: {
        activeStudents,
        targetCapacity,
        utilizationPct: targetCapacity > 0 ? Math.round((activeStudents / targetCapacity) * 100) : 0,
        maleCount,
        femaleCount,
        staffCount: staffUsers.length,
        pupilTeacherRatio,
        byLevel: Array.from(levelCounts.entries()).map(([level, count]) => ({level, count})),
        byCurriculum: Array.from(currCounts.entries()).map(([curriculum, count]) => ({curriculum, count})),
        trend,
      },
      compliance: {
        dpaSmsConsentRate,
        dpaPhotoConsentRate,
        auditEntriesCount: auditVerification.checkedCount,
        auditChainValid: auditVerification.valid,
        overdueLoansCount,
      },
      alerts,
    };
  }

  router.get(
    '/owner/briefing',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'bursar', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      res.json(buildOwnerBriefing(req.auth!.schoolId));
    },
  );

  // --- Statutory Payroll, SSNIT/Pension/Insurance & Multi-Stage Validation Workflow ---
  function computeStatutoryAmounts(input: {
    baseSalaryGhs: number;
    allowancesGhs: number;
    ssnitEmployeeGhs?: number;
    ssnitEmployerGhs?: number;
    tier3PensionGhs?: number;
    payeTaxGhs?: number;
    insuranceDeductionGhs?: number;
    otherDeductionsGhs?: number;
    deductionsGhs?: number;
  }) {
    const base = Number(input.baseSalaryGhs.toFixed(2));
    const allow = Number(input.allowancesGhs.toFixed(2));
    const hasGranular =
      input.ssnitEmployeeGhs !== undefined ||
      input.tier3PensionGhs !== undefined ||
      input.payeTaxGhs !== undefined ||
      input.insuranceDeductionGhs !== undefined ||
      input.otherDeductionsGhs !== undefined;

    let ssnitEmp: number;
    let ssnitEr: number;
    let tier3: number;
    let paye: number;
    let insurance: number;
    let other: number;
    let totalDeduct: number;

    if (hasGranular) {
      ssnitEmp = Number((input.ssnitEmployeeGhs ?? base * 0.055).toFixed(2));
      ssnitEr = Number((input.ssnitEmployerGhs ?? base * 0.13).toFixed(2));
      tier3 = Number((input.tier3PensionGhs ?? 0).toFixed(2));
      paye = Number((input.payeTaxGhs ?? 0).toFixed(2));
      insurance = Number((input.insuranceDeductionGhs ?? 0).toFixed(2));
      other = Number((input.otherDeductionsGhs ?? 0).toFixed(2));
      totalDeduct = Number((ssnitEmp + tier3 + paye + insurance + other).toFixed(2));
    } else {
      const legacyDeduct = Number((input.deductionsGhs ?? base * 0.055).toFixed(2));
      ssnitEmp = Number(Math.min(legacyDeduct, Number((base * 0.055).toFixed(2))).toFixed(2));
      ssnitEr = Number((input.ssnitEmployerGhs ?? base * 0.13).toFixed(2));
      tier3 = 0;
      paye = Number(Math.max(0, legacyDeduct - ssnitEmp).toFixed(2));
      insurance = 0;
      other = 0;
      totalDeduct = legacyDeduct;
    }

    const netSalary = Math.max(0, Number((base + allow - totalDeduct).toFixed(2)));
    return {
      base,
      allow,
      ssnitEmp,
      ssnitEr,
      tier3,
      paye,
      insurance,
      other,
      totalDeduct,
      netSalary,
    };
  }

  router.get(
    '/owner/payroll',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'bursar', 'head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const profiles = db
        .prepare('SELECT * FROM staff_payroll_profiles WHERE school_id = ? ORDER BY is_active DESC, staff_name ASC')
        .all(schoolId) as Array<Record<string, unknown>>;
      const runs = db
        .prepare('SELECT * FROM payroll_runs WHERE school_id = ? ORDER BY pay_period DESC')
        .all(schoolId) as Array<Record<string, unknown>>;
      res.json({
        profiles: profiles.map(mapPayrollProfileRow),
        runs: runs.map(mapPayrollRunRow),
      });
    },
  );

  router.post(
    '/owner/payroll/profiles',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        userId: z.string().nullable().optional(),
        staffName: z.string().min(2).max(120),
        roleTitle: z.string().min(2).max(120),
        department: z.string().min(2).max(80),
        baseSalaryGhs: z.number().min(0).max(100000),
        allowancesGhs: z.number().min(0).max(50000).default(0),
        ssnitEmployeeGhs: z.number().min(0).max(50000).optional(),
        ssnitEmployerGhs: z.number().min(0).max(50000).optional(),
        tier3PensionGhs: z.number().min(0).max(50000).optional(),
        payeTaxGhs: z.number().min(0).max(50000).optional(),
        insuranceDeductionGhs: z.number().min(0).max(50000).optional(),
        otherDeductionsGhs: z.number().min(0).max(50000).optional(),
        deductionsGhs: z.number().min(0).max(50000).optional(),
        paymentChannel: z.enum(['GCB Bank', 'Ecobank Ghana', 'MTN MoMo', 'Telecel Cash', 'Stanbic Bank']),
        accountRef: z.string().min(4).max(60),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid staff payroll profile', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      if (d.userId) {
        const u = db.prepare('SELECT id FROM users WHERE id = ? AND school_id = ?').get(d.userId, schoolId);
        if (!u) {
          res.status(400).json({error: 'Linked user does not belong to this school'});
          return;
        }
      }
      const calc = computeStatutoryAmounts(d);
      const id = `payp_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO staff_payroll_profiles (
           id, school_id, user_id, staff_name, role_title, department,
           base_salary_ghs, allowances_ghs, ssnit_employee_ghs, ssnit_employer_ghs,
           tier3_pension_ghs, paye_tax_ghs, insurance_deduction_ghs, other_deductions_ghs,
           deductions_ghs, net_salary_ghs, payment_channel, account_ref, is_active, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
      ).run(
        id,
        schoolId,
        d.userId ?? null,
        d.staffName.trim(),
        d.roleTitle.trim(),
        d.department.trim(),
        calc.base,
        calc.allow,
        calc.ssnitEmp,
        calc.ssnitEr,
        calc.tier3,
        calc.paye,
        calc.insurance,
        calc.other,
        calc.totalDeduct,
        calc.netSalary,
        d.paymentChannel,
        d.accountRef.trim(),
        now,
      );
      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'payroll.profile_created',
        entityType: 'staff_payroll_profile',
        entityId: id,
        details: {
          staffName: d.staffName.trim(),
          ssnitEmployeeGhs: calc.ssnitEmp,
          ssnitEmployerGhs: calc.ssnitEr,
          tier3PensionGhs: calc.tier3,
          insuranceDeductionGhs: calc.insurance,
          netSalaryGhs: calc.netSalary,
        },
      });
      const created = db.prepare('SELECT * FROM staff_payroll_profiles WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapPayrollProfileRow(created));
    },
  );

  router.patch(
    '/owner/payroll/profiles/:profileId',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        baseSalaryGhs: z.number().min(0).max(100000).optional(),
        allowancesGhs: z.number().min(0).max(50000).optional(),
        ssnitEmployeeGhs: z.number().min(0).max(50000).optional(),
        ssnitEmployerGhs: z.number().min(0).max(50000).optional(),
        tier3PensionGhs: z.number().min(0).max(50000).optional(),
        payeTaxGhs: z.number().min(0).max(50000).optional(),
        insuranceDeductionGhs: z.number().min(0).max(50000).optional(),
        otherDeductionsGhs: z.number().min(0).max(50000).optional(),
        deductionsGhs: z.number().min(0).max(50000).optional(),
        paymentChannel: z.enum(['GCB Bank', 'Ecobank Ghana', 'MTN MoMo', 'Telecel Cash', 'Stanbic Bank']).optional(),
        accountRef: z.string().min(4).max(60).optional(),
        isActive: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid payroll update payload'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT * FROM staff_payroll_profiles WHERE id = ? AND school_id = ?')
        .get(req.params.profileId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Payroll profile not found'});
        return;
      }
      const d = parsed.data;
      const calc = computeStatutoryAmounts({
        baseSalaryGhs: d.baseSalaryGhs ?? Number(existing.base_salary_ghs),
        allowancesGhs: d.allowancesGhs ?? Number(existing.allowances_ghs),
        ssnitEmployeeGhs: d.ssnitEmployeeGhs ?? Number(existing.ssnit_employee_ghs ?? 0),
        ssnitEmployerGhs: d.ssnitEmployerGhs ?? Number(existing.ssnit_employer_ghs ?? 0),
        tier3PensionGhs: d.tier3PensionGhs ?? Number(existing.tier3_pension_ghs ?? 0),
        payeTaxGhs: d.payeTaxGhs ?? Number(existing.paye_tax_ghs ?? 0),
        insuranceDeductionGhs: d.insuranceDeductionGhs ?? Number(existing.insurance_deduction_ghs ?? 0),
        otherDeductionsGhs: d.otherDeductionsGhs ?? Number(existing.other_deductions_ghs ?? 0),
        deductionsGhs: d.deductionsGhs,
      });
      const now = new Date().toISOString();
      db.prepare(
        `UPDATE staff_payroll_profiles
         SET base_salary_ghs = ?, allowances_ghs = ?,
             ssnit_employee_ghs = ?, ssnit_employer_ghs = ?,
             tier3_pension_ghs = ?, paye_tax_ghs = ?,
             insurance_deduction_ghs = ?, other_deductions_ghs = ?,
             deductions_ghs = ?, net_salary_ghs = ?,
             payment_channel = ?, account_ref = ?, is_active = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        calc.base,
        calc.allow,
        calc.ssnitEmp,
        calc.ssnitEr,
        calc.tier3,
        calc.paye,
        calc.insurance,
        calc.other,
        calc.totalDeduct,
        calc.netSalary,
        d.paymentChannel ?? String(existing.payment_channel),
        d.accountRef?.trim() ?? String(existing.account_ref),
        d.isActive !== undefined ? (d.isActive ? 1 : 0) : Number(existing.is_active),
        now,
        req.params.profileId,
        schoolId,
      );
      const updated = db.prepare('SELECT * FROM staff_payroll_profiles WHERE id = ?').get(req.params.profileId) as Record<string, unknown>;
      res.json(mapPayrollProfileRow(updated));
    },
  );

  // Stage 1: Accounts / Bursary computes monthly payroll, SSNIT, Tier 3 pension, PAYE & insurance -> submits for dual validation
  router.post(
    '/owner/payroll/run',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        payPeriod: z.string().regex(/^\d{4}-\d{2}$/),
        monthLabel: z.string().min(3).max(40),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'payPeriod (YYYY-MM) and monthLabel are required'});
        return;
      }
      const {payPeriod, monthLabel} = parsed.data;
      const schoolId = req.auth!.schoolId;

      const existingRun = db
        .prepare('SELECT id, status FROM payroll_runs WHERE school_id = ? AND pay_period = ?')
        .get(schoolId, payPeriod) as {id: string; status: string} | undefined;
      if (existingRun && existingRun.status !== 'returned_for_revision') {
        res.status(409).json({
          error: `Payroll for ${monthLabel} (${payPeriod}) already exists with status '${existingRun.status}'.`,
        });
        return;
      }

      const activeProfiles = db
        .prepare('SELECT * FROM staff_payroll_profiles WHERE school_id = ? AND is_active = 1 ORDER BY staff_name ASC')
        .all(schoolId) as Array<Record<string, unknown>>;
      if (activeProfiles.length === 0) {
        res.status(400).json({error: 'No active staff payroll profiles configured for this school'});
        return;
      }

      const items: PayrollRunItem[] = activeProfiles.map((p) => {
        const baseSalaryGhs = Number(p.base_salary_ghs);
        const allowancesGhs = Number(p.allowances_ghs);
        const ssnitEmployeeGhs = Number(p.ssnit_employee_ghs ?? 0);
        const ssnitEmployerGhs = Number(p.ssnit_employer_ghs ?? 0);
        const tier3PensionGhs = Number(p.tier3_pension_ghs ?? 0);
        const payeTaxGhs = Number(p.paye_tax_ghs ?? 0);
        const insuranceDeductionGhs = Number(p.insurance_deduction_ghs ?? 0);
        const otherDeductionsGhs = Number(p.other_deductions_ghs ?? 0);
        const deductionsGhs = Number(p.deductions_ghs);
        const netSalaryGhs = Number(p.net_salary_ghs);
        return {
          profileId: String(p.id),
          staffName: String(p.staff_name),
          roleTitle: String(p.role_title),
          department: String(p.department),
          baseSalaryGhs,
          allowancesGhs,
          ssnitEmployeeGhs,
          ssnitEmployerGhs,
          tier3PensionGhs,
          payeTaxGhs,
          insuranceDeductionGhs,
          otherDeductionsGhs,
          deductionsGhs,
          netSalaryGhs,
          paymentChannel: String(p.payment_channel),
          accountRef: String(p.account_ref),
        };
      });

      const totalGrossGhs = Number(items.reduce((s, i) => s + i.baseSalaryGhs + i.allowancesGhs, 0).toFixed(2));
      const totalSsnitEmployeeGhs = Number(items.reduce((s, i) => s + i.ssnitEmployeeGhs, 0).toFixed(2));
      const totalSsnitEmployerGhs = Number(items.reduce((s, i) => s + i.ssnitEmployerGhs, 0).toFixed(2));
      const totalTier3PensionGhs = Number(items.reduce((s, i) => s + i.tier3PensionGhs, 0).toFixed(2));
      const totalPayeTaxGhs = Number(items.reduce((s, i) => s + i.payeTaxGhs, 0).toFixed(2));
      const totalInsuranceGhs = Number(items.reduce((s, i) => s + i.insuranceDeductionGhs, 0).toFixed(2));
      const totalDeductionsGhs = Number(items.reduce((s, i) => s + i.deductionsGhs, 0).toFixed(2));
      const totalNetGhs = Number(items.reduce((s, i) => s + i.netSalaryGhs, 0).toFixed(2));
      const totalEmployerCostGhs = Number((totalGrossGhs + totalSsnitEmployerGhs).toFixed(2));

      const now = new Date().toISOString();
      const targetId = existingRun ? existingRun.id : `prun_${crypto.randomUUID().slice(0, 8)}`;

      if (existingRun) {
        db.prepare(
          `UPDATE payroll_runs SET
             month_label = ?,
             total_gross_ghs = ?, total_ssnit_employee_ghs = ?, total_ssnit_employer_ghs = ?,
             total_tier3_pension_ghs = ?, total_paye_tax_ghs = ?, total_insurance_ghs = ?,
             total_deductions_ghs = ?, total_net_ghs = ?, total_employer_cost_ghs = ?,
             staff_count = ?, status = 'computed_by_accounts',
             processed_by = ?, processed_at = ?,
             principal_validated_by = NULL, principal_validated_at = NULL, principal_validation_note = '',
             admin_it_validated_by = NULL, admin_it_validated_at = NULL, admin_it_validation_note = '',
             proprietor_approved_by = NULL, proprietor_approved_at = NULL,
             returned_by = NULL, return_reason = NULL,
             paid_at = NULL, items_json = ?
           WHERE id = ? AND school_id = ?`,
        ).run(
          monthLabel.trim(),
          totalGrossGhs,
          totalSsnitEmployeeGhs,
          totalSsnitEmployerGhs,
          totalTier3PensionGhs,
          totalPayeTaxGhs,
          totalInsuranceGhs,
          totalDeductionsGhs,
          totalNetGhs,
          totalEmployerCostGhs,
          items.length,
          req.auth!.fullName,
          now,
          JSON.stringify(items),
          targetId,
          schoolId,
        );
      } else {
        db.prepare(
          `INSERT INTO payroll_runs (
             id, school_id, pay_period, month_label,
             total_gross_ghs, total_ssnit_employee_ghs, total_ssnit_employer_ghs,
             total_tier3_pension_ghs, total_paye_tax_ghs, total_insurance_ghs,
             total_deductions_ghs, total_net_ghs, total_employer_cost_ghs,
             staff_count, status, processed_by, processed_at, paid_at, items_json
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'computed_by_accounts', ?, ?, NULL, ?)`,
        ).run(
          targetId,
          schoolId,
          payPeriod,
          monthLabel.trim(),
          totalGrossGhs,
          totalSsnitEmployeeGhs,
          totalSsnitEmployerGhs,
          totalTier3PensionGhs,
          totalPayeTaxGhs,
          totalInsuranceGhs,
          totalDeductionsGhs,
          totalNetGhs,
          totalEmployerCostGhs,
          items.length,
          req.auth!.fullName,
          now,
          JSON.stringify(items),
        );
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: existingRun ? 'payroll.run_recomputed' : 'payroll.run_computed',
        entityType: 'payroll_run',
        entityId: targetId,
        details: {
          payPeriod,
          staffCount: items.length,
          totalNetGhs,
          totalSsnitEmployeeGhs,
          totalSsnitEmployerGhs,
          totalTier3PensionGhs,
          totalInsuranceGhs,
        },
      });

      const created = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(targetId) as Record<string, unknown>;
      res.status(201).json(mapPayrollRunRow(created));
    },
  );

  // Stage 2: Dual Validation by Head / Principal AND Head of Administrator & IT Office
  router.patch(
    '/owner/payroll/runs/:runId/validate',
    requireAuth,
    requireRole('head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        note: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid validation payload'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT * FROM payroll_runs WHERE id = ? AND school_id = ?')
        .get(req.params.runId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Payroll run not found'});
        return;
      }
      if (existing.status === 'paid') {
        res.status(400).json({error: 'Payroll funds have already been approved and released'});
        return;
      }
      if (existing.status === 'returned_for_revision') {
        res.status(400).json({error: 'This payroll batch was returned to Accounts and must be recomputed first'});
        return;
      }

      const now = new Date().toISOString();
      const note = parsed.data.note?.trim() ?? '';
      const isPrincipal = req.auth!.role === 'head_principal';
      const nextPrincipalBy = isPrincipal ? req.auth!.fullName : existing.principal_validated_by;
      const nextPrincipalAt = isPrincipal ? now : existing.principal_validated_at;
      const nextPrincipalNote = isPrincipal ? note : String(existing.principal_validation_note ?? '');

      const nextAdminItBy = !isPrincipal ? req.auth!.fullName : existing.admin_it_validated_by;
      const nextAdminItAt = !isPrincipal ? now : existing.admin_it_validated_at;
      const nextAdminItNote = !isPrincipal ? note : String(existing.admin_it_validation_note ?? '');

      const bothValidated = Boolean(nextPrincipalAt && nextAdminItAt);
      const nextStatus: PayrollRun['status'] = bothValidated ? 'ready_for_proprietor' : 'validated_partial';

      db.prepare(
        `UPDATE payroll_runs SET
           status = ?,
           principal_validated_by = ?, principal_validated_at = ?, principal_validation_note = ?,
           admin_it_validated_by = ?, admin_it_validated_at = ?, admin_it_validation_note = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        nextStatus,
        nextPrincipalBy ?? null,
        nextPrincipalAt ?? null,
        nextPrincipalNote,
        nextAdminItBy ?? null,
        nextAdminItAt ?? null,
        nextAdminItNote,
        req.params.runId,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'payroll.run_validated',
        entityType: 'payroll_run',
        entityId: req.params.runId,
        details: {
          validatorRole: req.auth!.role,
          nextStatus,
          note,
        },
      });

      const updated = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(req.params.runId) as Record<string, unknown>;
      res.json(mapPayrollRunRow(updated));
    },
  );

  // Return payroll run back to Accounts / Bursary for statutory or deduction corrections
  router.patch(
    '/owner/payroll/runs/:runId/return',
    requireAuth,
    requireRole('head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        reason: z.string().min(3).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'A clear reason (at least 3 characters) is required when returning payroll to Accounts'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT * FROM payroll_runs WHERE id = ? AND school_id = ?')
        .get(req.params.runId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Payroll run not found'});
        return;
      }
      if (existing.status === 'paid') {
        res.status(400).json({error: 'Cannot return a payroll batch that has already been released'});
        return;
      }

      db.prepare(
        `UPDATE payroll_runs SET
           status = 'returned_for_revision',
           returned_by = ?, return_reason = ?,
           principal_validated_by = NULL, principal_validated_at = NULL, principal_validation_note = '',
           admin_it_validated_by = NULL, admin_it_validated_at = NULL, admin_it_validation_note = ''
         WHERE id = ? AND school_id = ?`,
      ).run(req.auth!.fullName, parsed.data.reason.trim(), req.params.runId, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'payroll.run_returned',
        entityType: 'payroll_run',
        entityId: req.params.runId,
        details: {reason: parsed.data.reason.trim()},
      });

      const updated = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(req.params.runId) as Record<string, unknown>;
      res.json(mapPayrollRunRow(updated));
    },
  );

  // Stage 3: Proprietor Final Approval & Fund Release (strictly gated on BOTH Principal & Admin/IT validations)
  function handleApproveFundRelease(req: AuthenticatedRequest, res: express.Response) {
    const schoolId = req.auth!.schoolId;
    const existing = db
      .prepare('SELECT * FROM payroll_runs WHERE id = ? AND school_id = ?')
      .get(req.params.runId, schoolId) as Record<string, unknown> | undefined;
    if (!existing) {
      res.status(404).json({error: 'Payroll run not found'});
      return;
    }
    if (existing.status === 'paid') {
      res.status(409).json({error: 'Payroll funds have already been approved and released'});
      return;
    }
    if (!existing.principal_validated_at || !existing.admin_it_validated_at) {
      res.status(400).json({
        error:
          'Both Head / Principal and Head of Administrator & IT Office validations are required before the Proprietor can approve fund release.',
      });
      return;
    }

    const now = new Date().toISOString();
    db.prepare(
      `UPDATE payroll_runs SET
         status = 'paid',
         proprietor_approved_by = ?,
         proprietor_approved_at = ?,
         paid_at = ?
       WHERE id = ? AND school_id = ?`,
    ).run(req.auth!.fullName, now, now, req.params.runId, schoolId);

    appendAuditLog(db, {
      schoolId,
      actorId: req.auth!.id,
      actorName: req.auth!.fullName,
      actorRole: req.auth!.role,
      action: 'payroll.funds_released',
      entityType: 'payroll_run',
      entityId: req.params.runId,
      details: {
        payPeriod: existing.pay_period,
        totalNetGhs: existing.total_net_ghs,
        totalEmployerCostGhs: existing.total_employer_cost_ghs,
      },
    });

    const updated = db.prepare('SELECT * FROM payroll_runs WHERE id = ?').get(req.params.runId) as Record<string, unknown>;
    res.json(mapPayrollRunRow(updated));
  }

  router.patch(
    '/owner/payroll/runs/:runId/approve-release',
    requireAuth,
    requireRole('proprietor', 'school_owner'),
    handleApproveFundRelease,
  );

  router.patch(
    '/owner/payroll/runs/:runId/mark-paid',
    requireAuth,
    requireRole('proprietor', 'school_owner'),
    handleApproveFundRelease,
  );

  // --- Operating Expense Tracking ---
  router.get(
    '/owner/expenses',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'bursar', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM school_expenses WHERE school_id = ? ORDER BY expense_date DESC, created_at DESC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapExpenseRow));
    },
  );

  router.post(
    '/owner/expenses',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'bursar', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        category: z.enum([
          'Payroll',
          'Utilities',
          'Feeding & Canteen',
          'Learning Materials',
          'Supplies',
          'Maintenance & Repairs',
          'Transport',
          'Rent & Lease',
          'Admin & Regulatory',
        ]),
        vendor: z.string().min(2).max(120),
        description: z.string().min(3).max(300),
        amountGhs: z.number().positive().max(1000000),
        paymentMethod: z.enum(['Bank Transfer', 'MTN MoMo', 'Cashier Voucher', 'Cheque']),
        referenceCode: z.string().max(60).default(''),
        status: z.enum(['approved', 'paid', 'pending']).default('paid'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid expense payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const id = `exp_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const schoolId = req.auth!.schoolId;
      db.prepare(
        `INSERT INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.expenseDate,
        d.category,
        d.vendor.trim(),
        d.description.trim(),
        Number(d.amountGhs.toFixed(2)),
        d.paymentMethod,
        d.referenceCode.trim(),
        req.auth!.fullName,
        d.status,
        now,
      );
      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'expense.recorded',
        entityType: 'school_expense',
        entityId: id,
        details: {category: d.category, amountGhs: d.amountGhs, vendor: d.vendor.trim()},
      });
      const created = db.prepare('SELECT * FROM school_expenses WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapExpenseRow(created));
    },
  );

  router.delete(
    '/owner/expenses/:expenseId',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'bursar'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT id, amount_ghs, category FROM school_expenses WHERE id = ? AND school_id = ?')
        .get(req.params.expenseId, schoolId) as {id: string; amount_ghs: number; category: string} | undefined;
      if (!existing) {
        res.status(404).json({error: 'Expense record not found'});
        return;
      }
      db.prepare('DELETE FROM school_expenses WHERE id = ? AND school_id = ?').run(req.params.expenseId, schoolId);
      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'expense.deleted',
        entityType: 'school_expense',
        entityId: req.params.expenseId,
        details: {category: existing.category, amountGhs: existing.amount_ghs},
      });
      res.json({ok: true, id: req.params.expenseId});
    },
  );

  // --- GES Regulatory Compliance Report Packet ---
  router.get(
    '/owner/ges-report',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'bursar', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const briefing = buildOwnerBriefing(schoolId);
      const classesRows = db.prepare('SELECT id, level FROM classes WHERE school_id = ?').all(schoolId) as Array<{id: string; level: SchoolLevel}>;
      const studentRows = db
        .prepare(
          `SELECT s.gender, s.curriculum_override, c.level as class_level, c.curriculum as class_curriculum
           FROM students s
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE s.school_id = ? AND s.status = 'active'`,
        )
        .all(schoolId) as Array<Record<string, unknown>>;
      const teachersCount = (
        db.prepare(`SELECT COUNT(*) as c FROM users WHERE school_id = ? AND role = 'teacher' AND COALESCE(status, 'active') = 'active'`).get(schoolId) as {c: number}
      ).c;

      const levelsOrder: SchoolLevel[] = ['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET'];
      const levelMatrix = levelsOrder
        .filter((lvl) => briefing.school.levels.includes(lvl) || studentRows.some((s) => s.class_level === lvl))
        .map((lvl) => {
          const lvlStudents = studentRows.filter((s) => s.class_level === lvl);
          const lvlClasses = briefing.academics.classComparison.filter((c) => c.level === lvl);
          const gradedClasses = lvlClasses.filter((c) => c.gradedEntries > 0);
          const avgScore =
            gradedClasses.length > 0
              ? Number((gradedClasses.reduce((sum, c) => sum + c.averageScore, 0) / gradedClasses.length).toFixed(1))
              : 0;
          return {
            level: lvl,
            classesCount: classesRows.filter((c) => c.level === lvl).length,
            maleCount: lvlStudents.filter((s) => s.gender === 'M').length,
            femaleCount: lvlStudents.filter((s) => s.gender === 'F').length,
            totalCount: lvlStudents.length,
            avgScore,
          };
        });

      const total = Math.max(1, briefing.enrollment.activeStudents);
      const curriculumMatrix = briefing.enrollment.byCurriculum.map((item) => ({
        curriculum: item.curriculum,
        learnersCount: item.count,
        sharePct: Math.round((item.count / total) * 100),
      }));

      const hasTvet = curriculumMatrix.some((c) => c.curriculum === 'TVET/Vocational');
      const packet: GesCompliancePacket = {
        reportRef: `GES-${briefing.school.code}-${briefing.school.academicYear.replace(/\//g, '')}-${briefing.school.activeTerm.replace(/\s+/g, '')}`,
        generatedAt: new Date().toISOString(),
        school: {
          name: briefing.school.name,
          code: briefing.school.code,
          region: briefing.school.region,
          district: briefing.school.district,
          activeTerm: briefing.school.activeTerm,
          academicYear: briefing.school.academicYear,
          curriculumTrack: briefing.school.curriculumTrack,
          gradingLabel: briefing.school.gradingConfig.label,
        },
        summary: {
          totalActiveLearners: briefing.enrollment.activeStudents,
          maleLearners: briefing.enrollment.maleCount,
          femaleLearners: briefing.enrollment.femaleCount,
          teachingStaffCount: teachersCount,
          totalStaffAccounts: briefing.enrollment.staffCount,
          pupilTeacherRatio: briefing.enrollment.pupilTeacherRatio,
          termAttendanceRate: briefing.academics.overallAttendanceRate,
          schoolAverageScore: briefing.academics.schoolAverageScore,
          overallPassRate: briefing.academics.overallPassRate,
          dpaSmsConsentPct: briefing.compliance.dpaSmsConsentRate,
          dpaPhotoConsentPct: briefing.compliance.dpaPhotoConsentRate,
          auditChainVerified: briefing.compliance.auditChainValid,
        },
        levelMatrix,
        curriculumMatrix,
        checklist: [
          {
            item: 'GES / EMIS Termly Enrollment & Gender Parity Return',
            authority: 'GES / NaCCA',
            status: briefing.enrollment.activeStudents > 0 ? 'Compliant' : 'Action Required',
            metric: `${briefing.enrollment.activeStudents} learners (${briefing.enrollment.maleCount}M / ${briefing.enrollment.femaleCount}F)`,
          },
          {
            item: 'NaCCA / GES Continuous Assessment & Terminal Grading Policy',
            authority: 'GES / NaCCA',
            status: briefing.academics.totalGradedRecords > 0 ? 'Compliant' : 'Action Required',
            metric: `${briefing.academics.totalGradedRecords} recorded marks · ${briefing.school.gradingConfig.label}`,
          },
          {
            item: 'Daily Roll Call & Learner Safeguarding Attendance Ledger',
            authority: 'GES / NaCCA',
            status: briefing.academics.overallAttendanceRate >= 80 ? 'Compliant' : 'Action Required',
            metric: `${briefing.academics.overallAttendanceRate}% attendance rate`,
          },
          {
            item: 'Ghana Data Protection Act, 2012 (Act 843) Parent Consent Audit',
            authority: 'Data Protection Act 843',
            status: briefing.compliance.dpaSmsConsentRate >= 80 ? 'Compliant' : 'Action Required',
            metric: `${briefing.compliance.dpaSmsConsentRate}% SMS · ${briefing.compliance.dpaPhotoConsentRate}% Media consent`,
          },
          ...(hasTvet
            ? [
                {
                  item: 'CTVET Competency-Based Training (CBT) Portfolio Readiness',
                  authority: 'CTVET' as const,
                  status: 'Compliant' as const,
                  metric: `${curriculumMatrix.find((c) => c.curriculum === 'TVET/Vocational')?.learnersCount ?? 0} TVET/Vocational learner(s)`,
                },
              ]
            : []),
          {
            item: 'Tamper-Evident Financial & Academic Audit Hash Chain',
            authority: 'Internal Audit',
            status: briefing.compliance.auditChainValid ? 'Compliant' : 'Action Required',
            metric: `${briefing.compliance.auditEntriesCount} verified blocks`,
          },
        ],
      };

      res.json(packet);
    },
  );

  // --- Owner Broadcast Communication Hub ---
  router.get(
    '/owner/broadcasts',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'bursar', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT b.*, c.name as class_name
           FROM owner_broadcasts b
           LEFT JOIN classes c ON b.class_id = c.id AND c.school_id = b.school_id
           WHERE b.school_id = ?
           ORDER BY b.created_at DESC LIMIT 50`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

      const mapped: OwnerBroadcast[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        audience: String(r.audience) as OwnerBroadcast['audience'],
        classId: r.class_id ? String(r.class_id) : null,
        className: r.class_name ? String(r.class_name) : null,
        channels: JSON.parse(String(r.channels_json ?? '["Portal"]')),
        title: String(r.title),
        message: String(r.message),
        recipientCount: Number(r.recipient_count),
        sentBy: String(r.sent_by),
        sentByRole: String(r.sent_by_role) as UserRole,
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/owner/broadcasts',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        audience: z.enum(['all_school', 'all_staff', 'teachers', 'parents', 'students', 'class']),
        classId: z.string().nullable().optional(),
        channels: z.array(z.enum(['Portal', 'SMS', 'WhatsApp', 'Email'])).min(1),
        title: z.string().min(3).max(160),
        message: z.string().min(5).max(2000),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid broadcast payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      if (d.audience === 'class' && !d.classId) {
        res.status(400).json({error: 'classId is required when broadcasting to a specific class'});
        return;
      }
      let resolvedClassName: string | null = null;
      if (d.classId) {
        const cls = db
          .prepare('SELECT id, name FROM classes WHERE id = ? AND school_id = ?')
          .get(d.classId, schoolId) as {id: string; name: string} | undefined;
        if (!cls) {
          res.status(400).json({error: 'Selected class does not belong to this school'});
          return;
        }
        resolvedClassName = cls.name;
      }

      const activeStudents = db
        .prepare(`SELECT id, class_id, dpa_consent_sms FROM students WHERE school_id = ? AND status = 'active'`)
        .all(schoolId) as Array<{id: string; class_id: string; dpa_consent_sms: number}>;
      const activeUsers = db
        .prepare(`SELECT role FROM users WHERE school_id = ? AND COALESCE(status, 'active') = 'active'`)
        .all(schoolId) as Array<{role: string}>;

      const smsNeeded = d.channels.includes('SMS') || d.channels.includes('WhatsApp');
      let recipientCount = 0;
      if (d.audience === 'all_staff') {
        recipientCount = activeUsers.filter((u) => !['parent', 'student'].includes(u.role)).length;
      } else if (d.audience === 'teachers') {
        recipientCount = activeUsers.filter((u) => u.role === 'teacher').length;
      } else if (d.audience === 'parents') {
        recipientCount = smsNeeded ? activeStudents.filter((s) => Boolean(s.dpa_consent_sms)).length : activeStudents.length;
      } else if (d.audience === 'students') {
        recipientCount = activeStudents.length;
      } else if (d.audience === 'class') {
        const classStudents = activeStudents.filter((s) => s.class_id === d.classId);
        recipientCount = smsNeeded ? classStudents.filter((s) => Boolean(s.dpa_consent_sms)).length : classStudents.length;
      } else {
        const staffN = activeUsers.filter((u) => !['parent', 'student'].includes(u.role)).length;
        const familyN = smsNeeded ? activeStudents.filter((s) => Boolean(s.dpa_consent_sms)).length : activeStudents.length;
        recipientCount = staffN + familyN;
      }

      const id = `bc_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO owner_broadcasts (id, school_id, audience, class_id, channels_json, title, message, recipient_count, sent_by, sent_by_role, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.audience,
        d.audience === 'class' ? d.classId ?? null : null,
        JSON.stringify(d.channels),
        d.title.trim(),
        d.message.trim(),
        recipientCount,
        req.auth!.fullName,
        req.auth!.role,
        now,
      );

      if (d.channels.includes('Portal') && ['all_school', 'parents', 'students', 'class'].includes(d.audience)) {
        const annId = `ann_${crypto.randomUUID().slice(0, 8)}`;
        const annScope = d.audience === 'class' ? 'class' : 'school';
        db.prepare(
          `INSERT INTO announcements (id, school_id, scope, class_id, title, category, body, author_name, author_role, published_at, pinned)
           VALUES (?, ?, ?, ?, ?, 'Urgent', ?, ?, ?, ?, 1)`,
        ).run(
          annId,
          schoolId,
          annScope,
          annScope === 'class' ? d.classId ?? null : null,
          d.title.trim(),
          d.message.trim(),
          req.auth!.fullName,
          req.auth!.role,
          now,
        );
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'broadcast.dispatched',
        entityType: 'owner_broadcast',
        entityId: id,
        details: {audience: d.audience, channels: d.channels, recipientCount},
      });

      res.status(201).json({
        id,
        schoolId,
        audience: d.audience,
        classId: d.audience === 'class' ? d.classId ?? null : null,
        className: resolvedClassName,
        channels: d.channels,
        title: d.title.trim(),
        message: d.message.trim(),
        recipientCount,
        sentBy: req.auth!.fullName,
        sentByRole: req.auth!.role,
        createdAt: now,
      });
    },
  );

  // --- Hierarchical Staff Role Assignment & Proprietor Delegation ---
  router.get(
    '/staff-assignments',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'school_admin', 'bursar'),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT * FROM staff_assignment_requests WHERE school_id = ? ORDER BY requested_at DESC`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapStaffAssignmentRow));
    },
  );

  router.post(
    '/staff-assignments',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        actionType: z.enum(['new_account', 'role_change']).default('new_account'),
        targetUserId: z.string().optional(),
        fullName: z.string().min(2).max(120).optional(),
        email: z.string().email().optional(),
        phone: z.string().min(8).max(20).optional(),
        password: z.string().min(6).max(120).optional(),
        requestedRole: z.enum(['proprietor', 'head_principal', 'school_admin', 'bursar', 'teacher', 'proctor']),
        assignedClassIds: z.array(z.string()).default([]),
        rationale: z.string().max(400).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid staff assignment request payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      for (const cid of d.assignedClassIds) {
        const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(cid, schoolId);
        if (!cls) {
          res.status(400).json({error: `Class ${cid} does not belong to this school`});
          return;
        }
      }

      let fullName = '';
      let email = '';
      let phone = '';
      let passwordHash: string | null = null;
      let previousRole: UserRole | null = null;
      let targetUserId: string | null = null;

      if (d.actionType === 'role_change') {
        if (!d.targetUserId) {
          res.status(400).json({error: 'targetUserId is required for a staff role change request'});
          return;
        }
        const target = db
          .prepare('SELECT * FROM users WHERE id = ? AND school_id = ?')
          .get(d.targetUserId, schoolId) as Record<string, unknown> | undefined;
        if (!target) {
          res.status(404).json({error: 'Target user not found in this school'});
          return;
        }
        const currentRole = String(target.role) as UserRole;
        if (isFamilyPortalRole(currentRole)) {
          res.status(403).json({
            error: 'Parent and Student portal accounts cannot be reassigned via staff role requests.',
          });
          return;
        }
        if (currentRole === d.requestedRole) {
          res.status(400).json({error: 'Target staff member already holds that role'});
          return;
        }
        targetUserId = String(target.id);
        fullName = String(target.full_name);
        email = String(target.email);
        phone = String(target.phone);
        previousRole = currentRole;
      } else {
        if (!d.fullName || !d.email || !d.phone || !d.password) {
          res.status(400).json({error: 'fullName, email, phone, and password are required for new staff nominations'});
          return;
        }
        const emailLower = d.email.trim().toLowerCase();
        const dupUser = db
          .prepare('SELECT id FROM users WHERE school_id = ? AND LOWER(email) = LOWER(?)')
          .get(schoolId, emailLower);
        if (dupUser) {
          res.status(409).json({error: `Email ${emailLower} is already active in this school`});
          return;
        }
        const dupPending = db
          .prepare(
            `SELECT id FROM staff_assignment_requests
             WHERE school_id = ? AND LOWER(email) = LOWER(?) AND status IN ('pending_dual_validation', 'validated_partial', 'ready_for_proprietor')`,
          )
          .get(schoolId, emailLower);
        if (dupPending) {
          res.status(409).json({error: `A pending staff assignment request already exists for ${emailLower}`});
          return;
        }
        fullName = d.fullName.trim();
        email = emailLower;
        phone = d.phone.trim();
        passwordHash = hashPassword(d.password);
      }

      const now = new Date().toISOString();
      const id = `sar_${crypto.randomUUID().slice(0, 10)}`;
      const callerRole = req.auth!.role;
      const isHead = callerRole === 'head_principal';
      const isAdminIt = callerRole === 'school_admin';

      const principalBy = isHead ? req.auth!.fullName : null;
      const principalAt = isHead ? now : null;
      const principalNote = isHead ? d.rationale.trim() || 'Initiated & validated by Head / Principal' : '';

      const adminBy = isAdminIt ? req.auth!.fullName : null;
      const adminAt = isAdminIt ? now : null;
      const adminNote = isAdminIt ? d.rationale.trim() || 'Initiated & validated by Administrator / IT Office' : '';

      const initialStatus: StaffAssignmentStatus =
        isHead || isAdminIt ? 'validated_partial' : 'pending_dual_validation';

      db.prepare(
        `INSERT INTO staff_assignment_requests (
           id, school_id, action_type, target_user_id, full_name, email, phone, password_hash,
           requested_role, previous_role, assigned_class_ids_json, rationale, status,
           requested_by_id, requested_by_name, requested_by_role, requested_at,
           principal_validated_by, principal_validated_at, principal_note,
           admin_it_validated_by, admin_it_validated_at, admin_it_note
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.actionType,
        targetUserId,
        fullName,
        email,
        phone,
        passwordHash,
        d.requestedRole,
        previousRole,
        JSON.stringify(d.assignedClassIds),
        d.rationale.trim(),
        initialStatus,
        req.auth!.id,
        req.auth!.fullName,
        req.auth!.role,
        now,
        principalBy,
        principalAt,
        principalNote,
        adminBy,
        adminAt,
        adminNote,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'staff_assignment.requested',
        entityType: 'staff_assignment_request',
        entityId: id,
        details: {actionType: d.actionType, requestedRole: d.requestedRole, fullName, initialStatus},
      });

      const created = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(id, schoolId) as Record<string, unknown>;
      res.status(201).json(mapStaffAssignmentRow(created));
    },
  );

  router.patch(
    '/staff-assignments/:requestId/validate',
    requireAuth,
    requireRole('head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({note: z.string().max(300).optional()});
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid validation payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const requestId = String(req.params.requestId);
      const existing = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Staff assignment request not found'});
        return;
      }
      if (existing.status === 'approved' || existing.status === 'rejected') {
        res.status(409).json({error: `Staff assignment request is already ${String(existing.status)}`});
        return;
      }

      const now = new Date().toISOString();
      const note = parsed.data.note?.trim() ?? '';
      let principalBy = existing.principal_validated_by ? String(existing.principal_validated_by) : null;
      let principalAt = existing.principal_validated_at ? String(existing.principal_validated_at) : null;
      let principalNote = String(existing.principal_note ?? '');
      let adminBy = existing.admin_it_validated_by ? String(existing.admin_it_validated_by) : null;
      let adminAt = existing.admin_it_validated_at ? String(existing.admin_it_validated_at) : null;
      let adminNote = String(existing.admin_it_note ?? '');

      if (req.auth!.role === 'head_principal') {
        if (principalAt) {
          res.status(409).json({error: 'Head / Principal validation has already been recorded for this request'});
          return;
        }
        principalBy = req.auth!.fullName;
        principalAt = now;
        principalNote = note || 'Validated by Head / Principal';
      } else {
        if (adminAt) {
          res.status(409).json({error: 'Administrator / IT Office validation has already been recorded for this request'});
          return;
        }
        adminBy = req.auth!.fullName;
        adminAt = now;
        adminNote = note || 'Validated by Administrator / IT Office';
      }

      const bothValidated = Boolean(principalAt && adminAt);
      const schoolRow = db
        .prepare('SELECT staff_approval_delegated FROM schools WHERE id = ?')
        .get(schoolId) as {staff_approval_delegated?: number} | undefined;
      const isDelegated = Boolean(schoolRow?.staff_approval_delegated);

      try {
        db.transaction(() => {
          const nextStatus: StaffAssignmentStatus = bothValidated
            ? isDelegated
              ? 'approved'
              : 'ready_for_proprietor'
            : 'validated_partial';

          db.prepare(
            `UPDATE staff_assignment_requests
             SET principal_validated_by = ?, principal_validated_at = ?, principal_note = ?,
                 admin_it_validated_by = ?, admin_it_validated_at = ?, admin_it_note = ?,
                 status = ?
             WHERE id = ? AND school_id = ?`,
          ).run(
            principalBy,
            principalAt,
            principalNote,
            adminBy,
            adminAt,
            adminNote,
            nextStatus,
            requestId,
            schoolId,
          );

          appendAuditLog(db, {
            schoolId,
            actorId: req.auth!.id,
            actorName: req.auth!.fullName,
            actorRole: req.auth!.role,
            action:
              req.auth!.role === 'head_principal'
                ? 'staff_assignment.principal_validated'
                : 'staff_assignment.admin_it_validated',
            entityType: 'staff_assignment_request',
            entityId: requestId,
            details: {bothValidated, isDelegated, note},
          });

          if (bothValidated && isDelegated) {
            const refreshed = db
              .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
              .get(requestId, schoolId) as Record<string, unknown>;
            activateStaffAssignmentTx(
              db,
              refreshed,
              schoolId,
              req.auth!,
              `Delegated Authority (${principalBy} & ${adminBy})`,
              'delegated',
            );
          }
        })();
      } catch (err) {
        res.status(409).json({error: err instanceof Error ? err.message : 'Unable to finalize delegated staff assignment'});
        return;
      }

      const updated = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown>;
      res.json(mapStaffAssignmentRow(updated));
    },
  );

  router.patch(
    '/staff-assignments/:requestId/approve',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const requestId = String(req.params.requestId);
      const existing = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Staff assignment request not found'});
        return;
      }
      if (existing.status === 'approved' || existing.status === 'rejected') {
        res.status(409).json({error: `Staff assignment request is already ${String(existing.status)}`});
        return;
      }

      if (!existing.principal_validated_at || !existing.admin_it_validated_at) {
        res.status(400).json({
          error:
            'Staff assignment must be validated by both Head / Principal and Administrator / IT Office before final approval.',
        });
        return;
      }

      const isOwner = req.auth!.role === 'proprietor' || req.auth!.role === 'school_owner';
      const schoolRow = db
        .prepare('SELECT staff_approval_delegated FROM schools WHERE id = ?')
        .get(schoolId) as {staff_approval_delegated?: number} | undefined;
      const isDelegated = Boolean(schoolRow?.staff_approval_delegated);

      if (!isOwner && !isDelegated) {
        res.status(403).json({
          error:
            'Final staff approval requires the Proprietor unless staff approval authority has been delegated to the Head / Principal and Administrator / IT Office.',
        });
        return;
      }

      try {
        db.transaction(() => {
          activateStaffAssignmentTx(
            db,
            existing,
            schoolId,
            req.auth!,
            isOwner ? req.auth!.fullName : `Delegated: ${req.auth!.fullName}`,
            isOwner ? 'proprietor' : 'delegated',
          );
        })();
      } catch (err) {
        res.status(409).json({error: err instanceof Error ? err.message : 'Unable to activate staff assignment'});
        return;
      }

      const updated = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown>;
      res.json(mapStaffAssignmentRow(updated));
    },
  );

  router.patch(
    '/staff-assignments/:requestId/reject',
    requireAuth,
    requireRole('proprietor', 'school_owner', 'head_principal', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({reason: z.string().min(3).max(400)});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Please provide a rejection reason (at least 3 characters)'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const requestId = String(req.params.requestId);
      const existing = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Staff assignment request not found'});
        return;
      }
      if (existing.status === 'approved' || existing.status === 'rejected') {
        res.status(409).json({error: `Staff assignment request is already ${String(existing.status)}`});
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE staff_assignment_requests
         SET status = 'rejected', rejected_by = ?, rejected_at = ?, rejection_reason = ?
         WHERE id = ? AND school_id = ?`,
      ).run(req.auth!.fullName, now, parsed.data.reason.trim(), requestId, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'staff_assignment.rejected',
        entityType: 'staff_assignment_request',
        entityId: requestId,
        details: {reason: parsed.data.reason.trim()},
      });

      const updated = db
        .prepare('SELECT * FROM staff_assignment_requests WHERE id = ? AND school_id = ?')
        .get(requestId, schoolId) as Record<string, unknown>;
      res.json(mapStaffAssignmentRow(updated));
    },
  );

  router.patch(
    '/owner/staff-delegation',
    requireAuth,
    requireRole('proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({delegated: z.boolean()});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid delegation payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const now = new Date().toISOString();
      const delegated = parsed.data.delegated;

      db.prepare(
        `UPDATE schools
         SET staff_approval_delegated = ?, staff_approval_delegated_by = ?, staff_approval_delegated_at = ?
         WHERE id = ?`,
      ).run(delegated ? 1 : 0, delegated ? req.auth!.fullName : null, delegated ? now : null, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: delegated ? 'staff_delegation.enabled' : 'staff_delegation.revoked',
        entityType: 'school',
        entityId: schoolId,
        details: {delegated, delegatedTo: ['head_principal', 'school_admin']},
      });

      const updated = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>;
      res.json({school: mapSchoolRow(updated)});
    },
  );

  // --- Teachers Hub: All 17 Faculty Command & Classroom Operations ---
  function resolveAssessmentGradingEngine(params: {
    schoolConfig: GradingConfig;
    schoolTrack: string;
    classCurriculum?: string | null;
    classLevel?: string | null;
    assessments: Array<Record<string, unknown>>;
    explicitFramework?: CurriculumFrameworkId;
  }): {effectiveFramework: CurriculumFrameworkId; effectiveConfig: GradingConfig} {
    const taggedFramework = [...params.assessments]
      .reverse()
      .map((a) => (a.curriculum_framework ? String(a.curriculum_framework) : ''))
      .find((fw) => isCurriculumFrameworkId(fw));

    const effectiveFramework = resolveCurriculumFramework({
      explicitFramework: params.explicitFramework ?? taggedFramework ?? null,
      classCurriculum: params.classCurriculum ?? null,
      classLevel: params.classLevel ?? null,
      schoolCurriculumTrack: params.schoolTrack,
      schoolPreset: params.schoolConfig.preset,
    });

    const fwDef = CURRICULUM_FRAMEWORK_MAP[effectiveFramework];
    const shouldKeepSchoolConfig =
      params.schoolConfig.preset === fwDef.gradingPreset ||
      (params.schoolConfig.preset === 'custom' && !params.explicitFramework && !taggedFramework);

    const effectiveConfig = shouldKeepSchoolConfig
      ? params.schoolConfig
      : GRADING_PRESETS[fwDef.gradingPreset];

    return {effectiveFramework, effectiveConfig};
  }

  function recalculateClassSubjectGradesTx(
    schoolId: string,
    classId: string,
    subject: string,
    term: string,
    academicYear: string,
    actorName: string,
    explicitFramework?: CurriculumFrameworkId,
  ): Array<Record<string, unknown>> {
    const schoolRow = db.prepare('SELECT grading_config_json, curriculum_track FROM schools WHERE id = ?').get(schoolId) as {
      grading_config_json: string;
      curriculum_track: string;
    };
    const schoolConfig = JSON.parse(schoolRow.grading_config_json) as GradingConfig;
    const classRow = db
      .prepare('SELECT curriculum, level FROM classes WHERE id = ? AND school_id = ?')
      .get(classId, schoolId) as {curriculum: string; level: string} | undefined;

    const assessments = db
      .prepare(
        `SELECT * FROM teacher_assessments
         WHERE school_id = ? AND class_id = ? AND subject = ? AND term = ? AND academic_year = ?`,
      )
      .all(schoolId, classId, subject, term, academicYear) as Array<Record<string, unknown>>;

    if (assessments.length === 0) return [];

    const {effectiveFramework, effectiveConfig} = resolveAssessmentGradingEngine({
      schoolConfig,
      schoolTrack: schoolRow.curriculum_track,
      classCurriculum: classRow?.curriculum ?? null,
      classLevel: classRow?.level ?? null,
      assessments,
      explicitFramework,
    });
    const fwRule = CURRICULUM_FRAMEWORK_MAP[effectiveFramework].assessmentRule;

    const assessIds = assessments.map((a) => String(a.id));
    const placeholders = assessIds.map(() => '?').join(', ');
    const scoreRows = db
      .prepare(`SELECT * FROM teacher_assessment_scores WHERE school_id = ? AND assessment_id IN (${placeholders})`)
      .all(schoolId, ...assessIds) as Array<Record<string, unknown>>;

    const byStudent = new Map<string, Map<string, {score: number; remark: string}>>();
    for (const sr of scoreRows) {
      const sid = String(sr.student_id);
      if (!byStudent.has(sid)) byStudent.set(sid, new Map());
      byStudent.get(sid)!.set(String(sr.assessment_id), {
        score: Number(sr.score),
        remark: String(sr.remark ?? ''),
      });
    }

    const bucketAItems = assessments.filter(
      (a) => resolveBucketForAssessment(effectiveFramework, String(a.assessment_type) as TeacherAssessmentType) === 'A',
    );
    const bucketBItems = assessments.filter(
      (a) => resolveBucketForAssessment(effectiveFramework, String(a.assessment_type) as TeacherAssessmentType) === 'B',
    );
    const now = new Date().toISOString();

    for (const [studentId, scoreMap] of byStudent.entries()) {
      const existingGrade = db
        .prepare(
          `SELECT * FROM grades WHERE school_id = ? AND student_id = ? AND subject = ? AND term = ? AND academic_year = ?`,
        )
        .get(schoolId, studentId, subject, term, academicYear) as Record<string, unknown> | undefined;

      let caWeighted = 0;
      let caWeightSum = 0;
      for (const a of bucketAItems) {
        const entry = scoreMap.get(String(a.id));
        if (!entry) continue;
        const pct = (entry.score / Math.max(1, Number(a.max_score))) * 100;
        const w = Math.max(1, Number(a.weight_pct || 1));
        caWeighted += pct * w;
        caWeightSum += w;
      }

      let exWeighted = 0;
      let exWeightSum = 0;
      let latestExamRemark = '';
      for (const a of bucketBItems) {
        const entry = scoreMap.get(String(a.id));
        if (!entry) continue;
        const pct = (entry.score / Math.max(1, Number(a.max_score))) * 100;
        const w = Math.max(1, Number(a.weight_pct || 1));
        exWeighted += pct * w;
        exWeightSum += w;
        if (entry.remark) latestExamRemark = entry.remark;
      }

      const caPct = caWeightSum > 0 ? caWeighted / caWeightSum : null;
      const exPct = exWeightSum > 0 ? exWeighted / exWeightSum : null;

      const classScore =
        caPct !== null
          ? Math.round(((caPct / 100) * effectiveConfig.maxClassScore) * 10) / 10
          : Math.min(effectiveConfig.maxClassScore, Number(existingGrade?.class_score ?? 0));
      const examScore =
        exPct !== null
          ? Math.round(((exPct / 100) * effectiveConfig.maxExamScore) * 10) / 10
          : Math.min(effectiveConfig.maxExamScore, Number(existingGrade?.exam_score ?? 0));

      let computed = computeGradeFromScores(classScore, examScore, effectiveConfig);
      if (
        fwRule.requireBucketAPassFloorPct !== null &&
        caPct !== null &&
        caPct < fwRule.requireBucketAPassFloorPct
      ) {
        computed = {
          ...computed,
          gradeLetter: 'NYC',
          gradeRemark: `Not Yet Competent (Practical ${Math.round(caPct * 10) / 10}% < ${fwRule.requireBucketAPassFloorPct}% mandatory pass)`,
          passed: false,
        };
      }

      const remark =
        latestExamRemark ||
        String(existingGrade?.teacher_remark ?? `Calculated via ${CURRICULUM_FRAMEWORK_MAP[effectiveFramework].shortName}`);

      if (existingGrade) {
        db.prepare(
          `UPDATE grades
           SET class_id = ?, class_score = ?, exam_score = ?, total_score = ?, grade_letter = ?, grade_remark = ?,
               teacher_remark = ?, recorded_by = ?, curriculum_framework = ?, grading_rule_label = ?,
               version = version + 1, updated_at = ?
           WHERE id = ? AND school_id = ?`,
        ).run(
          classId,
          classScore,
          examScore,
          computed.totalScore,
          computed.gradeLetter,
          computed.gradeRemark,
          remark,
          actorName,
          effectiveFramework,
          effectiveConfig.label,
          now,
          String(existingGrade.id),
          schoolId,
        );
      } else {
        db.prepare(
          `INSERT INTO grades (
             id, school_id, student_id, class_id, subject, term, academic_year,
             class_score, exam_score, total_score, grade_letter, grade_remark, teacher_remark,
             recorded_by, curriculum_framework, grading_rule_label, version, updated_at
           )
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        ).run(
          `grd_${crypto.randomUUID().slice(0, 10)}`,
          schoolId,
          studentId,
          classId,
          subject,
          term,
          academicYear,
          classScore,
          examScore,
          computed.totalScore,
          computed.gradeLetter,
          computed.gradeRemark,
          remark,
          actorName,
          effectiveFramework,
          effectiveConfig.label,
          now,
        );
      }
    }

    return db
      .prepare(
        `SELECT g.*, s.first_name || ' ' || s.last_name as student_name, s.student_code
         FROM grades g
         JOIN students s ON g.student_id = s.id AND s.school_id = g.school_id
         WHERE g.school_id = ? AND g.class_id = ? AND g.subject = ? AND g.term = ? AND g.academic_year = ?
         ORDER BY s.last_name, s.first_name`,
      )
      .all(schoolId, classId, subject, term, academicYear) as Array<Record<string, unknown>>;
  }

  function getTeacherProfileForUser(userId: string, schoolId: string): TeacherDepartmentProfile {
    const userRow = db
      .prepare('SELECT id, school_id, full_name, email, phone, assigned_class_ids_json FROM users WHERE id = ? AND school_id = ?')
      .get(userId, schoolId) as Record<string, unknown> | undefined;
    const prof = db
      .prepare('SELECT * FROM teacher_profiles WHERE user_id = ? AND school_id = ?')
      .get(userId, schoolId) as Record<string, unknown> | undefined;
    const assignedIds = userRow ? (JSON.parse(String(userRow.assigned_class_ids_json ?? '[]')) as string[]) : [];
    const homeroomId = prof?.homeroom_class_id ? String(prof.homeroom_class_id) : assignedIds[0] ?? null;
    const homeroomClass = homeroomId
      ? (db.prepare('SELECT name FROM classes WHERE id = ? AND school_id = ?').get(homeroomId, schoolId) as {name: string} | undefined)
      : undefined;

    return {
      userId,
      schoolId,
      fullName: userRow ? String(userRow.full_name) : 'Faculty Member',
      email: userRow ? String(userRow.email) : '',
      phone: userRow ? String(userRow.phone) : '',
      staffCode: prof?.staff_code ? String(prof.staff_code) : `STF-${userId.slice(-4).toUpperCase()}`,
      department: prof?.department ? String(prof.department) : 'General Teaching Faculty',
      specialization: prof?.specialization ? String(prof.specialization) : 'Core Curriculum Instruction',
      qualification: prof?.qualification ? String(prof.qualification) : 'NTC Registered Educator',
      officeRoom: prof?.office_room ? String(prof.office_room) : 'Main Staffroom',
      homeroomClassId: homeroomId,
      homeroomClassName: homeroomClass?.name ?? null,
      bio: prof?.bio ? String(prof.bio) : '',
      updatedAt: prof?.updated_at ? String(prof.updated_at) : new Date().toISOString(),
    };
  }

  router.get(
    '/teacher/overview',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const userId = req.auth!.id;
      const classRows = db
        .prepare('SELECT * FROM classes WHERE school_id = ? ORDER BY level, name')
        .all(schoolId) as Array<Record<string, unknown>>;
      const slotRows = db
        .prepare('SELECT * FROM timetable_slots WHERE school_id = ?')
        .all(schoolId) as Array<Record<string, unknown>>;
      const gradeSubjects = db
        .prepare('SELECT DISTINCT class_id, subject FROM grades WHERE school_id = ?')
        .all(schoolId) as Array<{class_id: string; subject: string}>;
      const studentCounts = db
        .prepare(`SELECT class_id, COUNT(*) as c FROM students WHERE school_id = ? AND status = 'active' GROUP BY class_id`)
        .all(schoolId) as Array<{class_id: string; c: number}>;
      const countMap = new Map(studentCounts.map((r) => [r.class_id, Number(r.c)]));

      const isTeacherRole = req.auth!.role === 'teacher';
      const assignedIds = new Set(req.auth!.assignedClassIds);

      const schoolMeta = db
        .prepare('SELECT curriculum_track, grading_config_json FROM schools WHERE id = ?')
        .get(schoolId) as {curriculum_track?: string; grading_config_json?: string} | undefined;
      const schoolPreset = schoolMeta?.grading_config_json
        ? (JSON.parse(schoolMeta.grading_config_json) as GradingConfig).preset
        : undefined;

      const levelRank: Record<SchoolLevel, number> = {
        Nursery: 0,
        KG: 1,
        Primary: 2,
        JHS: 3,
        SHS: 4,
        TVET: 5,
      };
      classRows.sort((a, b) => {
        const ra = levelRank[String(a.level) as SchoolLevel] ?? 9;
        const rb = levelRank[String(b.level) as SchoolLevel] ?? 9;
        if (ra !== rb) return ra - rb;
        return String(a.name).localeCompare(String(b.name));
      });

      const classSubjects: TeacherClassSubjectOption[] = [];
      const seenKeys = new Set<string>();

      for (const cls of classRows) {
        const cid = String(cls.id);
        const classSlots = slotRows.filter((s) => String(s.class_id) === cid);
        const teachesSlotInClass = classSlots.some((s) => String(s.teacher_name) === req.auth!.fullName);
        const isAssignedClass =
          !isTeacherRole ||
          assignedIds.size === 0 ||
          assignedIds.has(cid) ||
          String(cls.teacher_id ?? '') === userId ||
          teachesSlotInClass;

        if (!isAssignedClass) continue;

        const candidateSubjects = new Set<string>();
        for (const s of classSlots) {
          if (!isTeacherRole || String(s.teacher_name) === req.auth!.fullName || classSlots.length <= 1) {
            candidateSubjects.add(String(s.subject));
          }
        }
        for (const g of gradeSubjects) {
          if (g.class_id === cid && (!isTeacherRole || assignedIds.has(cid) || String(cls.teacher_id ?? '') === userId)) {
            candidateSubjects.add(g.subject);
          }
        }
        if (candidateSubjects.size === 0) {
          const cur = resolveCurriculum(null, cls.curriculum);
          candidateSubjects.add(
            cur === 'TVET/Vocational'
              ? 'Applied Vocational Practice'
              : cur === 'International'
                ? 'Cambridge Mathematics'
                : 'Core Mathematics',
          );
        }

        const resolvedClsCurr = resolveCurriculum(null, cls.curriculum);
        const resolvedClsLvl = String(cls.level) as SchoolLevel;
        const resolvedFramework = resolveCurriculumFramework({
          classCurriculum: resolvedClsCurr,
          classLevel: resolvedClsLvl,
          schoolCurriculumTrack: schoolMeta?.curriculum_track ?? null,
          schoolPreset,
        });

        for (const subject of candidateSubjects) {
          const key = `${cid}::${subject}`;
          if (seenKeys.has(key)) continue;
          seenKeys.add(key);
          const matchingSlots = classSlots.filter((s) => String(s.subject) === subject);
          classSubjects.push({
            key,
            classId: cid,
            className: String(cls.name),
            level: resolvedClsLvl,
            curriculum: resolvedClsCurr,
            curriculumFramework: resolvedFramework,
            programme: cls.programme ? String(cls.programme) : undefined,
            subject,
            studentCount: countMap.get(cid) ?? 0,
            isHomeroom: String(cls.teacher_id ?? '') === userId || assignedIds.has(cid),
            room: matchingSlots[0] ? String(matchingSlots[0].room) : 'Assigned Classroom',
            periodsPerWeek: Math.max(1, matchingSlots.length),
          });
        }
      }

      const departmentProfile = getTeacherProfileForUser(userId, schoolId);
      const unreadParentMessages = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM parent_messages
             WHERE school_id = ? AND sender_role = 'parent' AND is_read = 0
             ${isTeacherRole ? 'AND teacher_user_id = ?' : ''}`,
          )
          .get(...(isTeacherRole ? [schoolId, userId] : [schoolId])) as {c: number}
      ).c;

      const pendingSubmissionsCount = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM homework_submissions
             WHERE school_id = ? AND status IN ('submitted', 'late') AND score IS NULL`,
          )
          .get(schoolId) as {c: number}
      ).c;

      const pendingCpdCount = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM teacher_cpd_records
             WHERE school_id = ? AND status = 'pending_approval'
             ${isTeacherRole ? 'AND teacher_user_id = ?' : ''}`,
          )
          .get(...(isTeacherRole ? [schoolId, userId] : [schoolId])) as {c: number}
      ).c;

      const pendingLeaveCount = (
        db
          .prepare(
            `SELECT COUNT(*) as c FROM teacher_leave_requests
             WHERE school_id = ? AND status = 'pending_principal'
             ${isTeacherRole ? 'AND teacher_user_id = ?' : ''}`,
          )
          .get(...(isTeacherRole ? [schoolId, userId] : [schoolId])) as {c: number}
      ).c;

      res.json({
        classSubjects,
        departmentProfile,
        unreadParentMessages,
        pendingSubmissionsCount,
        pendingCpdCount,
        pendingLeaveCount,
      });
    },
  );

  router.post(
    '/teacher/activate-class-subject',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        curriculumFramework: z.string().min(2),
        classId: z.string().optional(),
        className: z.string().min(2).max(80),
        level: z.enum(['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET']),
        programme: z.string().max(100).optional(),
        subject: z.string().min(2).max(80),
        room: z.string().max(60).optional(),
        periodsPerWeek: z.coerce.number().int().min(1).max(10).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Provide a valid curriculum, class level, and subject (min 2 chars).', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      if (!isCurriculumFrameworkId(d.curriculumFramework)) {
        res.status(400).json({error: 'Unsupported curriculum framework.'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const fwDef = CURRICULUM_FRAMEWORK_MAP[d.curriculumFramework];
      const cleanClassName = d.className.trim();
      const cleanSubject = d.subject.trim();
      const cleanProgramme = d.programme?.trim() || '';
      const cleanRoom = d.room?.trim() || '';
      const desiredPeriods = d.periodsPerWeek ?? 1;
      const schoolRow = db
        .prepare('SELECT academic_year FROM schools WHERE id = ?')
        .get(schoolId) as {academic_year?: string} | undefined;
      const academicYear = schoolRow?.academic_year || '2026/2027';

      let targetClassId = '';
      let targetClassName = cleanClassName;
      let targetLevel: SchoolLevel = d.level;
      let targetCurriculum: ClassCurriculum = fwDef.classCurriculum;
      let targetProgramme = cleanProgramme;
      let targetSubject = cleanSubject;
      let targetRoom = cleanRoom || `${cleanClassName} Room`;
      let createdClass = false;

      db.transaction(() => {
        let clsRow: Record<string, unknown> | undefined;
        if (d.classId) {
          clsRow = db
            .prepare('SELECT * FROM classes WHERE id = ? AND school_id = ?')
            .get(d.classId, schoolId) as Record<string, unknown> | undefined;
        }
        if (!clsRow) {
          clsRow = db
            .prepare('SELECT * FROM classes WHERE school_id = ? AND LOWER(name) = LOWER(?)')
            .get(schoolId, cleanClassName) as Record<string, unknown> | undefined;
        }

        if (clsRow) {
          targetClassId = String(clsRow.id);
          targetClassName = String(clsRow.name);
          targetLevel = String(clsRow.level) as SchoolLevel;
          targetCurriculum = resolveCurriculum(null, clsRow.curriculum);
          const existingProg = String(clsRow.programme ?? '').trim();
          if (cleanProgramme && !existingProg) {
            db.prepare('UPDATE classes SET programme = ? WHERE id = ? AND school_id = ?').run(
              cleanProgramme,
              targetClassId,
              schoolId,
            );
            targetProgramme = cleanProgramme;
          } else {
            targetProgramme = cleanProgramme || existingProg;
          }
        } else {
          targetClassId = `cls_${crypto.randomUUID().slice(0, 8)}`;
          createdClass = true;
          db.prepare(
            `INSERT INTO classes (id, school_id, name, level, curriculum, programme, stream, teacher_id, academic_year)
             VALUES (?, ?, ?, ?, ?, ?, 'A', ?, ?)`,
          ).run(
            targetClassId,
            schoolId,
            cleanClassName,
            d.level,
            fwDef.classCurriculum,
            cleanProgramme,
            req.auth!.id,
            academicYear,
          );
        }

        targetRoom = cleanRoom || `${targetClassName} Room`;

        const existingSlot = db
          .prepare(
            `SELECT id, subject, room FROM timetable_slots
             WHERE school_id = ? AND class_id = ? AND LOWER(subject) = LOWER(?) AND teacher_name = ?`,
          )
          .get(schoolId, targetClassId, cleanSubject, req.auth!.fullName) as
          | {id: string; subject: string; room: string}
          | undefined;

        if (existingSlot) {
          targetSubject = existingSlot.subject;
          if (cleanRoom) {
            db.prepare('UPDATE timetable_slots SET room = ? WHERE id = ? AND school_id = ?').run(
              cleanRoom,
              existingSlot.id,
              schoolId,
            );
            targetRoom = cleanRoom;
          } else {
            targetRoom = existingSlot.room;
          }
        } else {
          const weekdays = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
          const insertStmt = db.prepare(
            `INSERT INTO timetable_slots (id, school_id, class_id, day_of_week, start_time, end_time, subject, teacher_name, room)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          );
          for (let i = 0; i < desiredPeriods; i++) {
            const day = weekdays[i % weekdays.length];
            const hour = 8 + Math.floor(i / weekdays.length);
            const start = `${String(hour).padStart(2, '0')}:00`;
            const end = `${String(hour + 1).padStart(2, '0')}:00`;
            insertStmt.run(
              `tt_${crypto.randomUUID().slice(0, 8)}`,
              schoolId,
              targetClassId,
              day,
              start,
              end,
              cleanSubject,
              req.auth!.fullName,
              targetRoom,
            );
          }
        }

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'teacher.class_subject_activated',
          entityType: 'class',
          entityId: targetClassId,
          details: {
            curriculumFramework: d.curriculumFramework,
            className: targetClassName,
            level: targetLevel,
            programme: targetProgramme || undefined,
            subject: targetSubject,
            room: targetRoom,
            periodsPerWeek: desiredPeriods,
            createdClass,
          },
        });
      })();

      res.status(createdClass ? 201 : 200).json({
        ok: true,
        key: `${targetClassId}::${targetSubject}`,
        classId: targetClassId,
        className: targetClassName,
        level: targetLevel,
        curriculum: targetCurriculum,
        curriculumFramework: d.curriculumFramework,
        programme: targetProgramme || undefined,
        subject: targetSubject,
        room: targetRoom,
        createdClass,
      });
    },
  );

  router.get(
    '/teacher/period-attendance',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
      const date = typeof req.query.date === 'string' ? req.query.date : new Date().toISOString().slice(0, 10);
      const periodLabel = typeof req.query.periodLabel === 'string' ? req.query.periodLabel : '';

      const rows = db
        .prepare(
          `SELECT * FROM period_attendance
           WHERE school_id = ? AND date = ?
           ${classId ? 'AND class_id = ?' : ''}
           ${periodLabel ? 'AND period_label = ?' : ''}
           ORDER BY updated_at DESC`,
        )
        .all(
          ...[schoolId, date, ...(classId ? [classId] : []), ...(periodLabel ? [periodLabel] : [])],
        ) as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => ({
          id: String(r.id),
          schoolId: String(r.school_id),
          studentId: String(r.student_id),
          classId: String(r.class_id),
          date: String(r.date),
          periodLabel: String(r.period_label),
          subject: String(r.subject),
          status: String(r.status),
          note: String(r.note),
          parentAlertedAt: r.parent_alerted_at ? String(r.parent_alerted_at) : null,
          recordedBy: String(r.recorded_by),
          updatedAt: String(r.updated_at),
        })),
      );
    },
  );

  router.post(
    '/teacher/period-attendance',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        periodLabel: z.string().min(2).max(80),
        subject: z.string().min(2).max(80),
        syncDailyRollCall: z.boolean().optional().default(false),
        records: z
          .array(
            z.object({
              studentId: z.string().min(1),
              status: z.enum(['present', 'absent', 'late', 'excused']),
              note: z.string().max(240).optional().default(''),
            }),
          )
          .min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid period attendance payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(d.classId, schoolId);
      if (!cls) {
        res.status(404).json({error: 'Class not found in this school'});
        return;
      }

      const now = new Date().toISOString();
      let savedCount = 0;
      db.transaction(() => {
        for (const rec of d.records) {
          const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(rec.studentId, schoolId);
          if (!stu) continue;
          db.prepare(
            `INSERT INTO period_attendance (id, school_id, student_id, class_id, date, period_label, subject, status, note, recorded_by, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(school_id, student_id, date, period_label)
             DO UPDATE SET subject = excluded.subject, status = excluded.status, note = excluded.note, recorded_by = excluded.recorded_by, updated_at = excluded.updated_at`,
          ).run(
            `patt_${crypto.randomUUID().slice(0, 10)}`,
            schoolId,
            rec.studentId,
            d.classId,
            d.date,
            d.periodLabel.trim(),
            d.subject.trim(),
            rec.status,
            rec.note.trim(),
            req.auth!.fullName,
            now,
          );
          savedCount++;
        }
      })();

      if (d.syncDailyRollCall || d.periodLabel === 'Daily Roll Call') {
        syncAttendanceBatch(
          db,
          schoolId,
          {id: req.auth!.id, name: req.auth!.fullName, role: req.auth!.role},
          d.records.map((r) => ({
            studentId: r.studentId,
            classId: d.classId,
            date: d.date,
            status: r.status,
            note: r.note,
            forceOverwrite: true,
          })),
        );
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'teacher.period_attendance_marked',
        entityType: 'period_attendance',
        entityId: `${d.classId}:${d.date}:${d.periodLabel}`,
        details: {subject: d.subject, periodLabel: d.periodLabel, savedCount},
      });

      res.json({ok: true, savedCount, updatedAt: now});
    },
  );

  router.get(
    '/teacher/missed-lesson-alerts',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
      const rows = db
        .prepare(
          `SELECT m.*, s.first_name || ' ' || s.last_name as student_name
           FROM missed_lesson_alerts m
           JOIN students s ON m.student_id = s.id AND s.school_id = m.school_id
           WHERE m.school_id = ? ${classId ? 'AND m.class_id = ?' : ''}
           ORDER BY m.sent_at DESC LIMIT 40`,
        )
        .all(...(classId ? [schoolId, classId] : [schoolId])) as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => ({
          id: String(r.id),
          schoolId: String(r.school_id),
          studentId: String(r.student_id),
          studentName: String(r.student_name),
          classId: String(r.class_id),
          subject: String(r.subject),
          periodLabel: String(r.period_label),
          date: String(r.date),
          channel: String(r.channel),
          deliveryNote: String(r.delivery_note),
          sentBy: String(r.sent_by),
          sentAt: String(r.sent_at),
        })),
      );
    },
  );

  router.post(
    '/teacher/missed-lesson-alert',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        studentIds: z.array(z.string().min(1)).min(1).max(60),
        classId: z.string().min(1),
        subject: z.string().min(2).max(80),
        periodLabel: z.string().min(2).max(80),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        customNote: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid missed-lesson alert payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const now = new Date().toISOString();
      const dispatched: Array<{
        id: string;
        studentId: string;
        studentName: string;
        channel: string;
        deliveryNote: string;
        sentAt: string;
      }> = [];

      db.transaction(() => {
        for (const studentId of d.studentIds) {
          const stu = db
            .prepare(
              `SELECT id, first_name, last_name, guardian_name, guardian_phone, dpa_consent_sms
               FROM students WHERE id = ? AND school_id = ?`,
            )
            .get(studentId, schoolId) as Record<string, unknown> | undefined;
          if (!stu) continue;

          const studentName = `${stu.first_name} ${stu.last_name}`;
          const smsAllowed = Boolean(stu.dpa_consent_sms);
          const channel = smsAllowed ? 'Parent Portal + SMS' : 'Parent Portal In-App Only (Act 843 SMS Opt-Out)';
          const deliveryNote = `${studentName} missed ${d.subject} (${d.periodLabel}) on ${d.date}. ${
            d.customNote ? d.customNote.trim() + ' ' : ''
          }${
            smsAllowed
              ? `Direct alert dispatched to ${stu.guardian_name} (${stu.guardian_phone}).`
              : `Posted to Parent Portal inbox (SMS suppressed per Act 843 consent).`
          }`;

          const alertId = `mla_${crypto.randomUUID().slice(0, 10)}`;
          db.prepare(
            `INSERT INTO missed_lesson_alerts (id, school_id, student_id, class_id, subject, period_label, date, channel, delivery_note, sent_by, sent_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          ).run(alertId, schoolId, studentId, d.classId, d.subject.trim(), d.periodLabel.trim(), d.date, channel, deliveryNote, req.auth!.fullName, now);

          db.prepare(
            `UPDATE period_attendance SET parent_alerted_at = ? WHERE school_id = ? AND student_id = ? AND date = ? AND period_label = ?`,
          ).run(now, schoolId, studentId, d.date, d.periodLabel.trim());

          const parentRow =
            (db
              .prepare(`SELECT id FROM users WHERE school_id = ? AND role = 'parent' AND linked_student_ids_json LIKE ? LIMIT 1`)
              .get(schoolId, `%${studentId}%`) as {id: string} | undefined) ?? {id: req.auth!.id};

          db.prepare(
            `INSERT INTO parent_messages (id, school_id, student_id, parent_user_id, teacher_user_id, sender_id, sender_name, sender_role, subject, body, is_read, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
          ).run(
            `msg_${crypto.randomUUID().slice(0, 10)}`,
            schoolId,
            studentId,
            parentRow.id,
            req.auth!.id,
            req.auth!.id,
            req.auth!.fullName,
            req.auth!.role,
            `Missed Lesson Alert: ${d.subject} (${d.periodLabel})`,
            deliveryNote,
            now,
          );

          appendAuditLog(db, {
            schoolId,
            actorId: req.auth!.id,
            actorName: req.auth!.fullName,
            actorRole: req.auth!.role,
            action: 'teacher.missed_lesson_alert',
            entityType: 'student',
            entityId: studentId,
            details: {subject: d.subject, periodLabel: d.periodLabel, date: d.date, channel},
          });

          dispatched.push({id: alertId, studentId, studentName, channel, deliveryNote, sentAt: now});
        }
      })();

      if (dispatched.length === 0) {
        res.status(404).json({error: 'No valid pupils found for missed-lesson alert'});
        return;
      }

      res.status(201).json({ok: true, count: dispatched.length, alerts: dispatched});
    },
  );

  router.get(
    '/teacher/assessments',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
      const subject = typeof req.query.subject === 'string' ? req.query.subject : '';
      const term = typeof req.query.term === 'string' ? req.query.term : '';

      const schoolRow = db.prepare('SELECT grading_config_json, curriculum_track FROM schools WHERE id = ?').get(schoolId) as {
        grading_config_json: string;
        curriculum_track: string;
      };
      const schoolConfig = JSON.parse(schoolRow.grading_config_json) as GradingConfig;
      const classRow = classId
        ? (db.prepare('SELECT curriculum, level FROM classes WHERE id = ? AND school_id = ?').get(classId, schoolId) as
            | {curriculum: string; level: string}
            | undefined)
        : undefined;

      const assessmentRows = db
        .prepare(
          `SELECT ta.*, c.name as class_name,
                  (SELECT COUNT(*) FROM teacher_assessment_scores s WHERE s.school_id = ta.school_id AND s.assessment_id = ta.id) as graded_count
           FROM teacher_assessments ta
           LEFT JOIN classes c ON ta.class_id = c.id AND c.school_id = ta.school_id
           WHERE ta.school_id = ?
           ${classId ? 'AND ta.class_id = ?' : ''}
           ${subject ? 'AND ta.subject = ?' : ''}
           ${term ? 'AND ta.term = ?' : ''}
           ORDER BY ta.due_date ASC, ta.created_at ASC`,
        )
        .all(
          ...[schoolId, ...(classId ? [classId] : []), ...(subject ? [subject] : []), ...(term ? [term] : [])],
        ) as Array<Record<string, unknown>>;

      const {effectiveFramework, effectiveConfig} = resolveAssessmentGradingEngine({
        schoolConfig,
        schoolTrack: schoolRow.curriculum_track,
        classCurriculum: classRow?.curriculum ?? null,
        classLevel: classRow?.level ?? null,
        assessments: assessmentRows,
      });

      const assessIds = assessmentRows.map((a) => String(a.id));
      let scores: Array<Record<string, unknown>> = [];
      if (assessIds.length > 0) {
        const placeholders = assessIds.map(() => '?').join(', ');
        scores = db
          .prepare(`SELECT * FROM teacher_assessment_scores WHERE school_id = ? AND assessment_id IN (${placeholders})`)
          .all(schoolId, ...assessIds) as Array<Record<string, unknown>>;
      }

      const grades = db
        .prepare(
          `SELECT g.*, s.first_name || ' ' || s.last_name as student_name, s.student_code
           FROM grades g
           JOIN students s ON g.student_id = s.id AND s.school_id = g.school_id
           WHERE g.school_id = ?
           ${classId ? 'AND g.class_id = ?' : ''}
           ${subject ? 'AND g.subject = ?' : ''}
           ${term ? 'AND g.term = ?' : ''}
           ORDER BY s.last_name, s.first_name`,
        )
        .all(
          ...[schoolId, ...(classId ? [classId] : []), ...(subject ? [subject] : []), ...(term ? [term] : [])],
        ) as Array<Record<string, unknown>>;

      res.json({
        effectiveFramework,
        effectiveConfig,
        assessments: assessmentRows.map((a) => ({
          id: String(a.id),
          schoolId: String(a.school_id),
          classId: String(a.class_id),
          className: a.class_name ? String(a.class_name) : undefined,
          subject: String(a.subject),
          term: String(a.term),
          academicYear: String(a.academic_year),
          assessmentType: String(a.assessment_type) as TeacherAssessmentType,
          assessmentSubtype: a.assessment_subtype ? String(a.assessment_subtype) : '',
          curriculumFramework: isCurriculumFrameworkId(a.curriculum_framework)
            ? (String(a.curriculum_framework) as CurriculumFrameworkId)
            : effectiveFramework,
          title: String(a.title),
          maxScore: Number(a.max_score),
          weightPct: Number(a.weight_pct),
          dueDate: String(a.due_date),
          createdBy: String(a.created_by),
          createdAt: String(a.created_at),
          gradedCount: Number(a.graded_count ?? 0),
        })),
        scores: scores.map((s) => ({
          id: String(s.id),
          schoolId: String(s.school_id),
          assessmentId: String(s.assessment_id),
          studentId: String(s.student_id),
          score: Number(s.score),
          remark: String(s.remark),
          gradedBy: String(s.graded_by),
          updatedAt: String(s.updated_at),
        })),
        grades: grades.map((g) => ({
          id: String(g.id),
          schoolId: String(g.school_id),
          studentId: String(g.student_id),
          studentName: String(g.student_name),
          studentCode: String(g.student_code),
          classId: String(g.class_id),
          subject: String(g.subject),
          term: String(g.term),
          academicYear: String(g.academic_year),
          classScore: Number(g.class_score),
          examScore: Number(g.exam_score),
          totalScore: Number(g.total_score),
          gradeLetter: String(g.grade_letter),
          gradeRemark: String(g.grade_remark),
          teacherRemark: String(g.teacher_remark),
          recordedBy: String(g.recorded_by),
          curriculumFramework: isCurriculumFrameworkId(g.curriculum_framework)
            ? (String(g.curriculum_framework) as CurriculumFrameworkId)
            : effectiveFramework,
          gradingRuleLabel: g.grading_rule_label ? String(g.grading_rule_label) : effectiveConfig.label,
          version: Number(g.version),
          updatedAt: String(g.updated_at),
        })),
      });
    },
  );

  router.post(
    '/teacher/assessments',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1),
        subject: z.string().min(2).max(80),
        term: z.string().min(2).default('Term 1'),
        academicYear: z.string().min(4).default('2026/2027'),
        assessmentType: z.enum(['assignment', 'quiz', 'exam', 'practical']),
        assessmentSubtype: z.string().max(120).optional().default(''),
        curriculumFramework: z.string().optional(),
        title: z.string().min(3).max(140),
        maxScore: z.number().min(5).max(200),
        weightPct: z.number().min(5).max(100).default(100),
        dueDate: z.string().min(8),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid assessment payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const cls = db
        .prepare('SELECT id, curriculum, level FROM classes WHERE id = ? AND school_id = ?')
        .get(d.classId, schoolId) as {id: string; curriculum: string; level: string} | undefined;
      if (!cls) {
        res.status(404).json({error: 'Class not found in this school'});
        return;
      }
      if (d.curriculumFramework && !isCurriculumFrameworkId(d.curriculumFramework)) {
        res.status(400).json({error: 'Unsupported curriculum assessment framework'});
        return;
      }

      const schoolRow = db
        .prepare('SELECT curriculum_track, grading_config_json FROM schools WHERE id = ?')
        .get(schoolId) as {curriculum_track: string; grading_config_json: string};
      const schoolConfig = JSON.parse(schoolRow.grading_config_json) as GradingConfig;
      const effectiveFramework = resolveCurriculumFramework({
        explicitFramework: d.curriculumFramework ?? null,
        classCurriculum: cls.curriculum,
        classLevel: cls.level,
        schoolCurriculumTrack: schoolRow.curriculum_track,
        schoolPreset: schoolConfig.preset,
      });

      const id = `tass_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO teacher_assessments (
           id, school_id, class_id, subject, term, academic_year,
           assessment_type, assessment_subtype, curriculum_framework,
           title, max_score, weight_pct, due_date, created_by, created_at
         )
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.classId,
        d.subject.trim(),
        d.term,
        d.academicYear,
        d.assessmentType,
        d.assessmentSubtype.trim(),
        effectiveFramework,
        d.title.trim(),
        d.maxScore,
        d.weightPct,
        d.dueDate,
        req.auth!.fullName,
        now,
      );

      res.status(201).json({
        id,
        schoolId,
        ...d,
        curriculumFramework: effectiveFramework,
        assessmentSubtype: d.assessmentSubtype.trim(),
        title: d.title.trim(),
        subject: d.subject.trim(),
        createdBy: req.auth!.fullName,
        createdAt: now,
        gradedCount: 0,
      });
    },
  );

  router.post(
    '/teacher/assessments/:assessmentId/scores',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        scores: z
          .array(
            z.object({
              studentId: z.string().min(1),
              score: z.number().min(0).max(500),
              remark: z.string().max(200).optional().default(''),
            }),
          )
          .min(1),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid assessment scores payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const assessmentId = String(req.params.assessmentId);
      const assess = db
        .prepare('SELECT * FROM teacher_assessments WHERE id = ? AND school_id = ?')
        .get(assessmentId, schoolId) as Record<string, unknown> | undefined;
      if (!assess) {
        res.status(404).json({error: 'Assessment not found in this school'});
        return;
      }

      const maxScore = Number(assess.max_score);
      for (const s of parsed.data.scores) {
        if (s.score > maxScore) {
          res.status(400).json({error: `Score ${s.score} exceeds max score (${maxScore}) for "${assess.title}"`});
          return;
        }
      }

      const now = new Date().toISOString();
      let savedCount = 0;
      let recalculatedGrades: Array<Record<string, unknown>> = [];

      db.transaction(() => {
        for (const entry of parsed.data.scores) {
          const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(entry.studentId, schoolId);
          if (!stu) continue;
          db.prepare(
            `INSERT INTO teacher_assessment_scores (id, school_id, assessment_id, student_id, score, remark, graded_by, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)
             ON CONFLICT(school_id, assessment_id, student_id)
             DO UPDATE SET score = excluded.score, remark = excluded.remark, graded_by = excluded.graded_by, updated_at = excluded.updated_at`,
          ).run(
            `tas_${crypto.randomUUID().slice(0, 10)}`,
            schoolId,
            assessmentId,
            entry.studentId,
            entry.score,
            entry.remark.trim(),
            req.auth!.fullName,
            now,
          );
          savedCount++;
        }

        recalculatedGrades = recalculateClassSubjectGradesTx(
          schoolId,
          String(assess.class_id),
          String(assess.subject),
          String(assess.term),
          String(assess.academic_year),
          req.auth!.fullName,
          isCurriculumFrameworkId(assess.curriculum_framework)
            ? (String(assess.curriculum_framework) as CurriculumFrameworkId)
            : undefined,
        );

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'teacher.assessment_scores_synced',
          entityType: 'teacher_assessment',
          entityId: assessmentId,
          details: {
            subject: assess.subject,
            classId: assess.class_id,
            curriculumFramework: assess.curriculum_framework || 'auto',
            savedCount,
          },
        });
      })();

      res.json({
        ok: true,
        savedCount,
        recalculatedGrades: recalculatedGrades.map((g) => ({
          id: String(g.id),
          studentId: String(g.student_id),
          studentName: String(g.student_name),
          studentCode: String(g.student_code),
          classScore: Number(g.class_score),
          examScore: Number(g.exam_score),
          totalScore: Number(g.total_score),
          gradeLetter: String(g.grade_letter),
          gradeRemark: String(g.grade_remark),
          curriculumFramework: g.curriculum_framework ? String(g.curriculum_framework) : undefined,
          gradingRuleLabel: g.grading_rule_label ? String(g.grading_rule_label) : undefined,
        })),
      });
    },
  );

  router.post(
    '/teacher/grades/recalculate',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1),
        subject: z.string().min(2),
        term: z.string().min(2).default('Term 1'),
        academicYear: z.string().min(4).default('2026/2027'),
        curriculumFramework: z.string().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid recalculate payload'});
        return;
      }
      const d = parsed.data;
      if (d.curriculumFramework && !isCurriculumFrameworkId(d.curriculumFramework)) {
        res.status(400).json({error: 'Unsupported curriculum framework'});
        return;
      }
      const explicitFw = isCurriculumFrameworkId(d.curriculumFramework)
        ? (d.curriculumFramework as CurriculumFrameworkId)
        : undefined;

      let rows: Array<Record<string, unknown>> = [];
      db.transaction(() => {
        if (explicitFw) {
          db.prepare(
            `UPDATE teacher_assessments
             SET curriculum_framework = ?
             WHERE school_id = ? AND class_id = ? AND subject = ? AND term = ? AND academic_year = ?`,
          ).run(explicitFw, req.auth!.schoolId, d.classId, d.subject, d.term, d.academicYear);
        }
        rows = recalculateClassSubjectGradesTx(
          req.auth!.schoolId,
          d.classId,
          d.subject,
          d.term,
          d.academicYear,
          req.auth!.fullName,
          explicitFw,
        );
      })();
      res.json({
        ok: true,
        updatedCount: rows.length,
        curriculumFramework: explicitFw ?? (rows[0]?.curriculum_framework ? String(rows[0].curriculum_framework) : undefined),
        gradingRuleLabel: rows[0]?.grading_rule_label ? String(rows[0].grading_rule_label) : undefined,
      });
    },
  );

  router.get(
    '/teacher/homework-submissions',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const homeworkId = typeof req.query.homeworkId === 'string' ? req.query.homeworkId : '';
      if (!homeworkId) {
        res.status(400).json({error: 'homeworkId query parameter is required'});
        return;
      }
      const hw = db
        .prepare('SELECT * FROM homework_assignments WHERE id = ? AND school_id = ?')
        .get(homeworkId, schoolId) as Record<string, unknown> | undefined;
      if (!hw) {
        res.status(404).json({error: 'Homework assignment not found'});
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const dueDate = String(hw.due_date);
      const students = db
        .prepare(
          `SELECT s.id, s.first_name, s.last_name, s.student_code,
                  hs.id as submission_id, hs.status as sub_status, hs.note as sub_note,
                  hs.attachment_url, hs.score, hs.teacher_feedback, hs.graded_by, hs.graded_at, hs.submitted_at
           FROM students s
           LEFT JOIN homework_submissions hs ON hs.student_id = s.id AND hs.homework_id = ? AND hs.school_id = s.school_id
           WHERE s.school_id = ? AND s.class_id = ? AND s.status = 'active'
           ORDER BY s.last_name, s.first_name`,
        )
        .all(homeworkId, schoolId, String(hw.class_id)) as Array<Record<string, unknown>>;

      res.json(
        students.map((st) => {
          const derivedStatus = st.sub_status
            ? String(st.sub_status)
            : dueDate < today
              ? 'late'
              : 'pending';
          return {
            submissionId: st.submission_id ? String(st.submission_id) : null,
            homeworkId,
            homeworkTitle: String(hw.title),
            subject: String(hw.subject),
            dueDate,
            maxPoints: Number(hw.max_points ?? 20),
            studentId: String(st.id),
            studentName: `${st.first_name} ${st.last_name}`,
            studentCode: String(st.student_code),
            status: derivedStatus,
            submittedAt: st.submitted_at ? String(st.submitted_at) : null,
            note: st.sub_note ? String(st.sub_note) : '',
            attachmentUrl: st.attachment_url ? String(st.attachment_url) : '',
            score: st.score !== null && st.score !== undefined ? Number(st.score) : null,
            teacherFeedback: st.teacher_feedback ? String(st.teacher_feedback) : '',
            gradedBy: st.graded_by ? String(st.graded_by) : null,
            gradedAt: st.graded_at ? String(st.graded_at) : null,
          };
        }),
      );
    },
  );

  router.patch(
    '/teacher/homework-submissions/:homeworkId/:studentId/grade',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        score: z.number().min(0).max(200),
        teacherFeedback: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid submission grade payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const homeworkId = String(req.params.homeworkId);
      const studentId = String(req.params.studentId);

      const hw = db
        .prepare('SELECT id, max_points FROM homework_assignments WHERE id = ? AND school_id = ?')
        .get(homeworkId, schoolId) as {id: string; max_points: number} | undefined;
      if (!hw) {
        res.status(404).json({error: 'Homework assignment not found'});
        return;
      }
      const maxPoints = Number(hw.max_points ?? 20);
      if (parsed.data.score > maxPoints) {
        res.status(400).json({error: `Score cannot exceed assignment maximum of ${maxPoints}`});
        return;
      }

      const stu = db.prepare('SELECT id FROM students WHERE id = ? AND school_id = ?').get(studentId, schoolId);
      if (!stu) {
        res.status(404).json({error: 'Student not found in this school'});
        return;
      }

      const now = new Date().toISOString();
      const existing = db
        .prepare('SELECT id FROM homework_submissions WHERE school_id = ? AND homework_id = ? AND student_id = ?')
        .get(schoolId, homeworkId, studentId) as {id: string} | undefined;

      if (existing) {
        db.prepare(
          `UPDATE homework_submissions
           SET status = 'graded', score = ?, teacher_feedback = ?, graded_by = ?, graded_at = ?, updated_at = ?
           WHERE id = ? AND school_id = ?`,
        ).run(parsed.data.score, parsed.data.teacherFeedback.trim(), req.auth!.fullName, now, now, existing.id, schoolId);
      } else {
        db.prepare(
          `INSERT INTO homework_submissions (id, school_id, homework_id, student_id, status, note, score, teacher_feedback, graded_by, graded_at, submitted_at, updated_at)
           VALUES (?, ?, ?, ?, 'graded', 'Recorded by teacher in class', ?, ?, ?, ?, ?, ?)`,
        ).run(
          `hwsub_${crypto.randomUUID().slice(0, 8)}`,
          schoolId,
          homeworkId,
          studentId,
          parsed.data.score,
          parsed.data.teacherFeedback.trim(),
          req.auth!.fullName,
          now,
          now,
          now,
        );
      }

      res.json({ok: true, status: 'graded', score: parsed.data.score, gradedAt: now});
    },
  );

  router.get(
    '/teacher/student-progress/:studentId',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const studentId = String(req.params.studentId);
      const stu = db
        .prepare(
          `SELECT s.*, c.name as class_name, c.level as class_level, c.curriculum as class_curriculum
           FROM students s
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
           WHERE s.id = ? AND s.school_id = ?`,
        )
        .get(studentId, schoolId) as Record<string, unknown> | undefined;
      if (!stu) {
        res.status(404).json({error: 'Student not found in this school'});
        return;
      }

      const grades = db
        .prepare(
          `SELECT * FROM grades WHERE school_id = ? AND student_id = ?
           ORDER BY academic_year DESC, term DESC, subject ASC`,
        )
        .all(schoolId, studentId) as Array<Record<string, unknown>>;

      const assessments = db
        .prepare(
          `SELECT tas.*, ta.title, ta.subject, ta.assessment_type, ta.max_score, ta.due_date, ta.term
           FROM teacher_assessment_scores tas
           JOIN teacher_assessments ta ON tas.assessment_id = ta.id AND ta.school_id = tas.school_id
           WHERE tas.school_id = ? AND tas.student_id = ?
           ORDER BY ta.due_date DESC`,
        )
        .all(schoolId, studentId) as Array<Record<string, unknown>>;

      const attRows = db
        .prepare(`SELECT status FROM attendance WHERE school_id = ? AND student_id = ?`)
        .all(schoolId, studentId) as Array<{status: string}>;
      const present = attRows.filter((a) => a.status === 'present').length;
      const late = attRows.filter((a) => a.status === 'late').length;
      const absent = attRows.filter((a) => a.status === 'absent').length;
      const excused = attRows.filter((a) => a.status === 'excused').length;
      const totalDays = attRows.length;
      const ratePct = totalDays > 0 ? Math.round(((present + late + excused) / totalDays) * 1000) / 10 : 100;

      const missedLessons = db
        .prepare(
          `SELECT * FROM missed_lesson_alerts WHERE school_id = ? AND student_id = ? ORDER BY sent_at DESC LIMIT 10`,
        )
        .all(schoolId, studentId) as Array<Record<string, unknown>>;

      const assignedHw = db
        .prepare(`SELECT id, max_points FROM homework_assignments WHERE school_id = ? AND class_id = ?`)
        .all(schoolId, String(stu.class_id)) as Array<{id: string; max_points: number}>;
      const subs = db
        .prepare(`SELECT * FROM homework_submissions WHERE school_id = ? AND student_id = ?`)
        .all(schoolId, studentId) as Array<Record<string, unknown>>;
      const gradedSubs = subs.filter((s) => s.score !== null && s.score !== undefined);
      const hwMaxMap = new Map(assignedHw.map((h) => [h.id, Number(h.max_points ?? 20)]));
      const avgScorePct =
        gradedSubs.length > 0
          ? Math.round(
              (gradedSubs.reduce((sum, s) => sum + (Number(s.score) / Math.max(1, hwMaxMap.get(String(s.homework_id)) ?? 20)) * 100, 0) /
                gradedSubs.length) *
                10,
            ) / 10
          : null;

      const behaviorNotes = db
        .prepare(`SELECT * FROM behavior_notes WHERE school_id = ? AND student_id = ? ORDER BY created_at DESC LIMIT 10`)
        .all(schoolId, studentId) as Array<Record<string, unknown>>;

      const activeRestrictions = getActiveStudentRestrictions(db, schoolId, [studentId]);

      res.json({
        student: {
          id: String(stu.id),
          studentCode: String(stu.student_code),
          fullName: `${stu.first_name} ${stu.last_name}`,
          classId: String(stu.class_id),
          className: String(stu.class_name ?? 'Class'),
          level: String(stu.class_level ?? 'Primary'),
          curriculum: resolveCurriculum(stu.curriculum_override, stu.class_curriculum),
          gender: String(stu.gender),
          house: String(stu.house),
          guardianName: String(stu.guardian_name),
          guardianPhone: String(stu.guardian_phone),
          momoRef: String(stu.momo_ref),
        },
        grades: grades.map((g) => ({
          id: String(g.id),
          subject: String(g.subject),
          term: String(g.term),
          academicYear: String(g.academic_year),
          classScore: Number(g.class_score),
          examScore: Number(g.exam_score),
          totalScore: Number(g.total_score),
          gradeLetter: String(g.grade_letter),
          gradeRemark: String(g.grade_remark),
          teacherRemark: String(g.teacher_remark),
        })),
        assessments: assessments.map((a) => ({
          id: String(a.id),
          title: String(a.title),
          subject: String(a.subject),
          assessmentType: String(a.assessment_type),
          score: Number(a.score),
          maxScore: Number(a.max_score),
          remark: String(a.remark),
          dueDate: String(a.due_date),
          term: String(a.term),
        })),
        attendanceSummary: {
          totalDays,
          present,
          late,
          absent,
          excused,
          ratePct,
          missedLessonsCount: missedLessons.length,
        },
        homeworkStats: {
          assignedCount: assignedHw.length,
          submittedCount: subs.length,
          gradedCount: gradedSubs.length,
          avgScorePct,
        },
        behaviorNotes: behaviorNotes.map((b) => ({
          id: String(b.id),
          category: String(b.category),
          title: String(b.title),
          note: String(b.note),
          recordedBy: String(b.recorded_by),
          createdAt: String(b.created_at),
        })),
        activeRestrictions,
      });
    },
  );

  router.get(
    '/teacher/live-classes',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner', 'student', 'parent'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
      const rows = db
        .prepare(
          `SELECT lc.*, c.name as class_name
           FROM live_class_sessions lc
           LEFT JOIN classes c ON lc.class_id = c.id AND c.school_id = lc.school_id
           WHERE lc.school_id = ? ${classId ? 'AND lc.class_id = ?' : ''}
           ORDER BY CASE lc.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, lc.scheduled_start DESC`,
        )
        .all(...(classId ? [schoolId, classId] : [schoolId])) as Array<Record<string, unknown>>;

      const mapped = rows.map((r) => mapLiveSessionRow(r));
      if (req.auth!.role === 'student' || req.auth!.role === 'parent') {
        const summaries = mapped.map((s) => buildConferenceSummaryForUser(db, req.auth!, s));
        const linkedClassIds = new Set(summaries[0]?.eligibleStudents.map((s) => s.classId) ?? []);
        res.json(summaries.filter((m) => linkedClassIds.has(m.classId)));
        return;
      }
      res.json(mapped satisfies LiveClassSession[]);
    },
  );

  router.post(
    '/teacher/live-classes',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        classId: z.string().min(1),
        subject: z.string().min(2).max(80),
        title: z.string().min(3).max(140),
        topic: z.string().max(240).optional().default(''),
        mode: z
          .enum([
            'Custom A/V Conference',
            'Zoom Meeting',
            'Google Meet',
            'WhatsApp Voice / Video',
            'Hybrid Stream',
            'Virtual Classroom',
            'Lab / Workshop Live',
          ])
          .default('Custom A/V Conference'),
        scheduledStart: z.string().min(8),
        meetingLink: z.string().max(500).optional(),
        externalUrl: z.string().max(500).optional(),
        externalProvider: z.enum(['custom_av', 'whatsapp', 'google_meet', 'zoom', 'other']).optional(),
        startImmediately: z.boolean().optional().default(false),
        notes: z.string().max(400).optional().default(''),
        minLearnerAge: z.number().int().min(12).max(18).optional().default(MIN_LEARNER_DIRECT_AGE),
        allowParentGuardian: z.boolean().optional().default(true),
        avEnabled: z.boolean().optional().default(true),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid live class session payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const rawExternalInput = (d.externalUrl ?? '').trim() || (d.meetingLink ?? '').trim();
      const sanitizedUrl = sanitizeSafeExternalConferenceUrl(rawExternalInput);
      if (!sanitizedUrl.valid) {
        res.status(400).json({error: sanitizedUrl.error || 'Invalid conference URL'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const cls = db.prepare('SELECT id, name FROM classes WHERE id = ? AND school_id = ?').get(d.classId, schoolId) as
        | {id: string; name: string}
        | undefined;
      if (!cls) {
        res.status(404).json({error: 'Class not found in this school'});
        return;
      }
      const id = `live_${crypto.randomUUID().slice(0, 8)}`;
      const joinCode = `CDX-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
      const externalUrl = sanitizedUrl.normalizedUrl;
      const modeInferredProvider: ExternalConferenceProvider =
        d.mode === 'Zoom Meeting'
          ? 'zoom'
          : d.mode === 'Google Meet'
            ? 'google_meet'
            : d.mode === 'WhatsApp Voice / Video'
              ? 'whatsapp'
              : 'custom_av';
      const externalProvider: ExternalConferenceProvider =
        sanitizedUrl.provider && sanitizedUrl.provider !== 'other'
          ? sanitizedUrl.provider
          : d.externalProvider ?? (externalUrl ? sanitizedUrl.provider ?? modeInferredProvider : modeInferredProvider);
      const meetingLink = externalUrl ?? `/conference/${id}`;
      const now = new Date().toISOString();
      const status: LiveClassStatus = d.startImmediately ? 'live' : 'scheduled';

      db.prepare(
        `INSERT INTO live_class_sessions (id, school_id, class_id, subject, title, topic, mode, meeting_link, join_code, scheduled_start, status, host_user_id, host_name, attendee_count, notes, started_at, ended_at, min_learner_age, allow_parent_guardian, av_enabled, external_provider, external_url)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.classId,
        d.subject.trim(),
        d.title.trim(),
        d.topic.trim(),
        d.mode,
        meetingLink,
        joinCode,
        d.scheduledStart,
        status,
        req.auth!.id,
        req.auth!.fullName,
        d.startImmediately ? 1 : 0,
        d.notes.trim(),
        d.startImmediately ? now : null,
        d.minLearnerAge,
        d.allowParentGuardian ? 1 : 0,
        d.avEnabled ? 1 : 0,
        externalProvider,
        externalUrl,
      );

      if (d.startImmediately) {
        broadcastSchoolEvent(schoolId, 'conference_live', {sessionId: id, classId: d.classId});
      }

      res.status(201).json({
        id,
        schoolId,
        classId: d.classId,
        className: cls.name,
        subject: d.subject.trim(),
        title: d.title.trim(),
        topic: d.topic.trim(),
        mode: d.mode,
        meetingLink,
        externalProvider,
        externalUrl,
        joinCode,
        scheduledStart: d.scheduledStart,
        status,
        hostUserId: req.auth!.id,
        hostName: req.auth!.fullName,
        attendeeCount: d.startImmediately ? 1 : 0,
        notes: d.notes.trim(),
        startedAt: d.startImmediately ? now : null,
        endedAt: null,
        minLearnerAge: d.minLearnerAge,
        allowParentGuardian: d.allowParentGuardian,
        avEnabled: d.avEnabled,
      });
    },
  );

  router.patch(
    '/teacher/live-classes/:id/status',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['scheduled', 'live', 'ended']),
        attendeeCount: z.number().int().min(0).max(500).optional(),
        notes: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid live class status payload'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM live_class_sessions WHERE id = ? AND school_id = ?')
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Live class session not found'});
        return;
      }
      const now = new Date().toISOString();
      const nextStarted = parsed.data.status === 'live' ? existing.started_at || now : existing.started_at;
      const nextEnded = parsed.data.status === 'ended' ? now : existing.ended_at;

      db.prepare(
        `UPDATE live_class_sessions SET status = ?, attendee_count = ?, notes = ?, started_at = ?, ended_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.status,
        parsed.data.attendeeCount !== undefined ? parsed.data.attendeeCount : Number(existing.attendee_count),
        parsed.data.notes !== undefined ? parsed.data.notes.trim() : String(existing.notes),
        nextStarted,
        nextEnded,
        id,
        schoolId,
      );

      if (parsed.data.status === 'ended') {
        conferenceRoomManager.closeRoom(db, id, schoolId);
        broadcastSchoolEvent(schoolId, 'conference_ended', {sessionId: id});
      } else if (parsed.data.status === 'live') {
        broadcastSchoolEvent(schoolId, 'conference_live', {sessionId: id, classId: String(existing.class_id)});
      }

      res.json({ok: true, status: parsed.data.status, startedAt: nextStarted, endedAt: nextEnded});
    },
  );

  router.patch(
    '/teacher/live-classes/:id/external-link',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        externalUrl: z.string().max(500).nullable().optional(),
        externalProvider: z.enum(['custom_av', 'whatsapp', 'google_meet', 'zoom', 'other']).optional(),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid conference URL payload'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const id = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM live_class_sessions WHERE id = ? AND school_id = ?')
        .get(id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Live class session not found'});
        return;
      }

      const sanitized = sanitizeSafeExternalConferenceUrl(parsed.data.externalUrl ?? '');
      if (!sanitized.valid) {
        res.status(400).json({error: sanitized.error || 'Invalid conference URL'});
        return;
      }

      const externalUrl = sanitized.normalizedUrl;
      const externalProvider: ExternalConferenceProvider = externalUrl
        ? sanitized.provider && sanitized.provider !== 'other'
          ? sanitized.provider
          : parsed.data.externalProvider ?? sanitized.provider ?? 'other'
        : 'custom_av';
      const meetingLink = externalUrl ?? `/conference/${id}`;

      db.prepare(
        `UPDATE live_class_sessions SET external_url = ?, external_provider = ?, meeting_link = ?
         WHERE id = ? AND school_id = ?`,
      ).run(externalUrl, externalProvider, meetingLink, id, schoolId);

      if (String(existing.status) === 'live') {
        broadcastSchoolEvent(schoolId, 'conference_live', {sessionId: id, classId: String(existing.class_id)});
      }

      res.json({
        ok: true,
        externalUrl,
        externalProvider,
        meetingLink,
      });
    },
  );

  // --- Custom Audio & Video Live Conference Rooms (Age 12+ Learner Direct / Under-12 Parent Guardian Proxy) ---
  router.get(
    '/conference/rooms',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner', 'parent', 'student'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const classId = typeof req.query.classId === 'string' ? req.query.classId : '';
      const rows = db
        .prepare(
          `SELECT lc.*, c.name as class_name
           FROM live_class_sessions lc
           LEFT JOIN classes c ON lc.class_id = c.id AND c.school_id = lc.school_id
           WHERE lc.school_id = ? ${classId ? 'AND lc.class_id = ?' : ''}
           ORDER BY CASE lc.status WHEN 'live' THEN 0 WHEN 'scheduled' THEN 1 ELSE 2 END, lc.scheduled_start DESC`,
        )
        .all(...(classId ? [schoolId, classId] : [schoolId])) as Array<Record<string, unknown>>;

      const mapped = rows.map((r) => buildConferenceSummaryForUser(db, req.auth!, mapLiveSessionRow(r)));
      if (req.auth!.role === 'student' || req.auth!.role === 'parent') {
        const linkedClassIds = new Set(mapped[0]?.eligibleStudents.map((s) => s.classId) ?? []);
        res.json(mapped.filter((m) => linkedClassIds.has(m.classId)));
        return;
      }
      res.json(mapped);
    },
  );

  router.post(
    '/conference/rooms/:sessionId/join',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner', 'parent', 'student'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        studentId: z.string().optional(),
        audioEnabled: z.boolean().optional().default(true),
        videoEnabled: z.boolean().optional().default(true),
      });
      const parsed = schema.safeParse(req.body ?? {});
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid conference join payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const sessionId = String(req.params.sessionId);
      const row = db
        .prepare(
          `SELECT lc.*, c.name as class_name
           FROM live_class_sessions lc
           LEFT JOIN classes c ON lc.class_id = c.id AND c.school_id = lc.school_id
           WHERE lc.id = ? AND lc.school_id = ?`,
        )
        .get(sessionId, schoolId) as Record<string, unknown> | undefined;

      if (!row) {
        res.status(404).json({error: 'Live conference session not found'});
        return;
      }

      const session = mapLiveSessionRow(row);
      if (session.status !== 'live') {
        res.status(409).json({error: 'This live conference has not started yet or has already ended.'});
        return;
      }

      const decision = evaluateConferenceAccess(db, req.auth!, session, parsed.data.studentId);
      if (!decision.allowed) {
        res.status(decision.httpStatus).json({
          error: decision.notice,
          code: decision.code,
          accessStatus: decision.accessStatus,
          minLearnerAge: session.minLearnerAge ?? MIN_LEARNER_DIRECT_AGE,
        });
        return;
      }

      const displayName =
        decision.participantRole === 'learner_12_plus' && decision.representingStudent
          ? `${decision.representingStudent.fullName} (Age ${decision.representingStudent.ageYears})`
          : decision.participantRole === 'parent_guardian' && decision.representingStudent
            ? `${req.auth!.fullName} (Guardian · ${decision.representingStudent.fullName}, Age ${decision.representingStudent.ageYears})`
            : req.auth!.fullName;

      const {participant, snapshot} = conferenceRoomManager.joinParticipant({
        db,
        sessionId,
        schoolId,
        userId: req.auth!.id,
        displayName,
        role: decision.participantRole,
        representingStudentId: decision.representingStudent?.id,
        representingStudentName: decision.representingStudent?.fullName,
        representingStudentAge: decision.representingStudent?.ageYears ?? null,
        audioEnabled: parsed.data.audioEnabled,
        videoEnabled: parsed.data.videoEnabled,
      });

      broadcastSchoolEvent(schoolId, 'conference_room_updated', {
        sessionId,
        ...snapshot,
      });

      res.json({
        participant,
        room: session,
        participants: snapshot.participants,
        chat: snapshot.chat,
        accessNotice: decision.notice,
        iceServers: [{urls: 'stun:stun.l.google.com:19302'}],
      });
    },
  );

  router.post(
    '/conference/rooms/:sessionId/leave',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({participantId: z.string().min(1)});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'participantId is required'});
        return;
      }
      const sessionId = String(req.params.sessionId);
      const participant = conferenceRoomManager.getParticipant(sessionId, parsed.data.participantId);
      if (participant && participant.userId !== req.auth!.id) {
        res.status(403).json({error: 'Cannot remove another participant'});
        return;
      }
      conferenceRoomManager.leaveParticipant(db, sessionId, req.auth!.schoolId, parsed.data.participantId);
      broadcastSchoolEvent(req.auth!.schoolId, 'conference_room_updated', {
        sessionId,
        ...conferenceRoomManager.getRoomSnapshot(sessionId),
      });
      res.json({ok: true});
    },
  );

  router.post(
    '/conference/rooms/:sessionId/media',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        participantId: z.string().min(1),
        audioEnabled: z.boolean().optional(),
        videoEnabled: z.boolean().optional(),
        screenSharing: z.boolean().optional(),
        handRaised: z.boolean().optional(),
        muteParticipantId: z.string().optional(),
        muteAll: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid media control payload'});
        return;
      }
      const sessionId = String(req.params.sessionId);
      const actor = conferenceRoomManager.getParticipant(sessionId, parsed.data.participantId);
      if (!actor || actor.userId !== req.auth!.id || actor.schoolId !== req.auth!.schoolId) {
        res.status(403).json({error: 'Not an active participant in this room'});
        return;
      }

      const isStaffModerator =
        actor.role === 'teacher_host' ||
        actor.role === 'staff_observer' ||
        req.auth!.role === 'teacher' ||
        req.auth!.role === 'head_principal' ||
        req.auth!.role === 'school_admin' ||
        req.auth!.role === 'proprietor' ||
        req.auth!.role === 'school_owner';

      if (parsed.data.muteAll) {
        if (!isStaffModerator) {
          res.status(403).json({error: 'Only teachers or school leaders can mute all participants'});
          return;
        }
        conferenceRoomManager.muteAllLearners(sessionId);
      } else if (parsed.data.muteParticipantId) {
        if (!isStaffModerator) {
          res.status(403).json({error: 'Only teachers or school leaders can mute other participants'});
          return;
        }
        conferenceRoomManager.updateMedia({
          sessionId,
          participantId: parsed.data.muteParticipantId,
          audioEnabled: false,
        });
      } else {
        conferenceRoomManager.updateMedia({
          sessionId,
          participantId: parsed.data.participantId,
          audioEnabled: parsed.data.audioEnabled,
          videoEnabled: parsed.data.videoEnabled,
          screenSharing: parsed.data.screenSharing,
          handRaised: parsed.data.handRaised,
        });
      }

      const snapshot = conferenceRoomManager.getRoomSnapshot(sessionId);
      broadcastSchoolEvent(req.auth!.schoolId, 'conference_room_updated', {
        sessionId,
        ...snapshot,
      });
      res.json(snapshot);
    },
  );

  router.post(
    '/conference/rooms/:sessionId/chat',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        participantId: z.string().min(1),
        message: z.string().min(1).max(600),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Message text is required'});
        return;
      }
      const sessionId = String(req.params.sessionId);
      const actor = conferenceRoomManager.getParticipant(sessionId, parsed.data.participantId);
      if (!actor || actor.userId !== req.auth!.id || actor.schoolId !== req.auth!.schoolId) {
        res.status(403).json({error: 'Join the live conference before posting messages'});
        return;
      }
      const chatMsg = conferenceRoomManager.addChatMessage({
        sessionId,
        senderParticipantId: actor.id,
        senderName: actor.displayName,
        senderRole: actor.role,
        message: parsed.data.message,
      });
      broadcastSchoolEvent(req.auth!.schoolId, 'conference_chat_message', {
        sessionId,
        message: chatMsg,
      });
      res.status(201).json(chatMsg);
    },
  );

  router.post(
    '/conference/rooms/:sessionId/signal',
    requireAuth,
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        fromParticipantId: z.string().min(1),
        toParticipantId: z.string().min(1),
        signalType: z.enum(['offer', 'answer', 'ice']),
        payload: z.unknown(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid WebRTC signaling payload'});
        return;
      }
      const sessionId = String(req.params.sessionId);
      const actor = conferenceRoomManager.getParticipant(sessionId, parsed.data.fromParticipantId);
      if (!actor || actor.userId !== req.auth!.id || actor.schoolId !== req.auth!.schoolId) {
        res.status(403).json({error: 'Unauthorized WebRTC signaling sender'});
        return;
      }
      const ok = conferenceRoomManager.relayWebRtcSignal({
        sessionId,
        fromParticipantId: parsed.data.fromParticipantId,
        toParticipantId: parsed.data.toParticipantId,
        signalType: parsed.data.signalType,
        payload: parsed.data.payload,
      });
      if (!ok) {
        res.status(404).json({error: 'Target conference peer not found'});
        return;
      }
      broadcastSchoolEvent(req.auth!.schoolId, 'conference_signal', {
        sessionId,
        fromParticipantId: parsed.data.fromParticipantId,
        toParticipantId: parsed.data.toParticipantId,
        signalType: parsed.data.signalType,
        payload: parsed.data.payload,
      });
      res.json({ok: true});
    },
  );

  router.get(
    '/teacher/department-profile',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const profile = getTeacherProfileForUser(req.auth!.id, schoolId);
      const facultyUsers = db
        .prepare(
          `SELECT id FROM users WHERE school_id = ? AND role IN ('teacher', 'head_principal') AND COALESCE(status, 'active') = 'active'
           ORDER BY full_name`,
        )
        .all(schoolId) as Array<{id: string}>;
      const colleagues = facultyUsers.map((u) => getTeacherProfileForUser(u.id, schoolId));
      res.json({profile, colleagues});
    },
  );

  router.put(
    '/teacher/department-profile',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        staffCode: z.string().min(2).max(40),
        department: z.string().min(2).max(120),
        specialization: z.string().min(2).max(160),
        qualification: z.string().min(2).max(160),
        officeRoom: z.string().max(80).default('Staffroom'),
        homeroomClassId: z.string().nullable().optional(),
        bio: z.string().max(500).default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid department profile payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      if (d.homeroomClassId) {
        const cls = db.prepare('SELECT id FROM classes WHERE id = ? AND school_id = ?').get(d.homeroomClassId, schoolId);
        if (!cls) {
          res.status(400).json({error: 'Selected homeroom class does not belong to this school'});
          return;
        }
      }
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO teacher_profiles (user_id, school_id, staff_code, department, specialization, qualification, office_room, homeroom_class_id, bio, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id)
         DO UPDATE SET staff_code = excluded.staff_code, department = excluded.department, specialization = excluded.specialization,
                       qualification = excluded.qualification, office_room = excluded.office_room, homeroom_class_id = excluded.homeroom_class_id,
                       bio = excluded.bio, updated_at = excluded.updated_at`,
      ).run(
        req.auth!.id,
        schoolId,
        d.staffCode.trim(),
        d.department.trim(),
        d.specialization.trim(),
        d.qualification.trim(),
        d.officeRoom.trim(),
        d.homeroomClassId ?? null,
        d.bio.trim(),
        now,
      );

      res.json(getTeacherProfileForUser(req.auth!.id, schoolId));
    },
  );

  router.get(
    '/teacher/cpd',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const isTeacherOnly = req.auth!.role === 'teacher';
      const rows = db
        .prepare(
          `SELECT c.*, u.full_name as teacher_name
           FROM teacher_cpd_records c
           JOIN users u ON c.teacher_user_id = u.id AND u.school_id = c.school_id
           WHERE c.school_id = ? ${isTeacherOnly ? 'AND c.teacher_user_id = ?' : ''}
           ORDER BY CASE c.status WHEN 'pending_approval' THEN 0 ELSE 1 END, c.completed_date DESC`,
        )
        .all(...(isTeacherOnly ? [schoolId, req.auth!.id] : [schoolId])) as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => ({
          id: String(r.id),
          schoolId: String(r.school_id),
          teacherUserId: String(r.teacher_user_id),
          teacherName: String(r.teacher_name),
          title: String(r.title),
          provider: String(r.provider),
          category: String(r.category) as TeacherCpdCategory,
          creditHours: Number(r.credit_hours),
          completedDate: String(r.completed_date),
          certificateRef: String(r.certificate_ref),
          evidenceNotes: String(r.evidence_notes),
          status: String(r.status) as TeacherCpdStatus,
          reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
          reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
          reviewNote: String(r.review_note ?? ''),
          createdAt: String(r.created_at),
        })),
      );
    },
  );

  router.post(
    '/teacher/cpd',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(160),
        provider: z.string().min(2).max(120),
        category: z.enum([
          'Pedagogy',
          'Curriculum & NaCCA',
          'Digital & ICT Literacy',
          'STEM / TVET Practical',
          'Assessment & Inclusion',
        ]),
        creditHours: z.number().min(0.5).max(120),
        completedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        certificateRef: z.string().max(80).optional().default(''),
        evidenceNotes: z.string().max(400).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid CPD record payload', issues: parsed.error.issues});
        return;
      }
      const d = parsed.data;
      const id = `cpd_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO teacher_cpd_records (id, school_id, teacher_user_id, title, provider, category, credit_hours, completed_date, certificate_ref, evidence_notes, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?)`,
      ).run(
        id,
        req.auth!.schoolId,
        req.auth!.id,
        d.title.trim(),
        d.provider.trim(),
        d.category,
        d.creditHours,
        d.completedDate,
        d.certificateRef.trim(),
        d.evidenceNotes.trim(),
        now,
      );

      res.status(201).json({
        id,
        schoolId: req.auth!.schoolId,
        teacherUserId: req.auth!.id,
        teacherName: req.auth!.fullName,
        ...d,
        status: 'pending_approval',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: '',
        createdAt: now,
      });
    },
  );

  router.patch(
    '/teacher/cpd/:id/review',
    requireAuth,
    requireRole('head_principal', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['approved', 'revision_requested']),
        reviewNote: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid CPD review payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const cpdId = String(req.params.id);
      const existing = db
        .prepare('SELECT id, teacher_user_id, title FROM teacher_cpd_records WHERE id = ? AND school_id = ?')
        .get(cpdId, schoolId) as {id: string; teacher_user_id: string; title: string} | undefined;
      if (!existing) {
        res.status(404).json({error: 'CPD record not found'});
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE teacher_cpd_records SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?
         WHERE id = ? AND school_id = ?`,
      ).run(parsed.data.status, req.auth!.fullName, now, parsed.data.reviewNote.trim(), cpdId, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'teacher.cpd_reviewed',
        entityType: 'teacher_cpd_record',
        entityId: cpdId,
        details: {status: parsed.data.status, title: existing.title},
      });

      res.json({ok: true, status: parsed.data.status, reviewedBy: req.auth!.fullName, reviewedAt: now});
    },
  );

  router.get(
    '/teacher/activities-roster',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const activityId = typeof req.query.activityId === 'string' ? req.query.activityId : '';

      const activities = db
        .prepare(
          `SELECT a.*,
            (SELECT COUNT(*) FROM extracurricular_signups es WHERE es.school_id = a.school_id AND es.activity_id = a.id AND es.status = 'enrolled') as enrolled_count
           FROM extracurricular_activities a
           WHERE a.school_id = ?
           ORDER BY a.kind, a.title`,
        )
        .all(schoolId) as Array<Record<string, unknown>>;

      const rosterRows = db
        .prepare(
          `SELECT es.*, s.first_name || ' ' || s.last_name as student_name, s.student_code, c.name as class_name
           FROM extracurricular_signups es
           JOIN students s ON es.student_id = s.id AND s.school_id = es.school_id
           LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = es.school_id
           WHERE es.school_id = ? ${activityId ? 'AND es.activity_id = ?' : ''}
           ORDER BY es.status ASC, s.last_name ASC`,
        )
        .all(...(activityId ? [schoolId, activityId] : [schoolId])) as Array<Record<string, unknown>>;

      res.json({
        activities: activities.map((r) => ({
          id: String(r.id),
          schoolId: String(r.school_id),
          title: String(r.title),
          kind: String(r.kind),
          category: String(r.category),
          description: String(r.description),
          mentorName: String(r.mentor_name),
          scheduleText: String(r.schedule_text),
          location: String(r.location),
          levelScope: String(r.level_scope),
          capacity: Number(r.capacity),
          enrolledCount: Number(r.enrolled_count ?? 0),
          term: String(r.term),
          signupStatus: 'none',
          projectRole: '',
          guardianNote: '',
          signedUpAt: null,
        })),
        roster: rosterRows.map((r) => ({
          signupId: String(r.id),
          activityId: String(r.activity_id),
          studentId: String(r.student_id),
          studentName: String(r.student_name),
          studentCode: String(r.student_code),
          className: String(r.class_name ?? 'Class'),
          status: String(r.status) as TeacherActivityRosterItem['status'],
          projectRole: String(r.project_role),
          guardianNote: String(r.guardian_note ?? ''),
          teacherMilestoneNote: String(r.teacher_milestone_note ?? ''),
          updatedAt: String(r.updated_at),
        })) satisfies TeacherActivityRosterItem[],
      });
    },
  );

  router.patch(
    '/teacher/activities/:activityId/roster/:signupId',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        projectRole: z.string().min(2).max(80).optional(),
        status: z.enum(['enrolled', 'waitlisted', 'withdrawn']).optional(),
        teacherMilestoneNote: z.string().max(400).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid extracurricular roster update payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const activityId = String(req.params.activityId);
      const signupId = String(req.params.signupId);
      const existing = db
        .prepare('SELECT * FROM extracurricular_signups WHERE id = ? AND activity_id = ? AND school_id = ?')
        .get(signupId, activityId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Activity signup record not found'});
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE extracurricular_signups
         SET project_role = ?, status = ?, teacher_milestone_note = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.projectRole?.trim() ?? String(existing.project_role),
        parsed.data.status ?? String(existing.status),
        parsed.data.teacherMilestoneNote !== undefined ? parsed.data.teacherMilestoneNote.trim() : String(existing.teacher_milestone_note ?? ''),
        now,
        signupId,
        schoolId,
      );

      res.json({ok: true, updatedAt: now});
    },
  );

  router.get(
    '/teacher/payslips',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'bursar', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const userId = req.auth!.id;
      const fullName = req.auth!.fullName;

      // Strict privacy boundary: return ONLY the authenticated user's own profile and pay items
      const profileRow =
        (db
          .prepare('SELECT * FROM staff_payroll_profiles WHERE school_id = ? AND user_id = ? LIMIT 1')
          .get(schoolId, userId) as Record<string, unknown> | undefined) ??
        (db
          .prepare(
            `SELECT * FROM staff_payroll_profiles
             WHERE school_id = ? AND user_id IS NULL AND LOWER(staff_name) = LOWER(?) LIMIT 1`,
          )
          .get(schoolId, fullName) as Record<string, unknown> | undefined);

      const profile: StaffPayrollProfile | null = profileRow
        ? {
            id: String(profileRow.id),
            schoolId: String(profileRow.school_id),
            userId: profileRow.user_id ? String(profileRow.user_id) : null,
            staffName: String(profileRow.staff_name),
            roleTitle: String(profileRow.role_title),
            department: String(profileRow.department),
            baseSalaryGhs: Number(profileRow.base_salary_ghs),
            allowancesGhs: Number(profileRow.allowances_ghs),
            ssnitEmployeeGhs: Number(profileRow.ssnit_employee_ghs ?? 0),
            ssnitEmployerGhs: Number(profileRow.ssnit_employer_ghs ?? 0),
            tier3PensionGhs: Number(profileRow.tier3_pension_ghs ?? 0),
            payeTaxGhs: Number(profileRow.paye_tax_ghs ?? 0),
            insuranceDeductionGhs: Number(profileRow.insurance_deduction_ghs ?? 0),
            otherDeductionsGhs: Number(profileRow.other_deductions_ghs ?? 0),
            deductionsGhs: Number(profileRow.deductions_ghs),
            netSalaryGhs: Number(profileRow.net_salary_ghs),
            paymentChannel: String(profileRow.payment_channel) as StaffPayrollProfile['paymentChannel'],
            accountRef: String(profileRow.account_ref),
            isActive: Boolean(profileRow.is_active),
            updatedAt: String(profileRow.updated_at),
          }
        : null;

      const runRows = db
        .prepare('SELECT * FROM payroll_runs WHERE school_id = ? ORDER BY pay_period DESC')
        .all(schoolId) as Array<Record<string, unknown>>;

      const history: Array<{
        runId: string;
        payPeriod: string;
        monthLabel: string;
        runStatus: PayrollRun['status'];
        paidAt: string | null;
        processedAt: string;
        item: PayrollRunItem;
      }> = [];

      for (const run of runRows) {
        const items = JSON.parse(String(run.items_json ?? '[]')) as PayrollRunItem[];
        const ownItem = items.find(
          (item) =>
            (profile && item.profileId === profile.id) ||
            item.staffName.trim().toLowerCase() === fullName.trim().toLowerCase(),
        );
        if (ownItem) {
          history.push({
            runId: String(run.id),
            payPeriod: String(run.pay_period),
            monthLabel: String(run.month_label),
            runStatus: String(run.status) as PayrollRun['status'],
            paidAt: run.paid_at ? String(run.paid_at) : null,
            processedAt: String(run.processed_at),
            item: ownItem,
          });
        }
      }

      res.json({profile, history});
    },
  );

  router.get(
    '/teacher/leave-requests',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const isTeacherOnly = req.auth!.role === 'teacher';
      const rows = db
        .prepare(
          `SELECT lr.*, u.full_name as teacher_name, COALESCE(tp.department, 'Teaching Faculty') as department
           FROM teacher_leave_requests lr
           JOIN users u ON lr.teacher_user_id = u.id AND u.school_id = lr.school_id
           LEFT JOIN teacher_profiles tp ON lr.teacher_user_id = tp.user_id AND tp.school_id = lr.school_id
           WHERE lr.school_id = ? ${isTeacherOnly ? 'AND lr.teacher_user_id = ?' : ''}
           ORDER BY CASE lr.status WHEN 'pending_principal' THEN 0 ELSE 1 END, lr.created_at DESC`,
        )
        .all(...(isTeacherOnly ? [schoolId, req.auth!.id] : [schoolId])) as Array<Record<string, unknown>>;

      res.json(
        rows.map((r) => ({
          id: String(r.id),
          schoolId: String(r.school_id),
          teacherUserId: String(r.teacher_user_id),
          teacherName: String(r.teacher_name),
          department: String(r.department),
          leaveType: String(r.leave_type) as TeacherLeaveType,
          startDate: String(r.start_date),
          endDate: String(r.end_date),
          daysCount: Number(r.days_count),
          reason: String(r.reason),
          coverTeacherName: String(r.cover_teacher_name ?? ''),
          handoverNotes: String(r.handover_notes ?? ''),
          status: String(r.status) as TeacherLeaveStatus,
          reviewedBy: r.reviewed_by ? String(r.reviewed_by) : null,
          reviewedAt: r.reviewed_at ? String(r.reviewed_at) : null,
          reviewNote: String(r.review_note ?? ''),
          createdAt: String(r.created_at),
          updatedAt: String(r.updated_at),
        })),
      );
    },
  );

  router.post(
    '/teacher/leave-requests',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        leaveType: z.enum([
          'Annual Leave',
          'Sick / Medical',
          'Maternity / Paternity',
          'Study / Exam Leave',
          'Compassionate',
          'Official Duty',
        ]),
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        reason: z.string().min(4).max(500),
        coverTeacherName: z.string().max(120).optional().default(''),
        handoverNotes: z.string().max(500).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid leave request payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const startMs = Date.parse(`${d.startDate}T00:00:00Z`);
      const endMs = Date.parse(`${d.endDate}T00:00:00Z`);
      if (Number.isNaN(startMs) || Number.isNaN(endMs) || endMs < startMs) {
        res.status(400).json({error: 'End date must be on or after start date'});
        return;
      }

      const daysCount = Math.max(1, Math.round((endMs - startMs) / 86400000) + 1);
      const id = `lvr_${crypto.randomUUID().slice(0, 10)}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO teacher_leave_requests (id, school_id, teacher_user_id, leave_type, start_date, end_date, days_count, reason, cover_teacher_name, handover_notes, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_principal', ?, ?)`,
      ).run(
        id,
        req.auth!.schoolId,
        req.auth!.id,
        d.leaveType,
        d.startDate,
        d.endDate,
        daysCount,
        d.reason.trim(),
        d.coverTeacherName.trim(),
        d.handoverNotes.trim(),
        now,
        now,
      );

      res.status(201).json({
        id,
        schoolId: req.auth!.schoolId,
        teacherUserId: req.auth!.id,
        teacherName: req.auth!.fullName,
        leaveType: d.leaveType,
        startDate: d.startDate,
        endDate: d.endDate,
        daysCount,
        reason: d.reason.trim(),
        coverTeacherName: d.coverTeacherName.trim(),
        handoverNotes: d.handoverNotes.trim(),
        status: 'pending_principal',
        reviewedBy: null,
        reviewedAt: null,
        reviewNote: '',
        createdAt: now,
        updatedAt: now,
      });
    },
  );

  router.patch(
    '/teacher/leave-requests/:id/cancel',
    requireAuth,
    requireRole('teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const leaveId = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM teacher_leave_requests WHERE id = ? AND school_id = ?')
        .get(leaveId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Leave request not found'});
        return;
      }
      if (String(existing.teacher_user_id) !== req.auth!.id && req.auth!.role === 'teacher') {
        res.status(403).json({error: 'Teachers can only cancel their own leave requests'});
        return;
      }
      if (existing.status !== 'pending_principal') {
        res.status(409).json({error: `Only pending leave requests can be cancelled (currently ${String(existing.status)})`});
        return;
      }
      const now = new Date().toISOString();
      db.prepare(`UPDATE teacher_leave_requests SET status = 'cancelled', updated_at = ? WHERE id = ? AND school_id = ?`).run(
        now,
        leaveId,
        schoolId,
      );
      res.json({ok: true, status: 'cancelled', updatedAt: now});
    },
  );

  router.patch(
    '/teacher/leave-requests/:id/decision',
    requireAuth,
    requireRole('head_principal', 'school_admin', 'proprietor', 'school_owner'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['approved', 'rejected']),
        reviewNote: z.string().max(300).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid leave decision payload'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const leaveId = String(req.params.id);
      const existing = db
        .prepare('SELECT * FROM teacher_leave_requests WHERE id = ? AND school_id = ?')
        .get(leaveId, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Leave request not found'});
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE teacher_leave_requests
         SET status = ?, reviewed_by = ?, reviewed_at = ?, review_note = ?, updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(parsed.data.status, req.auth!.fullName, now, parsed.data.reviewNote.trim(), now, leaveId, schoolId);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: `teacher.leave_${parsed.data.status}`,
        entityType: 'teacher_leave_request',
        entityId: leaveId,
        details: {teacherUserId: existing.teacher_user_id, leaveType: existing.leave_type},
      });

      res.json({ok: true, status: parsed.data.status, reviewedBy: req.auth!.fullName, reviewedAt: now});
    },
  );

  // --- P3 Immutable Audit Logs & Verification ---
  router.get('/audit-logs', requireAuth, requireRole('proprietor', 'head_principal', 'bursar', 'school_owner', 'school_admin'), (req: AuthenticatedRequest, res) => {
    const schoolId = req.auth!.schoolId;
    const verification = verifyAuditChain(db, schoolId);
    const limitParam = Math.min(250, Math.max(20, Number(req.query.limit) || 150));
    const rows = db
      .prepare('SELECT * FROM audit_logs WHERE school_id = ? ORDER BY rowid DESC LIMIT ?')
      .all(schoolId, limitParam) as Array<Record<string, unknown>>;

    res.json({
      chainVerification: verification,
      entries: rows.map((r) => {
        const parsedDetails = JSON.parse(String(r.details_json)) as Record<string, unknown>;
        return {
          id: r.id,
          schoolId: r.school_id,
          actorId: r.actor_id,
          actorName: r.actor_name,
          actorRole: r.actor_role,
          action: r.action,
          entityType: r.entity_type,
          entityId: r.entity_id,
          details: parsedDetails,
          deviceInfo: String(parsedDetails.device ?? r.device_info ?? 'Web Browser'),
          prevHash: r.prev_hash,
          entryHash: r.entry_hash,
          createdAt: r.created_at,
        };
      }),
    });
  });

  registerBursaryRoutes(router, db);
  registerAdminRoutes(router, db);

  return router;
}
