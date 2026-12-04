export type SchoolLevel = 'Nursery' | 'KG' | 'Primary' | 'JHS' | 'SHS' | 'TVET';

export const SCHOOL_LEVEL_OPTIONS: Array<{
  value: SchoolLevel;
  label: string;
  shortLabel: string;
}> = [
  {value: 'Nursery', label: 'Nursery (Early Years)', shortLabel: 'Nursery'},
  {value: 'KG', label: 'Kindergarten (KG 1–2)', shortLabel: 'KG'},
  {value: 'Primary', label: 'Primary (B1–B6)', shortLabel: 'Primary'},
  {value: 'JHS', label: 'Junior High (JHS 1–3)', shortLabel: 'JHS'},
  {value: 'SHS', label: 'Senior High (SHS 1–3)', shortLabel: 'SHS'},
  {value: 'TVET', label: 'TVET / Vocational', shortLabel: 'TVET / Vocational'},
];

export function formatSchoolLevel(level?: SchoolLevel | string | null): string {
  if (!level) return '';
  if (level === 'TVET') return 'TVET / Vocational';
  return String(level);
}

export type ClassCurriculum = 'GES' | 'International' | 'TVET/Vocational';
export type {CurriculumFrameworkId} from './curriculumTemplates';
import type {CurriculumFrameworkId} from './curriculumTemplates';

export type UserRole =
  | 'proprietor'
  | 'head_principal'
  | 'bursar'
  | 'teacher'
  | 'proctor'
  | 'school_admin'
  | 'parent'
  | 'student'
  | 'school_owner';

export const SCHOOL_SECTION_ROLES: Array<{
  role: 'proprietor' | 'head_principal' | 'school_admin' | 'bursar' | 'teacher' | 'parent' | 'student';
  label: string;
  shortLabel: string;
  description: string;
}> = [
  {
    role: 'proprietor',
    label: 'Proprietor',
    shortLabel: 'Proprietor',
    description: 'School owner governance, final payroll fund-release approval, branding, 7-portal provisioning & P&L',
  },
  {
    role: 'head_principal',
    label: 'Head / Principal',
    shortLabel: 'Principal',
    description: 'Academic supervision, payroll & SSNIT validation, lesson note approvals & student restrictions',
  },
  {
    role: 'school_admin',
    label: 'Administrator / IT Office',
    shortLabel: 'Admin & IT',
    description: 'School operations, IT systems & staff oversight; validates payroll alongside Principal & Accounts',
  },
  {
    role: 'bursar',
    label: 'Accounts / Bursary',
    shortLabel: 'Accounts',
    description: 'Computes payroll, SSNIT, pension & insurance, fee invoices & MTN/Telecel/AT MoMo matching',
  },
  {
    role: 'teacher',
    label: 'Teaching Staff',
    shortLabel: 'Teachers',
    description: 'Offline attendance, score entry, homework, lesson notes & library sheets',
  },
  {
    role: 'parent',
    label: 'Parent Portal',
    shortLabel: 'Parent',
    description: 'Linked wards’ attendance, report cards, MoMo fee status & weekly digests',
  },
  {
    role: 'student',
    label: 'Student Tab',
    shortLabel: 'Student',
    description: 'Timetable, homework, library & report cards with real-time restriction enforcement',
  },
];

export const ALL_USER_ROLE_OPTIONS: Array<{
  role: Exclude<UserRole, 'school_owner'>;
  label: string;
  category: 'Leadership' | 'Operations' | 'Academic' | 'Family';
}> = [
  {role: 'proprietor', label: 'Proprietor / Owner', category: 'Leadership'},
  {role: 'head_principal', label: 'Head / Principal', category: 'Leadership'},
  {role: 'school_admin', label: 'Administrator / IT Office', category: 'Operations'},
  {role: 'bursar', label: 'Accounts / Bursary', category: 'Operations'},
  {role: 'teacher', label: 'Teaching Staff', category: 'Academic'},
  {role: 'proctor', label: 'Exam Proctor', category: 'Academic'},
  {role: 'parent', label: 'Parent / Guardian', category: 'Family'},
  {role: 'student', label: 'Student Account', category: 'Family'},
];

export function isProprietorRole(role: UserRole): boolean {
  return role === 'proprietor' || role === 'school_owner';
}

export function isLeadershipRole(role: UserRole): boolean {
  return role === 'proprietor' || role === 'head_principal' || role === 'school_owner' || role === 'school_admin';
}

export function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case 'proprietor':
    case 'school_owner':
      return 'Proprietor';
    case 'head_principal':
      return 'Head / Principal';
    case 'bursar':
      return 'Accounts / Bursary';
    case 'teacher':
      return 'Teaching Staff';
    case 'proctor':
      return 'Exam Proctor';
    case 'school_admin':
      return 'Admin / IT Office';
    case 'parent':
      return 'Parent';
    case 'student':
      return 'Student';
  }
}

export type GradingPreset =
  | 'nacca'
  | 'bece'
  | 'wassce'
  | 'cambridge_igcse'
  | 'british_eyfs'
  | 'ib_myp'
  | 'american_gpa'
  | 'tvet_cbt'
  | 'custom';

export type CurriculumTrack =
  | 'Ghana National (NaCCA / BECE / WASSCE)'
  | 'Cambridge International (Checkpoint / IGCSE / A-Level)'
  | 'British National (EYFS / Key Stages)'
  | 'IB Continuum (PYP / MYP / DP)'
  | 'American / AP Curriculum'
  | 'Dual Track (Ghana + International)'
  | 'TVET / Technical & Vocational';

export interface GradeBoundary {
  min: number;
  max: number;
  grade: string;
  remark: string;
  pass: boolean;
}

export interface GradingConfig {
  preset: GradingPreset;
  label: string;
  classWeight: number;
  examWeight: number;
  maxClassScore: number;
  maxExamScore: number;
  boundaries: GradeBoundary[];
}

export type BrandDesignPresetId = 'quantum_indigo' | 'solar_coral' | 'emerald_growth';

export interface BrandPalette {
  primary: string;
  primaryHover: string;
  primaryText: string;
  secondary: string;
  surfaceTint: string;
  borderTint: string;
  contrastRatio: number;
  presetId?: BrandDesignPresetId | 'custom';
  ctaBg?: string;
}

export interface School {
  id: string;
  code: string;
  name: string;
  motto: string;
  levels: SchoolLevel[];
  curriculumTrack: string;
  region: string;
  district: string;
  logoUrl: string;
  palette: BrandPalette;
  gradingConfig: GradingConfig;
  activeTerm: string;
  academicYear: string;
  momoMerchantCode: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankBranch: string;
  staffApprovalDelegated?: boolean;
  staffApprovalDelegatedBy?: string | null;
  staffApprovalDelegatedAt?: string | null;
  createdAt: string;
}

export interface AuthUser {
  id: string;
  schoolId: string;
  email: string;
  phone: string;
  fullName: string;
  role: UserRole;
  status?: 'active' | 'suspended';
  assignedClassIds: string[];
  linkedStudentIds: string[];
  branchId?: string | null;
  branchName?: string | null;
  designation?: string;
  department?: string;
  reportsToUserId?: string | null;
  reportsToName?: string | null;
  permissions?: string[];
  twoFactorEnabled?: boolean;
}

export interface SchoolClass {
  id: string;
  schoolId: string;
  name: string;
  level: SchoolLevel;
  curriculum: ClassCurriculum;
  programme?: string;
  stream: string;
  teacherId: string | null;
  teacherName?: string;
  academicYear: string;
  studentCount?: number;
  branchId?: string | null;
  branchName?: string | null;
  capacity?: number;
}

export interface Student {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  level?: SchoolLevel;
  curriculum?: ClassCurriculum;
  curriculumOverride?: ClassCurriculum | null;
  studentCode: string;
  momoRef: string;
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  dob: string;
  house: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianRelationship: string;
  dpaConsentSms: boolean;
  dpaConsentPhoto: boolean;
  dpaConsentUpdatedAt: string;
  status: 'active' | 'withdrawn' | 'graduated';
  version: number;
  updatedAt: string;
  branchId?: string | null;
  branchName?: string | null;
}

export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';

export interface AttendanceRecord {
  id?: string;
  schoolId: string;
  studentId: string;
  classId: string;
  date: string;
  status: AttendanceStatus;
  note: string;
  recordedBy: string;
  version: number;
  clientUpdatedAt: string;
  updatedAt: string;
}

export interface AttendanceConflict {
  studentId: string;
  date: string;
  expectedVersion: number;
  serverVersion: number;
  serverStatus: AttendanceStatus;
  clientStatus: AttendanceStatus;
  serverUpdatedAt: string;
}

export interface GradeRecord {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  classId: string;
  subject: string;
  term: string;
  academicYear: string;
  classScore: number;
  examScore: number;
  totalScore: number;
  gradeLetter: string;
  gradeRemark: string;
  teacherRemark: string;
  recordedBy: string;
  curriculumFramework?: CurriculumFrameworkId;
  gradingRuleLabel?: string;
  version: number;
  updatedAt: string;
}

export interface FeeStructure {
  id: string;
  schoolId: string;
  level: SchoolLevel;
  term: string;
  academicYear: string;
  tuitionGhs: number;
  ptaGhs: number;
  feedingGhs: number;
  ictLabGhs: number;
  totalGhs: number;
}

export interface FeeInvoice {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  className?: string;
  guardianPhone?: string;
  term: string;
  academicYear: string;
  momoRef: string;
  amountDueGhs: number;
  amountPaidGhs: number;
  balanceGhs: number;
  status: 'unpaid' | 'partial' | 'paid' | 'overpaid';
  updatedAt: string;
}

export type MomoProvider = 'MTN MoMo' | 'Telecel Cash' | 'AT Money' | 'Bank Transfer';

export interface MomoTransaction {
  id: string;
  schoolId: string;
  provider: MomoProvider;
  externalTxId: string;
  momoRef: string;
  payerPhone: string;
  amountGhs: number;
  matchedStudentId: string | null;
  matchedStudentName?: string;
  matchedInvoiceId: string | null;
  matchStatus: 'auto_matched' | 'manual_matched' | 'unmatched_suspense' | 'partial' | 'overpaid';
  notes: string;
  receivedAt: string;
}

export interface WeeklyReport {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  guardianName?: string;
  guardianPhone?: string;
  weekLabel: string;
  channel: 'SMS' | 'WhatsApp' | 'Portal';
  summaryText: string;
  attendanceRate: number;
  avgScore: number;
  feeBalanceGhs: number;
  deliveryStatus: 'queued' | 'sent' | 'delivered';
  createdAt: string;
  sentAt: string | null;
}

export interface AuditLogEntry {
  id: string;
  schoolId: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  prevHash: string;
  entryHash: string;
  deviceInfo?: string;
  createdAt: string;
}

export interface BackgroundJob {
  id: string;
  schoolId: string;
  jobType: 'weekly_digest_sms' | 'pdf_report_batch' | 'csv_import';
  status: 'queued' | 'processing' | 'completed' | 'failed';
  attempts: number;
  resultSummary: string;
  createdAt: string;
  completedAt: string | null;
}

export interface TimetableSlot {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  dayOfWeek: string;
  startTime: string;
  endTime: string;
  subject: string;
  teacherName: string;
  room: string;
}

export interface HomeworkAssignment {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  title: string;
  instructions: string;
  dueDate: string;
  maxPoints?: number;
  submissionType?: 'online' | 'in_class';
  curriculum?: ClassCurriculum;
  createdBy: string;
  createdAt: string;
}

export interface LessonNote {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  weekNumber: number;
  strand: string;
  subStrand: string;
  content: string;
  status: 'draft' | 'submitted' | 'approved' | 'revision_requested';
  authorName: string;
  calendarEventId?: string | null;
  calendarEventTitle?: string | null;
  scheduledDate?: string | null;
  syllabusCode?: string;
  curriculum?: ClassCurriculum;
  curriculumFramework?: CurriculumFrameworkId;
  templateSections?: Record<string, string>;
  objectives?: string;
  materials?: string;
  assessmentPlan?: string;
  reviewerNote?: string;
  reviewedBy?: string | null;
  updatedAt: string;
}

export interface LearningResource {
  id: string;
  schoolId: string;
  level: SchoolLevel;
  subject: string;
  title: string;
  summary: string;
  sizeKb: number;
  offlineReady: boolean;
  contentMarkdown: string;
}

export type StudentRestrictionCategory =
  | 'fees_arrears'
  | 'disciplinary'
  | 'library_overdue'
  | 'exam_hold'
  | 'portal_locked';

export interface StudentRestriction {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  className?: string;
  category: StudentRestrictionCategory;
  reason: string;
  blockPortal: boolean;
  blockGrades: boolean;
  blockLibrary: boolean;
  blockHomework: boolean;
  isActive: boolean;
  restrictedById: string;
  restrictedByName: string;
  restrictedByRole: UserRole;
  createdAt: string;
  updatedAt: string;
  liftedAt: string | null;
}

export interface LibraryBook {
  id: string;
  schoolId: string;
  isbn: string;
  title: string;
  author: string;
  category: 'Textbook' | 'Past Papers' | 'Storybook' | 'Reference';
  curriculum: ClassCurriculum;
  level: SchoolLevel;
  subject: string;
  totalCopies: number;
  availableCopies: number;
  shelfCode: string;
  createdAt: string;
}

export interface LibraryLoan {
  id: string;
  schoolId: string;
  bookId: string;
  bookTitle?: string;
  studentId: string;
  studentName?: string;
  studentCode?: string;
  className?: string;
  borrowedAt: string;
  dueDate: string;
  returnedAt: string | null;
  status: 'borrowed' | 'returned' | 'overdue';
  issuedBy: string;
}

export type ParentHomeworkStatus = 'due' | 'submitted' | 'late' | 'graded';

export interface ParentHomeworkItem extends HomeworkAssignment {
  submissionStatus: ParentHomeworkStatus;
  submittedAt: string | null;
  submissionNote: string;
  submittedLate: boolean;
}

export interface ParentTeacherContact {
  id: string;
  fullName: string;
  role: UserRole;
  email: string;
  phone: string;
  isHomeroom: boolean;
  subjects: string[];
}

export interface ParentMessage {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  parentUserId: string;
  teacherUserId: string;
  teacherName?: string;
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  subject: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export type NotificationDigestMode = 'instant' | 'daily' | 'weekly';

export interface ParentAlertPreferences {
  id: string;
  schoolId: string;
  userId: string;
  studentId: string;
  gradeDrops: boolean;
  absenceLateness: boolean;
  missedHomework: boolean;
  behaviorNotes: boolean;
  feeReminders: boolean;
  gradeThreshold: number;
  channelPush: boolean;
  channelEmail: boolean;
  channelSms: boolean;
  channelWhatsapp: boolean;
  channelInApp: boolean;
  digestMode: NotificationDigestMode;
  digestTime: string;
  digestDay: string;
  quietHoursEnabled: boolean;
  updatedAt: string;
}

export interface BehaviorNote {
  id: string;
  schoolId: string;
  studentId: string;
  studentName?: string;
  category: 'commendation' | 'behavior' | 'academic' | 'pastoral';
  title: string;
  note: string;
  recordedBy: string;
  createdAt: string;
}

export interface ParentAlertItem {
  id: string;
  type: 'grade' | 'attendance' | 'homework' | 'behavior' | 'fee';
  severity: 'info' | 'warning' | 'critical';
  title: string;
  detail: string;
  date: string;
  enabled: boolean;
}

export type CalendarEventType = 'holiday' | 'exam' | 'pta' | 'sports' | 'term_date';

export interface SchoolCalendarEvent {
  id: string;
  schoolId: string;
  title: string;
  eventType: CalendarEventType;
  startDate: string;
  endDate: string;
  description: string;
  level: string;
  createdAt: string;
}

export type AnnouncementScope = 'school' | 'class';
export type AnnouncementCategory = 'Newsletter' | 'Urgent' | 'PTA' | 'Academic' | 'Class Update';

export interface SchoolAnnouncement {
  id: string;
  schoolId: string;
  scope: AnnouncementScope;
  classId: string | null;
  className?: string | null;
  title: string;
  category: AnnouncementCategory;
  body: string;
  authorName: string;
  authorRole: UserRole;
  publishedAt: string;
  pinned: boolean;
}

export interface CohortClassmate {
  id: string;
  firstName: string;
  lastName: string;
  studentCode: string;
  house: string;
  curriculum: ClassCurriculum;
}

export interface ParentCohortData {
  classInfo: SchoolClass | null;
  homeroomTeacher: ParentTeacherContact | null;
  classmates: CohortClassmate[];
  classAnnouncements: SchoolAnnouncement[];
}

export interface ProgressTrendTermSubject {
  subject: string;
  totalScore: number;
  gradeLetter: string;
  gradeRemark: string;
}

export interface ProgressTrendTermPoint {
  termKey: string;
  term: string;
  academicYear: string;
  averageScore: number;
  deltaFromPrev: number | null;
  subjectCount: number;
  highestSubject: string | null;
  lowestSubject: string | null;
  subjects: ProgressTrendTermSubject[];
}

export interface SubjectTrendDelta {
  subject: string;
  latestScore: number;
  previousScore: number | null;
  delta: number | null;
  latestGrade: string;
}

export interface ParentProgressTrendsData {
  terms: ProgressTrendTermPoint[];
  overallDelta: number | null;
  latestAverage: number;
  subjects: string[];
  subjectDeltas: SubjectTrendDelta[];
}

export type ActivityKind = 'club' | 'project' | 'sports' | 'competition';

export interface ExtracurricularActivity {
  id: string;
  schoolId: string;
  title: string;
  kind: ActivityKind;
  category: string;
  description: string;
  mentorName: string;
  scheduleText: string;
  location: string;
  levelScope: string;
  capacity: number;
  enrolledCount: number;
  term: string;
  signupStatus: 'none' | 'enrolled' | 'waitlisted' | 'withdrawn';
  projectRole: string;
  guardianNote: string;
  signedUpAt: string | null;
}

export type ConferenceMeetingMode = 'In-Person' | 'Video Call' | 'Phone Call';
export type ConferenceSlotStatus = 'available' | 'booked' | 'completed' | 'cancelled';

export interface ConferenceSlot {
  id: string;
  schoolId: string;
  teacherUserId: string;
  teacherName: string;
  teacherRole?: UserRole;
  slotDate: string;
  startTime: string;
  endTime: string;
  location: string;
  meetingMode: ConferenceMeetingMode;
  status: ConferenceSlotStatus;
  bookedStudentId: string | null;
  bookedStudentName?: string | null;
  bookedByParentId: string | null;
  agendaNote: string;
}

export type PermissionSlipType = 'field_trip' | 'photo_consent' | 'medical' | 'sports_travel' | 'club_excursion';

export interface PermissionSlipItem {
  id: string;
  schoolId: string;
  title: string;
  slipType: PermissionSlipType;
  classId: string | null;
  className?: string | null;
  eventDate: string;
  dueDate: string;
  summary: string;
  fullTerms: string;
  feeGhs: number;
  createdBy: string;
  responseStatus: 'pending' | 'approved' | 'declined';
  guardianSignature: string;
  emergencyPhone: string;
  medicalNotes: string;
  respondedAt: string | null;
}

export type DownloadableDocumentKind = 'report_card' | 'transcript' | 'certificate' | 'fee_receipt';

export interface DownloadableDocumentItem {
  id: string;
  kind: DownloadableDocumentKind;
  title: string;
  subtitle: string;
  term: string;
  academicYear: string;
  issuedAt: string;
  verificationCode: string;
  lockedByRestriction: boolean;
  lockReason: string | null;
}

// --- School Owner / Proprietor Executive Hub Types ---
export type ExpenseCategory =
  | 'Payroll'
  | 'Utilities'
  | 'Feeding & Canteen'
  | 'Learning Materials'
  | 'Supplies'
  | 'Maintenance & Repairs'
  | 'Transport'
  | 'Rent & Lease'
  | 'Admin & Regulatory';

export const EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Payroll',
  'Utilities',
  'Feeding & Canteen',
  'Learning Materials',
  'Supplies',
  'Maintenance & Repairs',
  'Transport',
  'Rent & Lease',
  'Admin & Regulatory',
];

export interface SchoolExpense {
  id: string;
  schoolId: string;
  expenseDate: string;
  category: ExpenseCategory;
  vendor: string;
  description: string;
  amountGhs: number;
  paymentMethod: 'Bank Transfer' | 'MTN MoMo' | 'Cashier Voucher' | 'Cheque';
  referenceCode: string;
  recordedBy: string;
  status: 'approved' | 'paid' | 'pending';
  createdAt: string;
}

export interface StaffPayrollProfile {
  id: string;
  schoolId: string;
  userId: string | null;
  staffName: string;
  roleTitle: string;
  department: string;
  baseSalaryGhs: number;
  allowancesGhs: number;
  ssnitEmployeeGhs: number;
  ssnitEmployerGhs: number;
  tier3PensionGhs: number;
  payeTaxGhs: number;
  insuranceDeductionGhs: number;
  otherDeductionsGhs: number;
  deductionsGhs: number;
  netSalaryGhs: number;
  paymentChannel: 'GCB Bank' | 'Ecobank Ghana' | 'MTN MoMo' | 'Telecel Cash' | 'Stanbic Bank';
  accountRef: string;
  isActive: boolean;
  updatedAt: string;
}

export interface PayrollRunItem {
  profileId: string;
  staffName: string;
  roleTitle: string;
  department: string;
  baseSalaryGhs: number;
  allowancesGhs: number;
  ssnitEmployeeGhs: number;
  ssnitEmployerGhs: number;
  tier3PensionGhs: number;
  payeTaxGhs: number;
  insuranceDeductionGhs: number;
  otherDeductionsGhs: number;
  deductionsGhs: number;
  netSalaryGhs: number;
  paymentChannel: string;
  accountRef: string;
}

export type PayrollRunStatus =
  | 'computed_by_accounts'
  | 'validated_partial'
  | 'ready_for_proprietor'
  | 'returned_for_revision'
  | 'paid'
  | 'processed';

export interface PayrollRun {
  id: string;
  schoolId: string;
  payPeriod: string;
  monthLabel: string;
  totalGrossGhs: number;
  totalSsnitEmployeeGhs: number;
  totalSsnitEmployerGhs: number;
  totalTier3PensionGhs: number;
  totalPayeTaxGhs: number;
  totalInsuranceGhs: number;
  totalDeductionsGhs: number;
  totalNetGhs: number;
  totalEmployerCostGhs: number;
  staffCount: number;
  status: PayrollRunStatus;
  processedBy: string;
  processedAt: string;
  principalValidatedBy: string | null;
  principalValidatedAt: string | null;
  principalValidationNote: string;
  adminItValidatedBy: string | null;
  adminItValidatedAt: string | null;
  adminItValidationNote: string;
  proprietorApprovedBy: string | null;
  proprietorApprovedAt: string | null;
  returnedBy: string | null;
  returnReason: string | null;
  paidAt: string | null;
  items: PayrollRunItem[];
}

export type BroadcastAudience = 'all_school' | 'all_staff' | 'teachers' | 'parents' | 'students' | 'class';
export type BroadcastChannel = 'Portal' | 'SMS' | 'WhatsApp' | 'Email';

export interface OwnerBroadcast {
  id: string;
  schoolId: string;
  audience: BroadcastAudience;
  classId: string | null;
  className?: string | null;
  channels: BroadcastChannel[];
  title: string;
  message: string;
  recipientCount: number;
  sentBy: string;
  sentByRole: UserRole;
  createdAt: string;
}

export interface EnrollmentSnapshotPoint {
  id: string;
  term: string;
  academicYear: string;
  termLabel: string;
  totalEnrolled: number;
  targetCapacity: number;
  newAdmissions: number;
  withdrawals: number;
}

export interface ClassRevenueBreakdown {
  classId: string;
  className: string;
  level: SchoolLevel;
  curriculum: ClassCurriculum;
  studentCount: number;
  billedGhs: number;
  collectedGhs: number;
  outstandingGhs: number;
  collectionRate: number;
}

export interface ClassAcademicSummary {
  classId: string;
  className: string;
  level: SchoolLevel;
  curriculum: ClassCurriculum;
  teacherName: string;
  studentCount: number;
  gradedEntries: number;
  averageScore: number;
  passRate: number;
  attendanceRate: number;
  needsAttention: boolean;
}

export interface SubjectAcademicSummary {
  subject: string;
  entriesCount: number;
  averageScore: number;
  passRate: number;
}

export interface OwnerBriefingSummary {
  school: School;
  generatedAt: string;
  financial: {
    totalBilledGhs: number;
    totalCollectedGhs: number;
    totalOutstandingGhs: number;
    collectionRate: number;
    totalExpensesGhs: number;
    totalPayrollPaidGhs: number;
    monthlyPayrollCommitmentGhs: number;
    totalOutflowsGhs: number;
    netSurplusGhs: number;
    operatingMarginPct: number;
    suspenseCount: number;
    suspenseAmountGhs: number;
    byProvider: Array<{provider: string; amountGhs: number; txCount: number}>;
    revenueByClass: ClassRevenueBreakdown[];
    expenseByCategory: Array<{category: ExpenseCategory; amountGhs: number}>;
    cashflowSeries: Array<{label: string; revenueGhs: number; payrollGhs: number; operatingExpenseGhs: number}>;
  };
  academics: {
    schoolAverageScore: number;
    overallPassRate: number;
    overallAttendanceRate: number;
    totalGradedRecords: number;
    pendingLessonNotes: number;
    activeRestrictionsCount: number;
    classComparison: ClassAcademicSummary[];
    subjectComparison: SubjectAcademicSummary[];
  };
  enrollment: {
    activeStudents: number;
    targetCapacity: number;
    utilizationPct: number;
    maleCount: number;
    femaleCount: number;
    staffCount: number;
    pupilTeacherRatio: string;
    byLevel: Array<{level: SchoolLevel; count: number}>;
    byCurriculum: Array<{curriculum: ClassCurriculum; count: number}>;
    trend: EnrollmentSnapshotPoint[];
  };
  compliance: {
    dpaSmsConsentRate: number;
    dpaPhotoConsentRate: number;
    auditEntriesCount: number;
    auditChainValid: boolean;
    overdueLoansCount: number;
  };
  alerts: Array<{
    id: string;
    domain: 'financial' | 'academic' | 'compliance' | 'operations';
    severity: 'info' | 'warning' | 'critical';
    title: string;
    detail: string;
    actionTab: string;
  }>;
}

export interface GesCompliancePacket {
  reportRef: string;
  generatedAt: string;
  school: {
    name: string;
    code: string;
    region: string;
    district: string;
    activeTerm: string;
    academicYear: string;
    curriculumTrack: string;
    gradingLabel: string;
  };
  summary: {
    totalActiveLearners: number;
    maleLearners: number;
    femaleLearners: number;
    teachingStaffCount: number;
    totalStaffAccounts: number;
    pupilTeacherRatio: string;
    termAttendanceRate: number;
    schoolAverageScore: number;
    overallPassRate: number;
    dpaSmsConsentPct: number;
    dpaPhotoConsentPct: number;
    auditChainVerified: boolean;
  };
  levelMatrix: Array<{
    level: SchoolLevel;
    classesCount: number;
    maleCount: number;
    femaleCount: number;
    totalCount: number;
    avgScore: number;
  }>;
  curriculumMatrix: Array<{
    curriculum: ClassCurriculum;
    learnersCount: number;
    sharePct: number;
  }>;
  checklist: Array<{
    item: string;
    authority: 'GES / NaCCA' | 'CTVET' | 'Data Protection Act 843' | 'Internal Audit';
    status: 'Compliant' | 'Action Required';
    metric: string;
  }>;
}

export type StaffAssignableRole =
  | 'proprietor'
  | 'head_principal'
  | 'school_admin'
  | 'bursar'
  | 'teacher'
  | 'proctor';

export type FamilyPortalRole = 'parent' | 'student';

export type StaffAssignmentActionType = 'new_account' | 'role_change';

export type StaffAssignmentStatus =
  | 'pending_dual_validation'
  | 'validated_partial'
  | 'ready_for_proprietor'
  | 'approved'
  | 'rejected';

export interface StaffAssignmentRequest {
  id: string;
  schoolId: string;
  actionType: StaffAssignmentActionType;
  targetUserId: string | null;
  fullName: string;
  email: string;
  phone: string;
  requestedRole: StaffAssignableRole;
  previousRole: UserRole | null;
  assignedClassIds: string[];
  rationale: string;
  status: StaffAssignmentStatus;
  requestedById: string;
  requestedByName: string;
  requestedByRole: UserRole;
  requestedAt: string;
  principalValidatedBy: string | null;
  principalValidatedAt: string | null;
  principalNote: string;
  adminItValidatedBy: string | null;
  adminItValidatedAt: string | null;
  adminItNote: string;
  finalizedBy: string | null;
  finalizedAt: string | null;
  finalizedVia: 'proprietor' | 'delegated' | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
}

export const STAFF_ASSIGNABLE_ROLES: StaffAssignableRole[] = [
  'proprietor',
  'head_principal',
  'school_admin',
  'bursar',
  'teacher',
  'proctor',
];

export function isStaffAssignableRole(role: string): role is StaffAssignableRole {
  return (STAFF_ASSIGNABLE_ROLES as string[]).includes(role);
}

export function isFamilyPortalRole(role: string): role is FamilyPortalRole {
  return role === 'parent' || role === 'student';
}

// --- Teachers Hub Types ---
export interface TeacherClassSubjectOption {
  key: string;
  classId: string;
  className: string;
  level: SchoolLevel;
  curriculum: ClassCurriculum;
  curriculumFramework?: CurriculumFrameworkId;
  programme?: string;
  subject: string;
  studentCount: number;
  isHomeroom: boolean;
  room: string;
  periodsPerWeek: number;
}

export interface PeriodAttendanceRecord {
  id: string;
  schoolId: string;
  studentId: string;
  classId: string;
  date: string;
  periodLabel: string;
  subject: string;
  status: AttendanceStatus;
  note: string;
  parentAlertedAt: string | null;
  recordedBy: string;
  updatedAt: string;
}

export interface MissedLessonAlertLog {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  classId: string;
  subject: string;
  periodLabel: string;
  date: string;
  channel: string;
  deliveryNote: string;
  sentBy: string;
  sentAt: string;
}

export type TeacherAssessmentType = 'assignment' | 'quiz' | 'exam' | 'practical';

export interface TeacherAssessment {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  term: string;
  academicYear: string;
  assessmentType: TeacherAssessmentType;
  assessmentSubtype?: string;
  curriculumFramework?: CurriculumFrameworkId;
  title: string;
  maxScore: number;
  weightPct: number;
  dueDate: string;
  createdBy: string;
  createdAt: string;
  gradedCount?: number;
}

export interface TeacherAssessmentScore {
  id: string;
  schoolId: string;
  assessmentId: string;
  studentId: string;
  score: number;
  remark: string;
  gradedBy: string;
  updatedAt: string;
}

export interface TeacherSubmissionDetail {
  submissionId: string | null;
  homeworkId: string;
  homeworkTitle: string;
  subject: string;
  dueDate: string;
  maxPoints: number;
  studentId: string;
  studentName: string;
  studentCode: string;
  status: 'pending' | 'submitted' | 'late' | 'graded';
  submittedAt: string | null;
  note: string;
  attachmentUrl: string;
  score: number | null;
  teacherFeedback: string;
  gradedBy: string | null;
  gradedAt: string | null;
}

export type ExternalConferenceProvider = 'custom_av' | 'whatsapp' | 'google_meet' | 'zoom' | 'other';

export type LiveClassMode =
  | 'Custom A/V Conference'
  | 'Zoom Meeting'
  | 'Google Meet'
  | 'WhatsApp Voice / Video'
  | 'Hybrid Stream'
  | 'Virtual Classroom'
  | 'Lab / Workshop Live';
export type LiveClassStatus = 'scheduled' | 'live' | 'ended';

export function inferConferenceProviderFromUrl(rawUrl: string): ExternalConferenceProvider {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    if (host === 'zoom.us' || host.endsWith('.zoom.us') || host === 'zoom.com' || host.endsWith('.zoom.com')) {
      return 'zoom';
    }
    if (host === 'meet.google.com' || host.endsWith('.meet.google.com')) {
      return 'google_meet';
    }
    if (host === 'wa.me' || host === 'whatsapp.com' || host.endsWith('.whatsapp.com')) {
      return 'whatsapp';
    }
  } catch {
    // Fallback
  }
  return 'other';
}

export function formatConferenceProviderLabel(provider?: ExternalConferenceProvider | null): string {
  switch (provider) {
    case 'whatsapp':
      return 'WhatsApp';
    case 'google_meet':
      return 'Google Meet';
    case 'zoom':
      return 'Zoom';
    case 'other':
      return 'External Call';
    case 'custom_av':
    default:
      return 'Custom A/V';
  }
}

export function sanitizeSafeExternalConferenceUrl(rawInput: string | null | undefined): {
  valid: boolean;
  normalizedUrl: string | null;
  provider: ExternalConferenceProvider | null;
  error?: string;
} {
  const trimmed = (rawInput ?? '').trim();
  if (!trimmed) {
    return {valid: true, normalizedUrl: null, provider: null};
  }
  if (/[\u0000-\u001f\u007f]/.test(trimmed) || trimmed.startsWith('//')) {
    return {
      valid: false,
      normalizedUrl: null,
      provider: null,
      error: 'Enter a valid https:// Zoom, Google Meet, WhatsApp, or voice/video conference URL.',
    };
  }

  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  if (hasExplicitScheme && !/^https:\/\//i.test(trimmed)) {
    return {
      valid: false,
      normalizedUrl: null,
      provider: null,
      error: 'Only encrypted https:// conference URLs are permitted (Zoom, Google Meet, WhatsApp, etc.).',
    };
  }

  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  try {
    const parsed = new URL(candidate);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol !== 'https:' ||
      !host.includes('.') ||
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0'
    ) {
      return {
        valid: false,
        normalizedUrl: null,
        provider: null,
        error: 'Enter a valid public https:// conference URL (e.g. https://meet.google.com/..., https://zoom.us/j/..., or https://call.whatsapp.com/...).',
      };
    }
    const normalizedUrl = parsed.toString();
    return {
      valid: true,
      normalizedUrl,
      provider: inferConferenceProviderFromUrl(normalizedUrl),
    };
  } catch {
    return {
      valid: false,
      normalizedUrl: null,
      provider: null,
      error: 'Enter a valid https:// conference URL (e.g. https://meet.google.com/... or https://zoom.us/j/...).',
    };
  }
}

export interface LiveClassSession {
  id: string;
  schoolId: string;
  classId: string;
  className?: string;
  subject: string;
  title: string;
  topic: string;
  mode: LiveClassMode;
  meetingLink: string;
  externalProvider?: ExternalConferenceProvider;
  externalUrl?: string | null;
  joinCode: string;
  scheduledStart: string;
  status: LiveClassStatus;
  hostUserId: string;
  hostName: string;
  attendeeCount: number;
  notes: string;
  startedAt: string | null;
  endedAt: string | null;
  minLearnerAge?: number;
  allowParentGuardian?: boolean;
  avEnabled?: boolean;
}

export type ConferenceParticipantRole =
  | 'teacher_host'
  | 'staff_observer'
  | 'learner_12_plus'
  | 'parent_guardian';

export type ConferenceAccessStatus =
  | 'allowed_host'
  | 'allowed_learner_12_plus'
  | 'allowed_parent_guardian'
  | 'blocked_under_12_requires_guardian'
  | 'blocked_portal_hold'
  | 'blocked_not_enrolled';

export interface ConferenceParticipant {
  id: string;
  sessionId: string;
  schoolId: string;
  userId: string;
  displayName: string;
  role: ConferenceParticipantRole;
  representingStudentId?: string;
  representingStudentName?: string;
  representingStudentAge?: number | null;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  handRaised: boolean;
  joinedAt: string;
}

export interface ConferenceChatMessage {
  id: string;
  sessionId: string;
  senderParticipantId: string;
  senderName: string;
  senderRole: ConferenceParticipantRole;
  message: string;
  sentAt: string;
}

export interface ConferenceEligibleStudent {
  id: string;
  fullName: string;
  ageYears: number | null;
  classId: string;
  className: string;
  meetsLearnerAge12: boolean;
  requiresGuardianProxy: boolean;
}

export interface ConferenceRoomSummary extends LiveClassSession {
  activeParticipants: number;
  accessStatus: ConferenceAccessStatus;
  canJoin: boolean;
  accessNotice: string;
  eligibleStudents: ConferenceEligibleStudent[];
}

export interface TeacherDepartmentProfile {
  userId: string;
  schoolId: string;
  fullName: string;
  email: string;
  phone: string;
  staffCode: string;
  department: string;
  specialization: string;
  qualification: string;
  officeRoom: string;
  homeroomClassId: string | null;
  homeroomClassName?: string | null;
  bio: string;
  updatedAt: string;
}

export type TeacherCpdStatus = 'pending_approval' | 'approved' | 'revision_requested';
export type TeacherCpdCategory =
  | 'Pedagogy'
  | 'Curriculum & NaCCA'
  | 'Digital & ICT Literacy'
  | 'STEM / TVET Practical'
  | 'Assessment & Inclusion';

export interface TeacherCpdRecord {
  id: string;
  schoolId: string;
  teacherUserId: string;
  teacherName?: string;
  title: string;
  provider: string;
  category: TeacherCpdCategory;
  creditHours: number;
  completedDate: string;
  certificateRef: string;
  evidenceNotes: string;
  status: TeacherCpdStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  createdAt: string;
}

export type TeacherLeaveType =
  | 'Annual Leave'
  | 'Sick / Medical'
  | 'Maternity / Paternity'
  | 'Study / Exam Leave'
  | 'Compassionate'
  | 'Official Duty';

export type TeacherLeaveStatus = 'pending_principal' | 'approved' | 'rejected' | 'cancelled';

export interface TeacherLeaveRequest {
  id: string;
  schoolId: string;
  teacherUserId: string;
  teacherName?: string;
  department?: string;
  leaveType: TeacherLeaveType;
  startDate: string;
  endDate: string;
  daysCount: number;
  reason: string;
  coverTeacherName: string;
  handoverNotes: string;
  status: TeacherLeaveStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeacherPayslipHistoryItem {
  runId: string;
  payPeriod: string;
  monthLabel: string;
  runStatus: PayrollRunStatus;
  paidAt: string | null;
  processedAt: string;
  item: PayrollRunItem;
}

export interface TeacherPayslipSummary {
  profile: StaffPayrollProfile | null;
  history: TeacherPayslipHistoryItem[];
}

export interface TeacherActivityRosterItem {
  signupId: string;
  activityId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  className: string;
  status: 'enrolled' | 'waitlisted' | 'withdrawn';
  projectRole: string;
  guardianNote: string;
  teacherMilestoneNote: string;
  updatedAt: string;
}

// ============================================================================
// ACCOUNTS / BURSARY HUB TYPES
// ============================================================================

export type FeePaymentChannel =
  | 'Cash'
  | 'Bank Transfer'
  | 'MTN MoMo'
  | 'Telecel Cash'
  | 'AT Money'
  | 'Card / POS';

export interface FeePaymentRecord {
  id: string;
  schoolId: string;
  invoiceId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  momoRef?: string;
  channel: FeePaymentChannel;
  referenceCode: string;
  receiptNumber: string;
  amountGhs: number;
  entryType: 'payment' | 'refund';
  reason: string;
  payerName: string;
  payerPhone: string;
  bankReconciled: boolean;
  recordedBy: string;
  paidAt: string;
}

export interface FeeInstallmentItem {
  installmentNo: number;
  dueDate: string;
  amountGhs: number;
  status: 'pending' | 'paid' | 'overdue';
  paidAt: string | null;
}

export interface FeePaymentPlan {
  id: string;
  schoolId: string;
  invoiceId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  planName: string;
  totalAmountGhs: number;
  installmentCount: number;
  installments: FeeInstallmentItem[];
  status: 'active' | 'completed' | 'defaulted';
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export type FeeWaiverType =
  | 'Scholarship'
  | 'Staff Child Bursary'
  | 'Sibling Discount'
  | 'Hardship Waiver'
  | 'Merit Award';

export interface FeeWaiverRecord {
  id: string;
  schoolId: string;
  invoiceId: string;
  studentId: string;
  studentName?: string;
  className?: string;
  waiverType: FeeWaiverType;
  amountGhs: number;
  percentageOff: number;
  reason: string;
  approvedBy: string;
  status: 'active' | 'revoked';
  createdAt: string;
}

export interface FeeAgingRow {
  invoiceId: string;
  studentId: string;
  studentName: string;
  studentCode: string;
  className: string;
  guardianName: string;
  guardianPhone: string;
  momoRef: string;
  term: string;
  dueDate: string;
  daysOverdue: number;
  bucket: 'Current' | '1-30 Days' | '31-60 Days' | '61-90 Days' | '90+ Days';
  amountDueGhs: number;
  amountPaidGhs: number;
  balanceGhs: number;
  status: FeeInvoice['status'];
}

export interface BankStatementLine {
  id: string;
  schoolId: string;
  statementDate: string;
  channel:
    | 'GCB Bank'
    | 'Ecobank Ghana'
    | 'Stanbic Bank Ghana'
    | 'Fidelity Bank Ghana'
    | 'Consolidated Bank Ghana'
    | 'School Bank Account'
    | 'MTN MoMo'
    | 'Telecel Cash'
    | 'AT Money';
  externalRef: string;
  description: string;
  creditGhs: number;
  debitGhs: number;
  matchStatus: 'matched' | 'unmatched' | 'flagged';
  matchedPaymentId: string | null;
  matchedExpenseId: string | null;
  importedBy: string;
  createdAt: string;
}

export interface RecurringExpenseItem {
  id: string;
  schoolId: string;
  title: string;
  category: ExpenseCategory;
  vendor: string;
  amountGhs: number;
  frequency: 'Monthly' | 'Termly' | 'Quarterly' | 'Annual';
  paymentMethod: SchoolExpense['paymentMethod'];
  nextDueDate: string;
  lastPostedDate: string | null;
  isActive: boolean;
  createdBy: string;
  createdAt: string;
}

export interface PettyCashEntry {
  id: string;
  schoolId: string;
  entryDate: string;
  entryType: 'top_up' | 'disbursement';
  voucherNo: string;
  custodian: string;
  payee: string;
  category: string;
  description: string;
  amountGhs: number;
  balanceAfterGhs: number;
  receiptRef: string;
  recordedBy: string;
  createdAt: string;
}

export type RequisitionStatus =
  | 'pending_bursar'
  | 'pending_proprietor'
  | 'approved'
  | 'disbursed'
  | 'rejected';

export interface ExpenseRequisition {
  id: string;
  schoolId: string;
  requesterId: string;
  requesterName: string;
  department: string;
  category: ExpenseCategory;
  vendor: string;
  description: string;
  amountGhs: number;
  urgency: 'normal' | 'urgent';
  status: RequisitionStatus;
  requiresProprietor: boolean;
  bursarReviewedBy: string | null;
  bursarReviewedAt: string | null;
  proprietorApprovedBy: string | null;
  proprietorApprovedAt: string | null;
  disbursedBy: string | null;
  disbursedAt: string | null;
  disbursementMethod: string;
  voucherRef: string;
  rejectionReason: string;
  createdAt: string;
}

export interface BursaryBudgetItem {
  id: string;
  schoolId: string;
  fiscalYear: string;
  term: string;
  department: string;
  category: string;
  allocatedGhs: number;
  requestedGhs: number;
  actualSpentGhs: number;
  varianceGhs: number;
  utilizationPct: number;
  requestStatus: 'allocated' | 'requested' | 'revision_needed';
  notes: string;
  updatedBy: string;
  updatedAt: string;
}

export interface ProcurementVendor {
  id: string;
  schoolId: string;
  vendorName: string;
  category: string;
  contactPerson: string;
  phone: string;
  email: string;
  tinNumber: string;
  bankAccount: string;
  paymentTerms: string;
  contractRef: string;
  contractExpiry: string;
  rating: number;
  isActive: boolean;
  totalPaidGhs?: number;
  createdAt: string;
}

export interface ProcurementQuote {
  vendorId: string;
  vendorName: string;
  unitPriceGhs: number;
  totalPriceGhs: number;
  leadDays: number;
  notes: string;
  selected?: boolean;
}

export interface ProcurementRequisition {
  id: string;
  schoolId: string;
  prNumber: string;
  department: string;
  itemName: string;
  category: string;
  quantity: number;
  unit: string;
  estimatedUnitGhs: number;
  estimatedTotalGhs: number;
  linkedInventoryId: string | null;
  status: 'pending_approval' | 'approved' | 'po_issued' | 'delivered' | 'invoiced' | 'paid' | 'rejected';
  quotes: ProcurementQuote[];
  selectedVendorId: string | null;
  selectedVendorName: string | null;
  poNumber: string | null;
  poIssuedAt: string | null;
  grnNumber: string | null;
  receivedBy: string | null;
  receivedAt: string | null;
  deliveryNotes: string;
  vendorInvoiceNo: string | null;
  vendorInvoiceAmountGhs: number | null;
  invoicePaid: boolean;
  requestedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface InventoryStockItem {
  id: string;
  schoolId: string;
  sku: string;
  itemName: string;
  category: string;
  quantityOnHand: number;
  reorderLevel: number;
  unit: string;
  unitCostGhs: number;
  preferredVendorId: string | null;
  preferredVendorName?: string | null;
  lowStockTriggered: boolean;
  lastRestockedAt: string;
  updatedAt: string;
}

export interface GraComplianceTask {
  id: string;
  schoolId: string;
  taskType: 'gra_reminder' | 'audit_checklist' | 'statutory_filing';
  title: string;
  authority: string;
  dueDate: string;
  periodLabel: string;
  referenceNo: string;
  amountGhs: number;
  status: 'pending' | 'in_progress' | 'filed' | 'verified';
  notes: string;
  completedBy: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface BursaryCommunication {
  id: string;
  schoolId: string;
  channelType: 'proprietor_escalation' | 'parent_fee_reminder' | 'vendor_log';
  targetId: string | null;
  targetName: string;
  subject: string;
  message: string;
  deliveryChannel: string;
  amountGhs: number | null;
  status: 'open' | 'acknowledged' | 'resolved' | 'sent';
  senderId: string;
  senderName: string;
  senderRole: UserRole;
  replyNote: string;
  repliedBy: string | null;
  repliedAt: string | null;
  createdAt: string;
}

export interface ExpenseAnomalyFlag {
  expenseId: string;
  expenseDate: string;
  vendor: string;
  category: string;
  amountGhs: number;
  severity: 'warning' | 'critical';
  reason: string;
}

export interface CashFlowForecastPoint {
  monthLabel: string;
  projectedInflowGhs: number;
  projectedOutflowGhs: number;
  projectedNetGhs: number;
  projectedEndingCashGhs: number;
  confidenceNote: string;
}

export interface BursaryApprovalNotification {
  id: string;
  priority: 'critical' | 'warning' | 'info';
  category: 'requisition' | 'reconciliation' | 'inventory' | 'compliance' | 'payroll' | 'escalation';
  title: string;
  detail: string;
  targetTab: string;
  createdAt: string;
}

export interface BursaryFinancialStatements {
  incomeStatement: {
    tuitionRevenueGhs: number;
    waiversGrantedGhs: number;
    netTuitionRevenueGhs: number;
    payrollExpenseGhs: number;
    operatingExpenseGhs: number;
    pettyCashDisbursedGhs: number;
    procurementPaidGhs: number;
    netSurplusGhs: number;
    operatingMarginPct: number;
    expenseBreakdown: Array<{category: string; amountGhs: number}>;
  };
  cashFlowStatement: {
    openingCashGhs: number;
    operatingInflowsGhs: number;
    refundsOutflowGhs: number;
    payrollOutflowGhs: number;
    vendorAndOpExOutflowGhs: number;
    netOperatingCashFlowGhs: number;
    closingCashBalanceGhs: number;
  };
  balanceSheet: {
    assets: {
      cashAndMomoGhs: number;
      tuitionReceivablesGhs: number;
      pettyCashFloatGhs: number;
      inventoryStockValueGhs: number;
      totalAssetsGhs: number;
    };
    liabilities: {
      statutoryPayeSsnitDueGhs: number;
      unpaidVendorInvoicesGhs: number;
      studentOverpaymentCreditsGhs: number;
      totalLiabilitiesGhs: number;
    };
    accumulatedSurplusGhs: number;
  };
  periodComparisons: Array<{
    periodLabel: string;
    collectedGhs: number;
    expensesGhs: number;
    payrollGhs: number;
    netSurplusGhs: number;
    yoyDeltaPct: number;
  }>;
}

export interface BursaryOverviewPayload {
  generatedAt: string;
  school: School;
  revenue: {
    totalBilledGhs: number;
    totalCollectedGhs: number;
    totalOutstandingGhs: number;
    totalWaiversGhs: number;
    totalRefundsGhs: number;
    collectionRatePct: number;
    byChannel: Array<{channel: string; count: number; totalGhs: number}>;
    agingSummary: {
      currentGhs: number;
      days1to30Ghs: number;
      days31to60Ghs: number;
      days61to90Ghs: number;
      days90PlusGhs: number;
    };
    agingRows: FeeAgingRow[];
    unmatchedMomoCount: number;
    unmatchedBankCount: number;
  };
  expenditure: {
    totalExpensesGhs: number;
    totalPayrollPaidGhs: number;
    pendingRequisitionsCount: number;
    pendingProprietorSignoffCount: number;
    pettyCashBalanceGhs: number;
    recurringMonthlyCommitmentGhs: number;
    lowStockCount: number;
  };
  budgets: BursaryBudgetItem[];
  anomalies: ExpenseAnomalyFlag[];
  cashFlowForecast: CashFlowForecastPoint[];
  healthSummary: {
    headline: string;
    status: 'healthy' | 'watch' | 'critical';
    paragraphs: string[];
    recommendations: string[];
  };
  notifications: BursaryApprovalNotification[];
  statements: BursaryFinancialStatements;
}

export interface ReceiptOcrResult {
  vendor: string;
  expenseDate: string;
  amountGhs: number;
  category: ExpenseCategory;
  paymentMethod: SchoolExpense['paymentMethod'];
  referenceCode: string;
  description: string;
  confidenceNote: string;
}

// ============================================================
// Administration Hub, Hierarchy, Branches & Cross-Cutting Types
// ============================================================

export type StaffDesignation =
  | 'Proprietor'
  | 'Head / Principal / Director'
  | 'Administrator / IT Office'
  | 'Teacher / Lecturer'
  | 'Class / Form Teacher'
  | 'Head of Department'
  | 'Exams Officer'
  | 'Curriculum Coordinator'
  | 'Registrar / Admissions Officer'
  | 'Secretary / Front Office'
  | 'IT Officer / System Administrator'
  | 'Accountant / Bursar'
  | 'Librarian'
  | 'Guidance Counsellor / Welfare Officer'
  | 'School Nurse / Health Officer'
  | 'Procurement / Store Keeper'
  | 'Transport / Security / Maintenance Staff';

export const STAFF_DESIGNATION_CATALOG: Array<{
  designation: StaffDesignation;
  wing: 'Executive' | 'Teaching Staff' | 'Non-Teaching Staff';
  defaultRole: Exclude<UserRole, 'parent' | 'student' | 'school_owner'>;
  summary: string;
}> = [
  {
    designation: 'Proprietor',
    wing: 'Executive',
    defaultRole: 'proprietor',
    summary: 'School governance, board oversight, capital & payroll release.',
  },
  {
    designation: 'Head / Principal / Director',
    wing: 'Non-Teaching Staff',
    defaultRole: 'head_principal',
    summary: 'Executive dashboard, academic approvals, KPIs & board reporting.',
  },
  {
    designation: 'Teacher / Lecturer',
    wing: 'Teaching Staff',
    defaultRole: 'teacher',
    summary: 'Class registers, lesson planning, gradebook, assignments, parent messaging & timetable.',
  },
  {
    designation: 'Class / Form Teacher',
    wing: 'Teaching Staff',
    defaultRole: 'teacher',
    summary: 'Learner welfare overview, report card comments, parent meetings & attendance summaries.',
  },
  {
    designation: 'Head of Department',
    wing: 'Teaching Staff',
    defaultRole: 'teacher',
    summary: 'Scheme-of-work approval, mark moderation, departmental analytics & workload allocation.',
  },
  {
    designation: 'Exams Officer',
    wing: 'Teaching Staff',
    defaultRole: 'proctor',
    summary: 'Exam timetabling, invigilation rosters, mark entry windows, result processing & transcripts.',
  },
  {
    designation: 'Curriculum Coordinator',
    wing: 'Teaching Staff',
    defaultRole: 'teacher',
    summary: 'Curriculum mapping, standards alignment & learning content library oversight.',
  },
  {
    designation: 'Registrar / Admissions Officer',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Applications, enrolment records, transfers, withdrawals, transcripts & certificates.',
  },
  {
    designation: 'Secretary / Front Office',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Visitor logs, appointments, call/enquiry log, correspondence, minutes & letter templates.',
  },
  {
    designation: 'IT Officer / System Administrator',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'User/RBAC, password resets, SSO/2FA, device inventory, helpdesk, backups & LMS integrations.',
  },
  {
    designation: 'Accountant / Bursar',
    wing: 'Non-Teaching Staff',
    defaultRole: 'bursar',
    summary: 'Fee structures, invoicing, bank/MoMo reconciliation, waivers, budgeting & financial reports.',
  },
  {
    designation: 'Librarian',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Cataloguing, borrowing/returns, digital resources & overdue alerts.',
  },
  {
    designation: 'Guidance Counsellor / Welfare Officer',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Confidential case notes, referrals, wellbeing check-ins & at-risk learner flags.',
  },
  {
    designation: 'School Nurse / Health Officer',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Learner health records, clinic visit log, allergy alerts & vaccination tracking.',
  },
  {
    designation: 'Procurement / Store Keeper',
    wing: 'Non-Teaching Staff',
    defaultRole: 'bursar',
    summary: 'Stock levels, purchase orders, supplier records & low-stock reorder alerts.',
  },
  {
    designation: 'Transport / Security / Maintenance Staff',
    wing: 'Non-Teaching Staff',
    defaultRole: 'school_admin',
    summary: 'Bus routes & pickup tracking, gate security logs, work orders & facility checklists.',
  },
];

export const ADMIN_PERMISSION_KEYS = [
  'manage_admissions',
  'manage_staff_hr',
  'approve_workflows',
  'manage_facilities',
  'manage_discipline',
  'manage_it_security',
  'view_counsellor_notes',
  'view_clinic_records',
  'manage_exams',
  'manage_curriculum',
  'manage_transport_gate',
  'manage_automations',
] as const;

export type AdminPermissionKey = (typeof ADMIN_PERMISSION_KEYS)[number];

export interface SchoolBranch {
  id: string;
  schoolId: string;
  code: string;
  name: string;
  campusType: 'Main Campus' | 'Annex Campus' | 'TVET Wing' | 'Boarding Campus';
  address: string;
  phone: string;
  headUserId: string | null;
  headName: string;
  capacity: number;
  studentCount: number;
  staffCount: number;
  isPrimary: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface OrgHierarchyNode {
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  designation: string;
  department: string;
  branchId: string | null;
  branchName: string;
  reportsToUserId: string | null;
  reportsToName: string | null;
  permissions: string[];
  status: 'active' | 'suspended';
  directReportsCount: number;
}

export interface AdminCommandOverview {
  generatedAt: string;
  branchFilterId: string | null;
  attendanceTodayPct: number;
  presentTodayCount: number;
  markedTodayCount: number;
  totalEnrolledStudents: number;
  pendingApplicationsCount: number;
  waitlistCount: number;
  feesCollectedGhs: number;
  feesOutstandingGhs: number;
  collectionRatePct: number;
  openTicketsCount: number;
  pendingApprovalsCount: number;
  staffOnDutyCount: number;
  totalStaffCount: number;
  activeBranchesCount: number;
  openIncidentsCount: number;
  timetableClashCount: number;
  expiringCertificationsCount: number;
  activeAutomationsCount: number;
}

export interface TimetableClash {
  id: string;
  clashType: 'room' | 'teacher' | 'class';
  dayOfWeek: string;
  timeWindow: string;
  resourceName: string;
  slotIds: string[];
  slotDescriptions: string[];
  severity: 'high' | 'medium';
}

export interface ApprovalWorkflowItem {
  id: string;
  schoolId: string;
  branchId: string | null;
  requestType: 'leave' | 'purchase' | 'certificate' | 'transfer';
  title: string;
  requesterId: string;
  requesterName: string;
  requesterRole: string;
  department: string;
  summary: string;
  amountGhs: number;
  routeChain: string[];
  currentStep: string;
  status: 'pending' | 'in_review' | 'approved' | 'rejected';
  eSignatureName: string;
  eSignedAt: string | null;
  decisionNote: string;
  decidedBy: string | null;
  createdAt: string;
}

export interface UnifiedMessageRecord {
  id: string;
  schoolId: string;
  branchId: string | null;
  channel: 'Email' | 'SMS' | 'WhatsApp' | 'In-App';
  recipientGroup: string;
  recipientName: string;
  recipientContact: string;
  templateName: string;
  subject: string;
  body: string;
  status: 'sent' | 'delivered' | 'queued' | 'replied';
  senderName: string;
  createdAt: string;
}

export interface FacilityAsset {
  id: string;
  schoolId: string;
  branchId: string | null;
  branchName: string;
  assetCode: string;
  name: string;
  assetType: 'Room' | 'Lab' | 'Device' | 'Vehicle' | 'Equipment';
  location: string;
  capacity: number;
  conditionStatus: 'operational' | 'maintenance_due' | 'out_of_service';
  assignedTo: string;
  serialOrTag: string;
  lastInspectionDate: string;
  updatedAt: string;
}

export interface MaintenanceWorkOrder {
  id: string;
  schoolId: string;
  branchId: string | null;
  assetId: string | null;
  assetName: string;
  title: string;
  priority: 'low' | 'medium' | 'high' | 'critical';
  reportedBy: string;
  assignedTechnician: string;
  status: 'open' | 'in_progress' | 'resolved';
  estimatedCostGhs: number;
  resolutionNote: string;
  createdAt: string;
  resolvedAt: string | null;
}

export interface DisciplineIncident {
  id: string;
  schoolId: string;
  branchId: string | null;
  studentId: string;
  studentName: string;
  className: string;
  category: 'Conduct' | 'Bullying' | 'Safety' | 'Attendance' | 'Academic Integrity';
  severity: 'minor' | 'moderate' | 'major' | 'critical';
  title: string;
  description: string;
  actionTaken: string;
  escalatedTo: string;
  parentNotified: boolean;
  parentNotifiedAt: string | null;
  status: 'open' | 'under_review' | 'resolved';
  recordedBy: string;
  incidentDate: string;
  createdAt: string;
}

export interface AdmissionApplication {
  id: string;
  schoolId: string;
  branchId: string | null;
  branchName: string;
  applicationNo: string;
  stepCompleted: number;
  status:
    | 'draft'
    | 'submitted'
    | 'under_review'
    | 'interview_scheduled'
    | 'offered'
    | 'accepted'
    | 'declined'
    | 'waitlisted'
    | 'enrolled';
  firstName: string;
  lastName: string;
  gender: 'M' | 'F';
  dob: string;
  previousSchool: string;
  targetLevel: SchoolLevel;
  targetClassId: string;
  targetClassName: string;
  curriculumPreference: ClassCurriculum;
  programme: string;
  guardianName: string;
  guardianPhone: string;
  guardianEmail: string;
  guardianRelationship: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  medicalConditions: string;
  specialNeeds: string;
  documents: {
    birthCert: string;
    idCard: string;
    previousResults: string;
    passportPhoto: string;
  };
  duplicateWarning: string;
  interviewDate: string;
  interviewTime: string;
  interviewVenue: string;
  assessmentScore: number | null;
  decisionNote: string;
  offerLetterIssuedAt: string | null;
  registrationFeeGhs: number;
  feePaymentStatus: 'unpaid' | 'paid';
  feePaymentChannel: string;
  feeReceiptNo: string;
  consentPhoto: boolean;
  consentData: boolean;
  consentTrips: boolean;
  consentSignature: string;
  enrolledStudentId: string | null;
  provisionedStudentEmail: string;
  provisionedParentEmail: string;
  linkedExistingParent: boolean;
  orientationChecklist: {
    uniformIssued: boolean;
    booksIssued: boolean;
    deviceIssued: boolean;
    idCardPrinted: boolean;
  };
  createdAt: string;
  updatedAt: string;
}

export interface StaffCertificationItem {
  name: string;
  issuer: string;
  expiryDate: string;
}

export interface StaffChecklistItem {
  label: string;
  completed: boolean;
}

export interface StaffHrProfile {
  id: string;
  schoolId: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  role: UserRole;
  designation: string;
  department: string;
  branchId: string | null;
  branchName: string;
  reportsToUserId: string | null;
  reportsToName: string | null;
  employeeCode: string;
  qualifications: string;
  contractType: 'Full-Time' | 'Part-Time' | 'Contract' | 'National Service';
  contractStartDate: string;
  contractEndDate: string;
  certifications: StaffCertificationItem[];
  onboardingChecklist: StaffChecklistItem[];
  offboardingChecklist: StaffChecklistItem[];
  annualLeaveBalance: number;
  lastCheckInAt: string | null;
  lastCheckInMethod: string;
  lastCheckInGeo: string;
  twoFactorEnabled: boolean;
  updatedAt: string;
}

export interface RecruitmentVacancy {
  id: string;
  schoolId: string;
  branchId: string | null;
  title: string;
  department: string;
  designation: string;
  employmentType: 'Full-Time' | 'Part-Time' | 'Contract';
  status: 'open' | 'interviewing' | 'closed';
  applicantsCount: number;
  closingDate: string;
  createdAt: string;
}

export interface RecruitmentCandidate {
  id: string;
  schoolId: string;
  vacancyId: string;
  vacancyTitle: string;
  candidateName: string;
  email: string;
  phone: string;
  qualificationSummary: string;
  interviewScore: number | null;
  stage: 'applied' | 'shortlisted' | 'interviewed' | 'offer_sent' | 'hired' | 'rejected';
  notes: string;
  createdAt: string;
}

export interface StaffPerformanceAppraisal {
  id: string;
  schoolId: string;
  staffUserId: string;
  staffName: string;
  designation: string;
  reviewPeriod: string;
  goalsSummary: string;
  observationNotes: string;
  feedback360Summary: string;
  overallScore: number;
  rating: 'Outstanding' | 'Exceeds Expectations' | 'Meets Expectations' | 'Needs Support';
  reviewerName: string;
  reviewedAt: string;
}

export interface ExamTimetableEntry {
  id: string;
  schoolId: string;
  branchId: string | null;
  classId: string;
  className: string;
  subject: string;
  examDate: string;
  startTime: string;
  endTime: string;
  hallName: string;
  invigilatorName: string;
  markEntryStatus: 'locked' | 'open' | 'moderated' | 'published';
  createdAt: string;
}

export interface CurriculumMapEntry {
  id: string;
  schoolId: string;
  level: SchoolLevel;
  curriculum: ClassCurriculum;
  subject: string;
  standardCode: string;
  strandTitle: string;
  termLabel: string;
  pacingWeeks: string;
  coverageStatus: 'planned' | 'in_progress' | 'completed';
  coordinatorNote: string;
}

export interface FrontOfficeVisitor {
  id: string;
  schoolId: string;
  branchId: string | null;
  visitorName: string;
  phone: string;
  organization: string;
  purpose: string;
  hostStaffName: string;
  badgeNumber: string;
  checkInAt: string;
  checkOutAt: string | null;
  status: 'on_site' | 'checked_out';
}

export interface FrontOfficeEnquiry {
  id: string;
  schoolId: string;
  branchId: string | null;
  entryType: 'enquiry' | 'correspondence' | 'minutes';
  contactName: string;
  contactChannel: string;
  subject: string;
  summary: string;
  status: 'open' | 'resolved' | 'archived';
  recordedBy: string;
  createdAt: string;
}

export interface ItHelpdeskTicket {
  id: string;
  schoolId: string;
  branchId: string | null;
  ticketNo: string;
  category: 'Hardware' | 'Network' | 'Portal Access' | 'LMS Config' | 'Integration';
  priority: 'low' | 'medium' | 'high' | 'critical';
  subject: string;
  description: string;
  requesterName: string;
  assignedTo: string;
  status: 'open' | 'in_progress' | 'resolved';
  createdAt: string;
}

export interface CounsellorCaseNote {
  id: string;
  schoolId: string;
  studentId: string;
  studentName: string;
  className: string;
  caseCategory: 'Wellbeing' | 'Academic Stress' | 'Safeguarding' | 'Family Support' | 'Career Guidance';
  riskLevel: 'low' | 'moderate' | 'high';
  summary: string;
  referralTo: string;
  nextCheckInDate: string;
  counsellorName: string;
  createdAt: string;
}

export interface NurseClinicVisit {
  id: string;
  schoolId: string;
  branchId: string | null;
  studentId: string;
  studentName: string;
  className: string;
  visitDate: string;
  symptoms: string;
  allergyAlert: string;
  vaccinationNote: string;
  treatmentGiven: string;
  parentNotified: boolean;
  nurseName: string;
  createdAt: string;
}

export interface TransportGateLog {
  id: string;
  schoolId: string;
  branchId: string | null;
  logType: 'bus_route' | 'gate_security';
  routeOrGateName: string;
  vehicleOrBadge: string;
  driverOrOfficer: string;
  studentsCount: number;
  status: 'on_schedule' | 'completed' | 'alert';
  notes: string;
  loggedAt: string;
}

export interface AutomationRule {
  id: string;
  schoolId: string;
  name: string;
  triggerEvent: 'fee_overdue' | 'attendance_low' | 'cert_expiring' | 'low_stock' | 'ticket_critical';
  conditionSummary: string;
  actionType: 'send_reminder' | 'flag_account' | 'create_task' | 'notify_role';
  targetChannelOrRole: string;
  isEnabled: boolean;
  triggerCount: number;
  lastTriggeredAt: string | null;
  lastResult: string;
}

export interface SecurityPrivacySettings {
  schoolId: string;
  require2faForStaff: boolean;
  ssoProvider: 'None' | 'Google Workspace' | 'Microsoft Entra ID';
  dataRetentionMonths: number;
  act843DpoName: string;
  lmsPluginsEnabled: string[];
  preferredLanguage: 'English' | 'Twi (Akan)' | 'Ga' | 'Ewe' | 'French';
  highContrastDefault: boolean;
  lastBackupAt: string | null;
  openApiWebhooksCount: number;
}





