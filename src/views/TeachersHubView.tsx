import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Award,
  BellRing,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FileCheck2,
  GraduationCap,
  Megaphone,
  MessageSquare,
  Play,
  Plus,
  Radio,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  UserCheck,
  Users,
  Video,
  Wallet,
} from 'lucide-react';
import {
  formatConferenceProviderLabel,
  formatRoleLabel,
  formatSchoolLevel,
  isProprietorRole,
  sanitizeSafeExternalConferenceUrl,
  type AttendanceStatus,
  type AuthUser,
  type ClassCurriculum,
  type ExtracurricularActivity,
  type GradeRecord,
  type GradingConfig,
  type HomeworkAssignment,
  type LessonNote,
  type LiveClassMode,
  type LiveClassSession,
  type MissedLessonAlertLog,
  type ParentMessage,
  type PeriodAttendanceRecord,
  type School,
  type SchoolAnnouncement,
  type SchoolCalendarEvent,
  type SchoolClass,
  type Student,
  type StudentRestriction,
  type TeacherActivityRosterItem,
  type TeacherAssessment,
  type TeacherAssessmentScore,
  type TeacherAssessmentType,
  type TeacherClassSubjectOption,
  type TeacherCpdCategory,
  type TeacherCpdRecord,
  type TeacherDepartmentProfile,
  type TeacherLeaveRequest,
  type TeacherLeaveType,
  type TeacherPayslipSummary,
  type TeacherSubmissionDetail,
} from '../../shared/types';
import {
  CURRICULUM_FRAMEWORKS,
  CURRICULUM_FRAMEWORK_MAP,
  compileLessonSectionsToContent,
  getCurriculumClassLevels,
  getProgrammeSubjectBreakdown,
  getProgrammesForClassLevel,
  resolveBucketForAssessment,
  resolveCurriculumFramework,
  resolveProgrammeForClass,
  type CurriculumFrameworkId,
} from '../../shared/curriculumTemplates';
import {apiJson} from '../lib/api';
import {
  downloadStudentProgressReportPdf,
  downloadTeacherPayslipPdf,
  type StudentProgressDossierPayload,
} from '../lib/pdfReportCard';
import {CurriculumBadge} from '../components/CurriculumBadge';
import {LiveConferenceRoom} from '../components/LiveConferenceRoom';

type TeacherSubTab =
  | 'classroom'
  | 'grades'
  | 'plans_homework'
  | 'parents_clubs'
  | 'dept_cpd_leave'
  | 'payslips';

const SUB_TABS: Array<{
  id: TeacherSubTab;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'classroom', label: 'Class, Attendance & Live', icon: ClipboardCheck},
  {id: 'grades', label: 'Grades & Progress', icon: GraduationCap},
  {id: 'plans_homework', label: 'Lesson Plans & Homework', icon: BookOpen},
  {id: 'parents_clubs', label: 'Parents & Clubs', icon: MessageSquare},
  {id: 'dept_cpd_leave', label: 'Dept, CPD & Leave', icon: Award},
  {id: 'payslips', label: 'My Payslips', icon: Wallet},
];

const PERIOD_OPTIONS = [
  'Daily Roll Call',
  'Period 1 (08:00 - 09:00)',
  'Period 2 (09:00 - 10:00)',
  'Period 3 (10:30 - 11:30)',
  'Period 4 (11:30 - 12:30)',
  'Period 5 (13:30 - 14:30)',
  'Period 6 (14:30 - 15:30)',
];

function formatGhs(amount: number): string {
  return `GHS ${amount.toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2})}`;
}

export const TeachersHubView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  restrictions: StudentRestriction[];
  onNavigate?: (tab: string) => void;
}> = ({user, school, classes}) => {
  const [activeTab, setActiveTab] = useState<TeacherSubTab>('classroom');
  const [loading, setLoading] = useState(true);
  const [toastMsg, setToastMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Overview & Cascading Multi-Class Switcher (Curriculum -> Class Level Nursery..SHS 3 -> Subject)
  const [classSubjects, setClassSubjects] = useState<TeacherClassSubjectOption[]>([]);
  const [selectedKey, setSelectedKey] = useState<string>('');
  const [switcherFramework, setSwitcherFramework] = useState<CurriculumFrameworkId>(() =>
    resolveCurriculumFramework({
      schoolCurriculumTrack: school.curriculumTrack,
      schoolPreset: school.gradingConfig.preset,
    }),
  );
  const [switcherClassChoice, setSwitcherClassChoice] = useState<string>('');
  const [switcherProgrammeId, setSwitcherProgrammeId] = useState<string>('');
  const [switcherSubjectInput, setSwitcherSubjectInput] = useState<string>('Core Mathematics');
  const [subjectEntryTab, setSubjectEntryTab] = useState<'select' | 'custom'>('select');
  const [customSubjectName, setCustomSubjectName] = useState<string>('');
  const [customSubjectRoom, setCustomSubjectRoom] = useState<string>('');
  const [customSubjectPeriods, setCustomSubjectPeriods] = useState<number>(2);
  const [activatingContext, setActivatingContext] = useState(false);
  const [deptProfile, setDeptProfile] = useState<TeacherDepartmentProfile | null>(null);
  const [colleagues, setColleagues] = useState<TeacherDepartmentProfile[]>([]);
  const [overviewCounters, setOverviewCounters] = useState({
    unreadParentMessages: 0,
    pendingSubmissionsCount: 0,
    pendingCpdCount: 0,
    pendingLeaveCount: 0,
  });

  // Core Shared School Datasets
  const [students, setStudents] = useState<Student[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<SchoolCalendarEvent[]>([]);

  // Tab 1: Period Attendance + Missed Lesson Alerts + Live Classes + Class Announcements
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [attPeriod, setAttPeriod] = useState('Period 1 (08:00 - 09:00)');
  const [syncDailyRoll, setSyncDailyRoll] = useState(false);
  const [attDraft, setAttDraft] = useState<Record<string, {status: AttendanceStatus; note: string}>>({});
  const [periodRecords, setPeriodRecords] = useState<PeriodAttendanceRecord[]>([]);
  const [missedAlerts, setMissedAlerts] = useState<MissedLessonAlertLog[]>([]);
  const [alertCustomNote, setAlertCustomNote] = useState('');
  const [savingAtt, setSavingAtt] = useState(false);
  const [sendingAlertStudentId, setSendingAlertStudentId] = useState<string | null>(null);

  const [liveClasses, setLiveClasses] = useState<LiveClassSession[]>([]);
  const [liveTitle, setLiveTitle] = useState('');
  const [liveTopic, setLiveTopic] = useState('');
  const [liveMode, setLiveMode] = useState<LiveClassMode>('Custom A/V Conference');
  const [liveScheduledStart, setLiveScheduledStart] = useState(`${new Date().toISOString().slice(0, 10)} 10:00`);
  const [liveExternalUrl, setLiveExternalUrl] = useState('');
  const [liveStartNow, setLiveStartNow] = useState(true);
  const [editingLinkSessionId, setEditingLinkSessionId] = useState<string | null>(null);
  const [editingExternalUrl, setEditingExternalUrl] = useState('');
  const [savingExternalLink, setSavingExternalLink] = useState(false);
  const [activeConferenceSession, setActiveConferenceSession] = useState<LiveClassSession | null>(null);

  const [classAnnouncements, setClassAnnouncements] = useState<SchoolAnnouncement[]>([]);
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);

  // Tab 2: Assessments, Auto Report Card Sync & Individual Progress Dossier
  const [assessments, setAssessments] = useState<TeacherAssessment[]>([]);
  const [assessmentScores, setAssessmentScores] = useState<TeacherAssessmentScore[]>([]);
  const [syncedGrades, setSyncedGrades] = useState<Array<GradeRecord & {studentName?: string; studentCode?: string}>>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState<string>('');
  const [scoreDrafts, setScoreDrafts] = useState<Record<string, {score: string; remark: string}>>({});
  const [assessFramework, setAssessFramework] = useState<CurriculumFrameworkId>('ges_ccp_bece');
  const [effectiveServerConfig, setEffectiveServerConfig] = useState<GradingConfig | null>(null);
  const [newAssessType, setNewAssessType] = useState<TeacherAssessmentType>('quiz');
  const [newAssessSubtype, setNewAssessSubtype] = useState('CCP Topic Test / SBA Quiz');
  const [newAssessTitle, setNewAssessTitle] = useState('');
  const [newAssessMax, setNewAssessMax] = useState('20');
  const [newAssessWeight, setNewAssessWeight] = useState('40');
  const [newAssessDue, setNewAssessDue] = useState(new Date().toISOString().slice(0, 10));
  const [savingScores, setSavingScores] = useState(false);

  const [progressStudentId, setProgressStudentId] = useState<string>('');
  const [progressDossier, setProgressDossier] = useState<StudentProgressDossierPayload | null>(null);
  const [loadingDossier, setLoadingDossier] = useState(false);
  const [noteCategory, setNoteCategory] = useState<'commendation' | 'academic' | 'behavior' | 'pastoral'>('commendation');
  const [noteTitle, setNoteTitle] = useState('');
  const [noteBody, setNoteBody] = useState('');

  // Tab 3: Calendar-Linked Lesson Plans + Homework + Online Submissions
  const [lessonNotes, setLessonNotes] = useState<LessonNote[]>([]);
  const [lnWeek, setLnWeek] = useState('6');
  const [lnCalendarId, setLnCalendarId] = useState('');
  const [lnScheduledDate, setLnScheduledDate] = useState(new Date().toISOString().slice(0, 10));
  const [lnSyllabusCode, setLnSyllabusCode] = useState('');
  const [lnFramework, setLnFramework] = useState<CurriculumFrameworkId>('ges_ccp_bece');
  const [lnStrand, setLnStrand] = useState('');
  const [lnSubStrand, setLnSubStrand] = useState('');
  const [lnObjectives, setLnObjectives] = useState('');
  const [lnMaterials, setLnMaterials] = useState('');
  const [lnAssessmentPlan, setLnAssessmentPlan] = useState('');
  const [lnSections, setLnSections] = useState<Record<string, string>>({});
  const [lnStatus, setLnStatus] = useState<'submitted' | 'draft'>('submitted');

  const [homeworkList, setHomeworkList] = useState<HomeworkAssignment[]>([]);
  const [selectedHomeworkId, setSelectedHomeworkId] = useState<string>('');
  const [submissions, setSubmissions] = useState<TeacherSubmissionDetail[]>([]);
  const [subGradeDrafts, setSubGradeDrafts] = useState<Record<string, {score: string; feedback: string}>>({});
  const [hwTitle, setHwTitle] = useState('');
  const [hwDueDate, setHwDueDate] = useState(new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));
  const [hwMaxPoints, setHwMaxPoints] = useState('20');
  const [hwType, setHwType] = useState<'online' | 'in_class' | 'practical'>('online');
  const [hwInstructions, setHwInstructions] = useState('');

  // Tab 4: Parent Direct Messaging & Extracurricular Involvement
  const [msgStudentId, setMsgStudentId] = useState('');
  const [parentMessages, setParentMessages] = useState<ParentMessage[]>([]);
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');

  const [activities, setActivities] = useState<ExtracurricularActivity[]>([]);
  const [activityRoster, setActivityRoster] = useState<TeacherActivityRosterItem[]>([]);
  const [selectedActivityId, setSelectedActivityId] = useState('');
  const [rosterDrafts, setRosterDrafts] = useState<
    Record<string, {projectRole: string; status: TeacherActivityRosterItem['status']; milestone: string}>
  >({});
  const [actTitle, setActTitle] = useState('');
  const [actKind, setActKind] = useState<ExtracurricularActivity['kind']>('club');
  const [actCategory, setActCategory] = useState('STEM & Coding');
  const [actSchedule, setActSchedule] = useState('Wednesdays 3:00 PM - 4:30 PM');
  const [actLocation, setActLocation] = useState('ICT & Science Lab');
  const [actDesc, setActDesc] = useState('');

  // Tab 5: Department Affiliation, CPD Tracking & Leave Requests
  const [deptForm, setDeptForm] = useState({
    staffCode: '',
    department: '',
    specialization: '',
    qualification: '',
    officeRoom: '',
    homeroomClassId: '',
    bio: '',
  });
  const [cpdList, setCpdList] = useState<TeacherCpdRecord[]>([]);
  const [cpdTitle, setCpdTitle] = useState('');
  const [cpdProvider, setCpdProvider] = useState('');
  const [cpdCategory, setCpdCategory] = useState<TeacherCpdCategory>('Curriculum & NaCCA');
  const [cpdHours, setCpdHours] = useState('4');
  const [cpdDate, setCpdDate] = useState(new Date().toISOString().slice(0, 10));
  const [cpdCertRef, setCpdCertRef] = useState('');
  const [cpdNotes, setCpdNotes] = useState('');

  const [leaveList, setLeaveList] = useState<TeacherLeaveRequest[]>([]);
  const [leaveType, setLeaveType] = useState<TeacherLeaveType>('Annual Leave');
  const [leaveStart, setLeaveStart] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [leaveEnd, setLeaveEnd] = useState(new Date(Date.now() + 9 * 86400000).toISOString().slice(0, 10));
  const [leaveCover, setLeaveCover] = useState('');
  const [leaveReason, setLeaveReason] = useState('');
  const [leaveHandover, setLeaveHandover] = useState('');

  // Tab 6: Own Payslips
  const [payslipSummary, setPayslipSummary] = useState<TeacherPayslipSummary | null>(null);

  const canReviewGovernance = user.role === 'head_principal' || isProprietorRole(user.role);
  const canDecideLeave = canReviewGovernance || user.role === 'school_admin';

  const notifySuccess = (msg: string) => {
    setErrorMsg('');
    setToastMsg(msg);
  };

  const activeOption = useMemo(() => {
    if (classSubjects.length === 0) return null;
    return classSubjects.find((o) => o.key === selectedKey) ?? classSubjects[0];
  }, [classSubjects, selectedKey]);

  const activeClassId = activeOption?.classId ?? classes[0]?.id ?? '';
  const activeSubject = activeOption?.subject ?? 'Core Mathematics';
  const activeCurriculum = activeOption?.curriculum ?? 'GES';

  const activeLessonTemplate = CURRICULUM_FRAMEWORK_MAP[lnFramework];
  const activeAssessTemplate = CURRICULUM_FRAMEWORK_MAP[assessFramework];

  const mergedSchoolClasses = useMemo(() => {
    const map = new Map<string, SchoolClass>();
    for (const c of classes) {
      map.set(c.id, c);
    }
    for (const opt of classSubjects) {
      if (!map.has(opt.classId)) {
        map.set(opt.classId, {
          id: opt.classId,
          schoolId: school.id,
          name: opt.className,
          level: opt.level,
          curriculum: opt.curriculum,
          stream: 'A',
          teacherId: user.id,
          academicYear: school.academicYear,
          studentCount: opt.studentCount,
        });
      }
    }
    return Array.from(map.values());
  }, [classes, classSubjects, school.id, school.academicYear, user.id]);

  const switcherSchoolClasses = useMemo(
    () =>
      mergedSchoolClasses.filter(
        (c) =>
          resolveCurriculumFramework({
            classCurriculum: c.curriculum,
            classLevel: c.level,
            schoolCurriculumTrack: school.curriculumTrack,
            schoolPreset: school.gradingConfig.preset,
          }) === switcherFramework,
      ),
    [mergedSchoolClasses, switcherFramework, school.curriculumTrack, school.gradingConfig.preset],
  );

  const switcherCatalogLevels = useMemo(
    () => getCurriculumClassLevels(switcherFramework),
    [switcherFramework],
  );

  const switcherSelectedResolved = useMemo(() => {
    if (switcherClassChoice.startsWith('school:')) {
      const cid = switcherClassChoice.slice('school:'.length);
      const cls = mergedSchoolClasses.find((c) => c.id === cid);
      if (cls) {
        const matchedCatalog =
          switcherCatalogLevels.find(
            (lvl) =>
              lvl.schoolLevel === cls.level &&
              (cls.name.toLowerCase().includes(lvl.defaultClassName.toLowerCase()) ||
                lvl.defaultClassName.toLowerCase().includes(cls.name.toLowerCase())),
          ) ?? switcherCatalogLevels.find((lvl) => lvl.schoolLevel === cls.level) ?? switcherCatalogLevels[0];
        return {
          mode: 'school' as const,
          classId: cls.id,
          className: cls.name,
          level: cls.level,
          programme: cls.programme,
          catalogDef: matchedCatalog,
        };
      }
    }
    const catId = switcherClassChoice.startsWith('catalog:')
      ? switcherClassChoice.slice('catalog:'.length)
      : switcherClassChoice;
    const cat = switcherCatalogLevels.find((l) => l.id === catId) ?? switcherCatalogLevels[0];
    return {
      mode: 'catalog' as const,
      classId: undefined,
      className: cat?.defaultClassName ?? 'Class 1',
      level: cat?.schoolLevel ?? ('Primary' as const),
      programme: undefined,
      catalogDef: cat,
    };
  }, [switcherClassChoice, mergedSchoolClasses, switcherCatalogLevels]);

  const switcherAvailableProgrammes = useMemo(
    () => getProgrammesForClassLevel(switcherFramework, switcherSelectedResolved.catalogDef?.id),
    [switcherFramework, switcherSelectedResolved.catalogDef?.id],
  );

  const switcherActiveProgramme = useMemo(
    () =>
      resolveProgrammeForClass(
        switcherFramework,
        switcherSelectedResolved.catalogDef?.id,
        switcherProgrammeId || switcherSelectedResolved.programme,
      ),
    [switcherFramework, switcherSelectedResolved.catalogDef?.id, switcherSelectedResolved.programme, switcherProgrammeId],
  );

  const switcherBreakdown = useMemo(
    () =>
      getProgrammeSubjectBreakdown(
        switcherFramework,
        switcherSelectedResolved.catalogDef?.id,
        switcherActiveProgramme?.id,
      ),
    [switcherFramework, switcherSelectedResolved.catalogDef?.id, switcherActiveProgramme?.id],
  );

  const switcherCustomActiveSubjects = useMemo(() => {
    if (!switcherSelectedResolved.classId) return [];
    const known = new Set(switcherBreakdown.allSubjects.map((s) => s.toLowerCase()));
    const extras: string[] = [];
    const seen = new Set<string>();
    for (const opt of classSubjects) {
      if (opt.classId === switcherSelectedResolved.classId) {
        const clean = opt.subject.trim();
        if (clean && !known.has(clean.toLowerCase()) && !seen.has(clean.toLowerCase())) {
          seen.add(clean.toLowerCase());
          extras.push(clean);
        }
      }
    }
    return extras;
  }, [switcherSelectedResolved.classId, classSubjects, switcherBreakdown.allSubjects]);

  const switcherSuggestedSubjects = useMemo(() => {
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (subj: string) => {
      const clean = subj.trim();
      if (!clean || seen.has(clean.toLowerCase())) return;
      seen.add(clean.toLowerCase());
      out.push(clean);
    };
    for (const s of switcherCustomActiveSubjects) add(s);
    for (const s of switcherBreakdown.coreSubjects) add(s);
    for (const s of switcherBreakdown.electiveSubjects) add(s);
    return out;
  }, [switcherCustomActiveSubjects, switcherBreakdown]);

  const classStudents = useMemo(
    () => students.filter((s) => s.classId === activeClassId && s.status === 'active'),
    [students, activeClassId],
  );

  // Sync default curriculum framework & switcher cascade when switching activeOption
  useEffect(() => {
    if (activeOption) {
      const resolved =
        activeOption.curriculumFramework ??
        resolveCurriculumFramework({
          classCurriculum: activeOption.curriculum,
          classLevel: activeOption.level,
          schoolCurriculumTrack: school.curriculumTrack,
          schoolPreset: school.gradingConfig.preset,
        });
      setSwitcherFramework(resolved);
      setSwitcherClassChoice(`school:${activeOption.classId}`);
      if (activeOption.programme) {
        setSwitcherProgrammeId(activeOption.programme);
      }
      setSwitcherSubjectInput(activeOption.subject);
      setLnFramework(resolved);
      setLnSections({});
      setAssessFramework(resolved);
      const firstOpt = CURRICULUM_FRAMEWORK_MAP[resolved].assessmentRule.options[0];
      if (firstOpt) {
        setNewAssessType(firstOpt.value);
        setNewAssessSubtype(firstOpt.subtype);
        setNewAssessMax(String(firstOpt.defaultMaxScore));
        setNewAssessWeight(String(firstOpt.defaultWeightPct));
      }
    }
  }, [activeOption, school.curriculumTrack, school.gradingConfig.preset]);

  // Ensure a student is selected for progress dossier & messaging when class changes
  useEffect(() => {
    if (classStudents.length === 0) return;
    if (!classStudents.some((s) => s.id === progressStudentId)) {
      setProgressStudentId(classStudents[0].id);
    }
    if (!classStudents.some((s) => s.id === msgStudentId)) {
      setMsgStudentId(classStudents[0].id);
    }
  }, [classStudents, progressStudentId, msgStudentId]);

  const loadBaseData = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [ovRes, stuRes, calRes, deptRes, cpdRes, leaveRes, payRes, actRes] = await Promise.all([
        apiJson<{
          classSubjects: TeacherClassSubjectOption[];
          departmentProfile: TeacherDepartmentProfile;
          unreadParentMessages: number;
          pendingSubmissionsCount: number;
          pendingCpdCount: number;
          pendingLeaveCount: number;
        }>('/api/teacher/overview', {schoolId: school.id}),
        apiJson<Student[]>('/api/students', {schoolId: school.id}),
        apiJson<SchoolCalendarEvent[]>('/api/calendar', {schoolId: school.id}),
        apiJson<{profile: TeacherDepartmentProfile; colleagues: TeacherDepartmentProfile[]}>(
          '/api/teacher/department-profile',
          {schoolId: school.id},
        ),
        apiJson<TeacherCpdRecord[]>('/api/teacher/cpd', {schoolId: school.id}),
        apiJson<TeacherLeaveRequest[]>('/api/teacher/leave-requests', {schoolId: school.id}),
        apiJson<TeacherPayslipSummary>('/api/teacher/payslips', {schoolId: school.id}),
        apiJson<{activities: ExtracurricularActivity[]; roster: TeacherActivityRosterItem[]}>(
          '/api/teacher/activities-roster',
          {schoolId: school.id},
        ),
      ]);

      setClassSubjects(ovRes.data.classSubjects);
      if (ovRes.data.classSubjects.length > 0) {
        setSelectedKey((prev) => prev || ovRes.data.classSubjects[0].key);
      }
      setOverviewCounters({
        unreadParentMessages: ovRes.data.unreadParentMessages,
        pendingSubmissionsCount: ovRes.data.pendingSubmissionsCount,
        pendingCpdCount: ovRes.data.pendingCpdCount,
        pendingLeaveCount: ovRes.data.pendingLeaveCount,
      });

      setStudents(stuRes.data);
      setCalendarEvents(calRes.data);
      setDeptProfile(deptRes.data.profile);
      setColleagues(deptRes.data.colleagues);
      setDeptForm({
        staffCode: deptRes.data.profile.staffCode,
        department: deptRes.data.profile.department,
        specialization: deptRes.data.profile.specialization,
        qualification: deptRes.data.profile.qualification,
        officeRoom: deptRes.data.profile.officeRoom,
        homeroomClassId: deptRes.data.profile.homeroomClassId ?? '',
        bio: deptRes.data.profile.bio,
      });
      setCpdList(cpdRes.data);
      setLeaveList(leaveRes.data);
      setPayslipSummary(payRes.data);
      setActivities(actRes.data.activities);
      setActivityRoster(actRes.data.roster);
      if (actRes.data.activities.length > 0) {
        setSelectedActivityId((prev) => prev || actRes.data.activities[0].id);
      }
      const nextRosterDrafts: Record<
        string,
        {projectRole: string; status: TeacherActivityRosterItem['status']; milestone: string}
      > = {};
      for (const r of actRes.data.roster) {
        nextRosterDrafts[r.signupId] = {
          projectRole: r.projectRole,
          status: r.status,
          milestone: r.teacherMilestoneNote,
        };
      }
      setRosterDrafts(nextRosterDrafts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Teachers Hub workspace');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    loadBaseData().catch(() => {});
  }, [loadBaseData]);

  // Load Class + Subject Scoped Data
  const loadClassScopedData = useCallback(async () => {
    if (!activeClassId) return;
    try {
      const [pattRes, alertsRes, liveRes, annRes, assessRes, lnRes, hwRes] = await Promise.all([
        apiJson<PeriodAttendanceRecord[]>(
          `/api/teacher/period-attendance?classId=${encodeURIComponent(activeClassId)}&date=${encodeURIComponent(
            attDate,
          )}&periodLabel=${encodeURIComponent(attPeriod)}`,
          {schoolId: school.id},
        ),
        apiJson<MissedLessonAlertLog[]>(
          `/api/teacher/missed-lesson-alerts?classId=${encodeURIComponent(activeClassId)}`,
          {schoolId: school.id},
        ),
        apiJson<LiveClassSession[]>(
          `/api/teacher/live-classes?classId=${encodeURIComponent(activeClassId)}`,
          {schoolId: school.id},
        ),
        apiJson<SchoolAnnouncement[]>(
          `/api/announcements?scope=class&classId=${encodeURIComponent(activeClassId)}`,
          {schoolId: school.id},
        ),
        apiJson<{
          effectiveFramework?: CurriculumFrameworkId;
          effectiveConfig?: GradingConfig;
          assessments: TeacherAssessment[];
          scores: TeacherAssessmentScore[];
          grades: Array<GradeRecord & {studentName?: string; studentCode?: string}>;
        }>(
          `/api/teacher/assessments?classId=${encodeURIComponent(activeClassId)}&subject=${encodeURIComponent(
            activeSubject,
          )}&term=${encodeURIComponent(school.activeTerm)}`,
          {schoolId: school.id},
        ),
        apiJson<LessonNote[]>('/api/p2/lesson-notes', {schoolId: school.id}),
        apiJson<HomeworkAssignment[]>('/api/p2/homework', {schoolId: school.id}),
      ]);

      setPeriodRecords(pattRes.data);
      const recordMap = new Map(pattRes.data.map((r) => [r.studentId, r]));
      const nextAtt: Record<string, {status: AttendanceStatus; note: string}> = {};
      for (const stu of students.filter((s) => s.classId === activeClassId && s.status === 'active')) {
        const rec = recordMap.get(stu.id);
        nextAtt[stu.id] = {
          status: rec?.status ?? 'present',
          note: rec?.note ?? '',
        };
      }
      setAttDraft(nextAtt);
      setMissedAlerts(alertsRes.data);
      setLiveClasses(liveRes.data);
      setClassAnnouncements(annRes.data);
      setAssessments(assessRes.data.assessments);
      setAssessmentScores(assessRes.data.scores);
      setSyncedGrades(assessRes.data.grades);
      if (assessRes.data.effectiveFramework) {
        setAssessFramework(assessRes.data.effectiveFramework);
      }
      if (assessRes.data.effectiveConfig) {
        setEffectiveServerConfig(assessRes.data.effectiveConfig);
      }

      const nextAssessId =
        assessRes.data.assessments.find((a) => a.id === selectedAssessmentId)?.id ??
        assessRes.data.assessments[0]?.id ??
        '';
      setSelectedAssessmentId(nextAssessId);

      setLessonNotes(lnRes.data);
      const classHw = hwRes.data.filter((h) => h.classId === activeClassId);
      setHomeworkList(classHw);
      if (classHw.length > 0 && !classHw.some((h) => h.id === selectedHomeworkId)) {
        setSelectedHomeworkId(classHw[0].id);
      } else if (classHw.length === 0) {
        setSelectedHomeworkId('');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load class operations data');
    }
  }, [activeClassId, activeSubject, attDate, attPeriod, school.id, school.activeTerm, students, selectedAssessmentId, selectedHomeworkId]);

  useEffect(() => {
    loadClassScopedData().catch(() => {});
  }, [loadClassScopedData]);

  // Populate score drafts whenever selectedAssessmentId or assessmentScores changes
  useEffect(() => {
    if (!selectedAssessmentId) {
      setScoreDrafts({});
      return;
    }
    const next: Record<string, {score: string; remark: string}> = {};
    for (const stu of classStudents) {
      const found = assessmentScores.find(
        (s) => s.assessmentId === selectedAssessmentId && s.studentId === stu.id,
      );
      next[stu.id] = {
        score: found ? String(found.score) : '',
        remark: found?.remark ?? '',
      };
    }
    setScoreDrafts(next);
  }, [selectedAssessmentId, assessmentScores, classStudents]);

  // Load Online Submissions for selectedHomeworkId
  const loadSubmissions = useCallback(async () => {
    if (!selectedHomeworkId) {
      setSubmissions([]);
      return;
    }
    try {
      const {data} = await apiJson<TeacherSubmissionDetail[]>(
        `/api/teacher/homework-submissions?homeworkId=${encodeURIComponent(selectedHomeworkId)}`,
        {schoolId: school.id},
      );
      setSubmissions(data);
      const drafts: Record<string, {score: string; feedback: string}> = {};
      for (const s of data) {
        drafts[s.studentId] = {
          score: s.score !== null ? String(s.score) : '',
          feedback: s.teacherFeedback ?? '',
        };
      }
      setSubGradeDrafts(drafts);
    } catch {
      setSubmissions([]);
    }
  }, [selectedHomeworkId, school.id]);

  useEffect(() => {
    loadSubmissions().catch(() => {});
  }, [loadSubmissions]);

  // Load Student Progress Dossier
  const loadProgressDossier = useCallback(async () => {
    if (!progressStudentId) {
      setProgressDossier(null);
      return;
    }
    setLoadingDossier(true);
    try {
      const {data} = await apiJson<StudentProgressDossierPayload>(
        `/api/teacher/student-progress/${progressStudentId}`,
        {schoolId: school.id},
      );
      setProgressDossier(data);
    } catch {
      setProgressDossier(null);
    } finally {
      setLoadingDossier(false);
    }
  }, [progressStudentId, school.id]);

  useEffect(() => {
    loadProgressDossier().catch(() => {});
  }, [loadProgressDossier]);

  // Load Direct Parent Messages for msgStudentId
  const loadMessages = useCallback(async () => {
    if (!msgStudentId) {
      setParentMessages([]);
      return;
    }
    try {
      const {data} = await apiJson<ParentMessage[]>(
        `/api/parent/messages?studentId=${encodeURIComponent(msgStudentId)}`,
        {schoolId: school.id},
      );
      setParentMessages(data);
    } catch {
      setParentMessages([]);
    }
  }, [msgStudentId, school.id]);

  useEffect(() => {
    loadMessages().catch(() => {});
  }, [loadMessages]);

  // --- Handlers ---
  const handleSwitcherCurriculumChange = (nextFw: CurriculumFrameworkId) => {
    setSwitcherFramework(nextFw);
    const matchingSchool = mergedSchoolClasses.filter(
      (c) =>
        resolveCurriculumFramework({
          classCurriculum: c.curriculum,
          classLevel: c.level,
          schoolCurriculumTrack: school.curriculumTrack,
          schoolPreset: school.gradingConfig.preset,
        }) === nextFw,
    );
    const catalogList = getCurriculumClassLevels(nextFw);
    if (matchingSchool.length > 0) {
      const firstCls = matchingSchool[0];
      setSwitcherClassChoice(`school:${firstCls.id}`);
      const catMatch = catalogList.find((l) => l.schoolLevel === firstCls.level) ?? catalogList[0];
      const firstProg = resolveProgrammeForClass(nextFw, catMatch?.id, firstCls.programme);
      setSwitcherProgrammeId(firstProg?.id ?? '');
      const existingSubj = classSubjects.find((cs) => cs.classId === firstCls.id)?.subject;
      setSwitcherSubjectInput(
        existingSubj ?? firstProg?.electiveSubjects[0] ?? catMatch?.defaultSubjects[0] ?? 'Core Mathematics',
      );
    } else if (catalogList.length > 0) {
      const firstCat = catalogList[0];
      setSwitcherClassChoice(`catalog:${firstCat.id}`);
      const firstProg = firstCat.programmes?.[0];
      setSwitcherProgrammeId(firstProg?.id ?? '');
      setSwitcherSubjectInput(
        firstProg?.electiveSubjects[0] ?? firstCat.defaultSubjects[0] ?? 'Core Mathematics',
      );
    }
  };

  const handleSwitcherClassChoiceChange = (nextChoice: string) => {
    setSwitcherClassChoice(nextChoice);
    if (nextChoice.startsWith('school:')) {
      const cid = nextChoice.slice('school:'.length);
      const cls = mergedSchoolClasses.find((c) => c.id === cid);
      const cat = switcherCatalogLevels.find((l) => l.schoolLevel === cls?.level) ?? switcherCatalogLevels[0];
      const prog = resolveProgrammeForClass(switcherFramework, cat?.id, cls?.programme);
      setSwitcherProgrammeId(prog?.id ?? '');
      const existing = classSubjects.find((cs) => cs.classId === cid);
      if (existing) {
        setSwitcherSubjectInput(existing.subject);
        return;
      }
      setSwitcherSubjectInput(prog?.electiveSubjects[0] ?? cat?.defaultSubjects[0] ?? 'Core Mathematics');
    } else {
      const catId = nextChoice.startsWith('catalog:') ? nextChoice.slice('catalog:'.length) : nextChoice;
      const cat = switcherCatalogLevels.find((l) => l.id === catId);
      const prog = cat?.programmes?.[0];
      setSwitcherProgrammeId(prog?.id ?? '');
      setSwitcherSubjectInput(prog?.electiveSubjects[0] ?? cat?.defaultSubjects[0] ?? 'Core Mathematics');
    }
  };

  const handleSwitcherProgrammeChange = (nextProgId: string) => {
    setSwitcherProgrammeId(nextProgId);
    const prog = resolveProgrammeForClass(switcherFramework, switcherSelectedResolved.catalogDef?.id, nextProgId);
    if (prog) {
      const preferred = prog.electiveSubjects[0] ?? prog.coreSubjects[0];
      if (preferred) setSwitcherSubjectInput(preferred);
    }
  };

  const handleActivateClassSubject = async (override?: string | {subject?: string; room?: string; periodsPerWeek?: number}) => {
    const opts = typeof override === 'string' ? {subject: override} : (override ?? {});
    const cleanSubject = (opts.subject ?? switcherSubjectInput).trim();
    const cleanRoom = opts.room?.trim() || undefined;
    const desiredPeriods = opts.periodsPerWeek;
    if (cleanSubject.length < 2) {
      setErrorMsg('Enter or select a subject name (at least 2 characters).');
      return;
    }
    const existingMatch = classSubjects.find(
      (opt) =>
        (switcherSelectedResolved.classId
          ? opt.classId === switcherSelectedResolved.classId
          : opt.className.toLowerCase() === switcherSelectedResolved.className.toLowerCase()) &&
        opt.subject.toLowerCase() === cleanSubject.toLowerCase(),
    );
    const activeProgrammeLabel = switcherActiveProgramme?.label;
    if (
      existingMatch &&
      !cleanRoom &&
      (existingMatch.curriculumFramework ?? switcherFramework) === switcherFramework &&
      (!activeProgrammeLabel || existingMatch.programme === activeProgrammeLabel)
    ) {
      setSelectedKey(existingMatch.key);
      setSwitcherSubjectInput(existingMatch.subject);
      setSubjectEntryTab('select');
      notifySuccess(`Active class switched to ${existingMatch.className} · ${existingMatch.subject}.`);
      return;
    }

    setActivatingContext(true);
    setErrorMsg('');
    try {
      const {data} = await apiJson<{
        ok: boolean;
        key: string;
        classId: string;
        className: string;
        level: string;
        programme?: string;
        subject: string;
        room?: string;
        createdClass: boolean;
      }>('/api/teacher/activate-class-subject', {
        method: 'POST',
        body: {
          curriculumFramework: switcherFramework,
          classId: switcherSelectedResolved.classId,
          className: switcherSelectedResolved.className,
          level: switcherSelectedResolved.level,
          ...(activeProgrammeLabel ? {programme: activeProgrammeLabel} : {}),
          subject: cleanSubject,
          ...(cleanRoom ? {room: cleanRoom} : {}),
          ...(desiredPeriods ? {periodsPerWeek: desiredPeriods} : {}),
        },
      });
      await loadBaseData();
      setSelectedKey(data.key);
      setSwitcherSubjectInput(data.subject);
      setCustomSubjectName('');
      setCustomSubjectRoom('');
      setSubjectEntryTab('select');
      setLnFramework(switcherFramework);
      setAssessFramework(switcherFramework);
      notifySuccess(
        data.createdClass
          ? `Provisioned ${data.className}${data.programme ? ` (${data.programme})` : ''} · ${data.subject} under ${CURRICULUM_FRAMEWORK_MAP[switcherFramework].shortName}.`
          : `Activated ${data.className}${data.programme ? ` (${data.programme})` : ''} · ${data.subject} under ${CURRICULUM_FRAMEWORK_MAP[switcherFramework].shortName}.`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to switch active class and subject.');
    } finally {
      setActivatingContext(false);
    }
  };

  const handleSavePeriodAttendance = async () => {
    if (!activeClassId || classStudents.length === 0) return;
    setSavingAtt(true);
    setErrorMsg('');
    try {
      const records = classStudents.map((stu) => ({
        studentId: stu.id,
        status: attDraft[stu.id]?.status ?? 'present',
        note: attDraft[stu.id]?.note ?? '',
      }));
      const {data} = await apiJson<{ok: boolean; savedCount: number}>('/api/teacher/period-attendance', {
        method: 'POST',
        body: {
          classId: activeClassId,
          date: attDate,
          periodLabel: attPeriod,
          subject: activeSubject,
          syncDailyRollCall: syncDailyRoll,
          records,
        },
      });
      notifySuccess(`Saved ${attPeriod} attendance for ${data.savedCount} learner(s) in ${activeSubject}.`);
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save period attendance');
    } finally {
      setSavingAtt(false);
    }
  };

  const handleSendMissedLessonAlerts = async (targetIds: string[]) => {
    if (!activeClassId || targetIds.length === 0) return;
    setSendingAlertStudentId(targetIds.length === 1 ? targetIds[0] : 'batch');
    setErrorMsg('');
    try {
      const {data} = await apiJson<{ok: boolean; count: number; alerts: MissedLessonAlertLog[]}>(
        '/api/teacher/missed-lesson-alert',
        {
          method: 'POST',
          body: {
            studentIds: targetIds,
            classId: activeClassId,
            subject: activeSubject,
            periodLabel: attPeriod,
            date: attDate,
            customNote: alertCustomNote,
          },
        },
      );
      setAlertCustomNote('');
      notifySuccess(
        `Sent direct missed-lesson parent alert for ${data.count} learner(s) (Act 843 SMS consent checked).`,
      );
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to dispatch parent missed-lesson alert');
    } finally {
      setSendingAlertStudentId(null);
    }
  };

  const handleCreateLiveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    setErrorMsg('');
    const urlCheck = sanitizeSafeExternalConferenceUrl(liveExternalUrl);
    if (!urlCheck.valid) {
      setErrorMsg(urlCheck.error ?? 'Enter a valid HTTPS WhatsApp, Google Meet, Zoom, or conference URL.');
      return;
    }
    try {
      const {data} = await apiJson<LiveClassSession>('/api/teacher/live-classes', {
        method: 'POST',
        body: {
          classId: activeClassId,
          subject: activeSubject,
          title: liveTitle,
          topic: liveTopic,
          mode: liveMode,
          scheduledStart: liveScheduledStart,
          externalUrl: urlCheck.normalizedUrl ?? undefined,
          startImmediately: liveStartNow,
        },
      });
      setLiveTitle('');
      setLiveTopic('');
      setLiveExternalUrl('');
      notifySuccess(
        `${data.status === 'live' ? 'Live class started' : 'Live class scheduled'}: ${data.title} (Code ${data.joinCode}).`,
      );
      if (data.status === 'live' && (data.mode === 'Custom A/V Conference' || !data.externalUrl)) {
        setActiveConferenceSession(data);
      }
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create live class session');
    }
  };

  const handleUpdateSessionExternalUrl = async (session: LiveClassSession, nextRawUrl: string) => {
    setErrorMsg('');
    const urlCheck = sanitizeSafeExternalConferenceUrl(nextRawUrl);
    if (!urlCheck.valid) {
      setErrorMsg(urlCheck.error ?? 'Enter a valid HTTPS WhatsApp, Google Meet, Zoom, or conference URL.');
      return;
    }
    setSavingExternalLink(true);
    try {
      const {data} = await apiJson<LiveClassSession>(`/api/teacher/live-classes/${session.id}/external-link`, {
        method: 'PATCH',
        body: {
          externalUrl: urlCheck.normalizedUrl,
        },
      });
      setEditingLinkSessionId(null);
      setEditingExternalUrl('');
      if (activeConferenceSession?.id === session.id) {
        setActiveConferenceSession(data);
      }
      notifySuccess(
        data.externalUrl
          ? `Attached ${formatConferenceProviderLabel(data.externalProvider)} link to "${data.title}".`
          : `Removed external conference URL from "${data.title}".`,
      );
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update external conference URL');
    } finally {
      setSavingExternalLink(false);
    }
  };

  const handleToggleLiveStatus = async (session: LiveClassSession, nextStatus: 'live' | 'ended') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/live-classes/${session.id}/status`, {
        method: 'PATCH',
        body: {
          status: nextStatus,
          attendeeCount: nextStatus === 'live' ? Math.max(1, session.attendeeCount) : session.attendeeCount,
        },
      });
      notifySuccess(
        nextStatus === 'live'
          ? `Live Audio & Video Conference active for "${session.title}".`
          : `Ended live session "${session.title}".`,
      );
      if (nextStatus === 'live') {
        setActiveConferenceSession({...session, status: 'live'});
      } else if (activeConferenceSession?.id === session.id) {
        setActiveConferenceSession(null);
      }
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update live class status');
    }
  };

  const handlePostClassAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    setErrorMsg('');
    try {
      await apiJson('/api/announcements', {
        method: 'POST',
        body: {
          scope: 'class',
          classId: activeClassId,
          title: annTitle,
          category: 'Class Update',
          body: annBody,
          pinned: annPinned,
        },
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      notifySuccess(`Published class announcement to ${activeOption?.className ?? 'class'} parents and students.`);
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to post class announcement');
    }
  };

  const handleSelectAssessFramework = (fw: CurriculumFrameworkId) => {
    setAssessFramework(fw);
    const firstOpt = CURRICULUM_FRAMEWORK_MAP[fw].assessmentRule.options[0];
    if (firstOpt) {
      setNewAssessType(firstOpt.value);
      setNewAssessSubtype(firstOpt.subtype);
      setNewAssessMax(String(firstOpt.defaultMaxScore));
      setNewAssessWeight(String(firstOpt.defaultWeightPct));
    }
  };

  const handleSelectAssessOption = (subtype: string) => {
    const matched = activeAssessTemplate.assessmentRule.options.find((o) => o.subtype === subtype);
    if (!matched) return;
    setNewAssessType(matched.value);
    setNewAssessSubtype(matched.subtype);
    setNewAssessMax(String(matched.defaultMaxScore));
    setNewAssessWeight(String(matched.defaultWeightPct));
  };

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    setErrorMsg('');
    try {
      const {data} = await apiJson<TeacherAssessment>('/api/teacher/assessments', {
        method: 'POST',
        body: {
          classId: activeClassId,
          subject: activeSubject,
          term: school.activeTerm,
          academicYear: school.academicYear,
          assessmentType: newAssessType,
          assessmentSubtype: newAssessSubtype,
          curriculumFramework: assessFramework,
          title: newAssessTitle,
          maxScore: Number(newAssessMax),
          weightPct: Number(newAssessWeight),
          dueDate: newAssessDue,
        },
      });
      setNewAssessTitle('');
      setSelectedAssessmentId(data.id);
      notifySuccess(
        `Added ${data.assessmentSubtype || data.assessmentType} "${data.title}" under ${activeAssessTemplate.shortName}.`,
      );
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create assessment');
    }
  };

  const handleSaveAssessmentScores = async () => {
    if (!selectedAssessmentId) return;
    const entries = classStudents
      .map((stu) => {
        const draft = scoreDrafts[stu.id];
        if (!draft || draft.score.trim() === '') return null;
        return {
          studentId: stu.id,
          score: Number(draft.score),
          remark: draft.remark,
        };
      })
      .filter((x): x is {studentId: string; score: number; remark: string} => x !== null && !Number.isNaN(x.score));

    if (entries.length === 0) {
      setErrorMsg('Enter at least one learner score before saving.');
      return;
    }

    setSavingScores(true);
    setErrorMsg('');
    try {
      const {data} = await apiJson<{ok: boolean; savedCount: number}>(
        `/api/teacher/assessments/${selectedAssessmentId}/scores`,
        {
          method: 'POST',
          body: {scores: entries},
        },
      );
      notifySuccess(
        `Saved ${data.savedCount} score(s) and auto-calculated terminal Report Cards via ${activeAssessTemplate.shortName}.`,
      );
      await Promise.all([loadClassScopedData(), loadProgressDossier()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save assessment scores');
    } finally {
      setSavingScores(false);
    }
  };

  const handleRecalculateReportCards = async (frameworkOverride?: CurriculumFrameworkId) => {
    if (!activeClassId) return;
    setErrorMsg('');
    const fwToUse = frameworkOverride ?? assessFramework;
    try {
      const {data} = await apiJson<{ok: boolean; updatedCount: number; gradingRuleLabel?: string}>(
        '/api/teacher/grades/recalculate',
        {
          method: 'POST',
          body: {
            classId: activeClassId,
            subject: activeSubject,
            term: school.activeTerm,
            academicYear: school.academicYear,
            curriculumFramework: fwToUse,
          },
        },
      );
      notifySuccess(
        `Recalculated ${data.updatedCount} report card row(s) using ${CURRICULUM_FRAMEWORK_MAP[fwToUse].shortName}.`,
      );
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to recalculate report cards');
    }
  };

  const handleAddBehaviorNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!progressStudentId) return;
    setErrorMsg('');
    try {
      await apiJson('/api/behavior-notes', {
        method: 'POST',
        body: {
          studentId: progressStudentId,
          category: noteCategory,
          title: noteTitle,
          note: noteBody,
        },
      });
      setNoteTitle('');
      setNoteBody('');
      notifySuccess('Recorded learner progress observation (visible in Parent Hub).');
      await loadProgressDossier();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record observation');
    }
  };

  const handleSelectLessonFramework = (fw: CurriculumFrameworkId) => {
    setLnFramework(fw);
    setLnSections({});
  };

  const handleLoadLessonTemplateStarter = () => {
    const starter = activeLessonTemplate.starterDefaults;
    setLnSyllabusCode(starter.syllabusCode);
    setLnStrand(starter.strand);
    setLnSubStrand(starter.subStrand);
    setLnObjectives(starter.objectives);
    setLnMaterials(starter.materials);
    setLnAssessmentPlan(starter.assessmentPlan);
    setLnSections({...starter.sectionValues});
    notifySuccess(`Loaded current ${activeLessonTemplate.shortName} lesson template starter.`);
  };

  const handleCreateLessonPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    const compiled = compileLessonSectionsToContent(lnFramework, lnSections, '');
    if (compiled.length < 5) {
      setErrorMsg(`Complete the ${activeLessonTemplate.shortName} lesson stages before saving.`);
      return;
    }
    setErrorMsg('');
    try {
      await apiJson('/api/p2/lesson-notes', {
        method: 'POST',
        body: {
          classId: activeClassId,
          subject: activeSubject,
          weekNumber: Number(lnWeek),
          strand: lnStrand,
          subStrand: lnSubStrand,
          content: compiled,
          status: lnStatus,
          calendarEventId: lnCalendarId || null,
          scheduledDate: lnScheduledDate || null,
          syllabusCode: lnSyllabusCode,
          curriculum: activeLessonTemplate.classCurriculum,
          curriculumFramework: lnFramework,
          templateSections: lnSections,
          objectives: lnObjectives,
          materials: lnMaterials,
          assessmentPlan: lnAssessmentPlan,
        },
      });
      setLnSyllabusCode('');
      setLnStrand('');
      setLnSubStrand('');
      setLnObjectives('');
      setLnMaterials('');
      setLnAssessmentPlan('');
      setLnSections({});
      notifySuccess(
        `Saved ${activeLessonTemplate.shortName} lesson plan for ${activeSubject} (Week ${lnWeek}).`,
      );
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save lesson plan');
    }
  };

  const handleReviewLessonNote = async (noteId: string, status: 'approved' | 'revision_requested') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/p2/lesson-notes/${noteId}/status`, {
        method: 'PATCH',
        body: {
          status,
          reviewerNote:
            status === 'approved'
              ? 'Approved for classroom delivery.'
              : 'Please clarify syllabus objectives and assessment checks.',
        },
      });
      notifySuccess(`Lesson plan marked ${status.replace('_', ' ')}.`);
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update lesson plan status');
    }
  };

  const handleCreateHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClassId) return;
    setErrorMsg('');
    try {
      const {data} = await apiJson<HomeworkAssignment>('/api/p2/homework', {
        method: 'POST',
        body: {
          classId: activeClassId,
          subject: activeSubject,
          title: hwTitle,
          instructions: hwInstructions,
          dueDate: hwDueDate,
          maxPoints: Number(hwMaxPoints),
          submissionType: hwType,
          curriculum: activeCurriculum,
        },
      });
      setHwTitle('');
      setHwInstructions('');
      setSelectedHomeworkId(data.id);
      notifySuccess(`Distributed assignment "${data.title}" (Due ${data.dueDate}).`);
      await loadClassScopedData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create assignment');
    }
  };

  const handleGradeSubmission = async (sub: TeacherSubmissionDetail) => {
    const draft = subGradeDrafts[sub.studentId];
    if (!draft || draft.score.trim() === '') {
      setErrorMsg(`Enter a score (0 - ${sub.maxPoints}) for ${sub.studentName}.`);
      return;
    }
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/homework-submissions/${sub.homeworkId}/${sub.studentId}/grade`, {
        method: 'PATCH',
        body: {
          score: Number(draft.score),
          teacherFeedback: draft.feedback,
        },
      });
      notifySuccess(`Graded ${sub.studentName}'s submission (${draft.score}/${sub.maxPoints}).`);
      await Promise.all([loadSubmissions(), loadBaseData()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to grade submission');
    }
  };

  const handleSendParentMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!msgStudentId) return;
    setErrorMsg('');
    try {
      await apiJson('/api/parent/messages', {
        method: 'POST',
        body: {
          studentId: msgStudentId,
          teacherUserId: user.id,
          subject: msgSubject,
          body: msgBody,
        },
      });
      setMsgSubject('');
      setMsgBody('');
      notifySuccess('Direct message delivered to Parent Hub inbox.');
      await loadMessages();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send parent message');
    }
  };

  const handleCreateActivity = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const {data} = await apiJson<{id: string; title: string}>('/api/activities', {
        method: 'POST',
        body: {
          title: actTitle,
          kind: actKind,
          category: actCategory,
          description: actDesc,
          mentorName: user.fullName,
          scheduleText: actSchedule,
          location: actLocation,
          levelScope: activeOption ? formatSchoolLevel(activeOption.level) : 'All Levels',
          capacity: 25,
        },
      });
      setActTitle('');
      setActDesc('');
      setSelectedActivityId(data.id);
      notifySuccess(`Created extracurricular activity "${data.title}".`);
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create activity');
    }
  };

  const handleSaveRosterMilestone = async (item: TeacherActivityRosterItem) => {
    const draft = rosterDrafts[item.signupId];
    if (!draft) return;
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/activities/${item.activityId}/roster/${item.signupId}`, {
        method: 'PATCH',
        body: {
          projectRole: draft.projectRole,
          status: draft.status,
          teacherMilestoneNote: draft.milestone,
        },
      });
      notifySuccess(`Saved mentor milestone for ${item.studentName}.`);
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update activity roster');
    }
  };

  const handleSaveDepartmentProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson<TeacherDepartmentProfile>('/api/teacher/department-profile', {
        method: 'PUT',
        body: {
          staffCode: deptForm.staffCode,
          department: deptForm.department,
          specialization: deptForm.specialization,
          qualification: deptForm.qualification,
          officeRoom: deptForm.officeRoom,
          homeroomClassId: deptForm.homeroomClassId || null,
          bio: deptForm.bio,
        },
      });
      notifySuccess('Updated teacher department affiliation and faculty profile.');
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update department profile');
    }
  };

  const handleLogCpd = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/teacher/cpd', {
        method: 'POST',
        body: {
          title: cpdTitle,
          provider: cpdProvider,
          category: cpdCategory,
          creditHours: Number(cpdHours),
          completedDate: cpdDate,
          certificateRef: cpdCertRef,
          evidenceNotes: cpdNotes,
        },
      });
      setCpdTitle('');
      setCpdProvider('');
      setCpdCertRef('');
      setCpdNotes('');
      notifySuccess('Submitted CPD hours for Principal / Headteacher approval.');
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to log CPD training');
    }
  };

  const handleReviewCpd = async (id: string, status: 'approved' | 'revision_requested') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/cpd/${id}/review`, {
        method: 'PATCH',
        body: {
          status,
          reviewNote:
            status === 'approved'
              ? 'Approved & credited toward annual Ghana NTC CPD hours.'
              : 'Please attach certificate reference number.',
        },
      });
      notifySuccess(`CPD record marked ${status.replace('_', ' ')}.`);
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to review CPD record');
    }
  };

  const handleSubmitLeave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const {data} = await apiJson<TeacherLeaveRequest>('/api/teacher/leave-requests', {
        method: 'POST',
        body: {
          leaveType,
          startDate: leaveStart,
          endDate: leaveEnd,
          coverTeacherName: leaveCover,
          reason: leaveReason,
          handoverNotes: leaveHandover,
        },
      });
      setLeaveCover('');
      setLeaveReason('');
      setLeaveHandover('');
      notifySuccess(`Submitted ${data.leaveType} request (${data.daysCount} day(s)) for Principal review.`);
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit leave request');
    }
  };

  const handleCancelLeave = async (id: string) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/leave-requests/${id}/cancel`, {method: 'PATCH'});
      notifySuccess('Cancelled pending leave request.');
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel leave request');
    }
  };

  const handleDecideLeave = async (id: string, status: 'approved' | 'rejected') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/teacher/leave-requests/${id}/decision`, {
        method: 'PATCH',
        body: {
          status,
          reviewNote: status === 'approved' ? 'Cover arrangements confirmed.' : 'Conflict with exam supervision roster.',
        },
      });
      notifySuccess(`Leave request ${status}.`);
      await loadBaseData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update leave decision');
    }
  };

  const approvedCpdHours = useMemo(
    () => cpdList.filter((c) => c.status === 'approved').reduce((sum, c) => sum + c.creditHours, 0),
    [cpdList],
  );

  const selectedAssessment = useMemo(
    () => assessments.find((a) => a.id === selectedAssessmentId) ?? null,
    [assessments, selectedAssessmentId],
  );

  const classLessonNotes = useMemo(
    () => lessonNotes.filter((n) => n.classId === activeClassId),
    [lessonNotes, activeClassId],
  );

  const selectedActivityRoster = useMemo(
    () => activityRoster.filter((r) => r.activityId === selectedActivityId),
    [activityRoster, selectedActivityId],
  );

  const absentOrLateStudents = useMemo(
    () =>
      classStudents.filter((stu) => {
        const st = attDraft[stu.id]?.status;
        return st === 'absent' || st === 'late';
      }),
    [classStudents, attDraft],
  );

  const periodRecordMap = useMemo(() => new Map(periodRecords.map((r) => [r.studentId, r])), [periodRecords]);

  if (loading && classSubjects.length === 0) {
    return (
      <div className="space-y-4">
        <div className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header + Cascading Curriculum -> Class Level (Nursery to SHS 3) -> Subject Switcher */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <span className="font-semibold text-slate-700 dark:text-slate-200">{deptProfile?.staffCode ?? 'FACULTY'}</span>
              <span aria-hidden="true">·</span>
              <span>{deptProfile?.department ?? 'Academic Faculty'}</span>
              {deptProfile?.officeRoom && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{deptProfile.officeRoom}</span>
                </>
              )}
            </div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
              Faculty Command Desk — {user.fullName}
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              {school.name} · {school.activeTerm} ({school.academicYear}) · {formatRoleLabel(user.role)}
            </p>
          </div>

          {activeOption && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300 shrink-0">
              <CurriculumBadge curriculum={activeOption.curriculum} />
              <span className="font-semibold text-slate-900 dark:text-white">
                Active: {activeOption.className}
                {activeOption.programme ? ` (${activeOption.programme})` : ''} · {activeOption.subject}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                {activeOption.studentCount} pupils · {activeOption.room}
              </span>
            </div>
          )}
        </div>

        {/* Cascading Switcher: 1. Curriculum -> 2. Class Level (Nursery to SHS 3 / Key Stage) -> [3. Programme / Trade / Group] -> Subject Tab */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
            <div className={switcherAvailableProgrammes.length > 0 ? 'md:col-span-3' : 'md:col-span-4'}>
              <label htmlFor="teacher-curriculum-switcher" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                1. Curriculum Track
              </label>
              <select
                id="teacher-curriculum-switcher"
                value={switcherFramework}
                onChange={(e) => handleSwitcherCurriculumChange(e.target.value as CurriculumFrameworkId)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
              >
                {CURRICULUM_FRAMEWORKS.map((fw) => (
                  <option key={fw.id} value={fw.id}>
                    {fw.name}
                  </option>
                ))}
              </select>
            </div>

            <div className={switcherAvailableProgrammes.length > 0 ? 'md:col-span-3' : 'md:col-span-4'}>
              <label htmlFor="teacher-class-switcher" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                2. Available Class / Key Stage (Nursery – SHS 3)
              </label>
              <select
                id="teacher-class-switcher"
                value={
                  switcherClassChoice ||
                  (switcherSchoolClasses[0]
                    ? `school:${switcherSchoolClasses[0].id}`
                    : switcherCatalogLevels[0]
                      ? `catalog:${switcherCatalogLevels[0].id}`
                      : '')
                }
                onChange={(e) => handleSwitcherClassChoiceChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
              >
                {switcherSchoolClasses.length > 0 && (
                  <optgroup label={`Active School Classes (${CURRICULUM_FRAMEWORK_MAP[switcherFramework].shortName})`}>
                    {switcherSchoolClasses.map((cls) => (
                      <option key={cls.id} value={`school:${cls.id}`}>
                        {cls.name} ({formatSchoolLevel(cls.level)} · {cls.studentCount ?? 0} pupils)
                      </option>
                    ))}
                  </optgroup>
                )}
                <optgroup label={`${CURRICULUM_FRAMEWORK_MAP[switcherFramework].shortName} Levels (Nursery – SHS 3)`}>
                  {switcherCatalogLevels.map((lvl) => (
                    <option key={lvl.id} value={`catalog:${lvl.id}`}>
                      {lvl.label} · {lvl.equivalentSpan}
                    </option>
                  ))}
                </optgroup>
              </select>
            </div>

            {switcherAvailableProgrammes.length > 0 && (
              <div className="md:col-span-3">
                <label htmlFor="teacher-programme-switcher" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  3. {switcherSelectedResolved.catalogDef?.programmeSelectorLabel ?? 'Programme / Trade / Group'}
                </label>
                <select
                  id="teacher-programme-switcher"
                  value={switcherActiveProgramme?.id ?? ''}
                  onChange={(e) => handleSwitcherProgrammeChange(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
                >
                  {switcherAvailableProgrammes.map((prog) => (
                    <option key={prog.id} value={prog.id}>
                      {prog.label}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={`${switcherAvailableProgrammes.length > 0 ? 'md:col-span-3' : 'md:col-span-4'} space-y-1`}>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  {switcherAvailableProgrammes.length > 0 ? '4. Subject' : '3. Subject'}
                </span>
                <div
                  role="tablist"
                  aria-label="Subject selection mode"
                  className="inline-flex rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-0.5"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subjectEntryTab === 'select'}
                    onClick={() => setSubjectEntryTab('select')}
                    className={`rounded px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      subjectEntryTab === 'select'
                        ? 'bg-slate-900 dark:bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-white'
                    }`}
                  >
                    Select Subject
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={subjectEntryTab === 'custom'}
                    onClick={() => setSubjectEntryTab('custom')}
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      subjectEntryTab === 'custom'
                        ? 'bg-slate-900 dark:bg-blue-600 text-white'
                        : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-white'
                    }`}
                  >
                    <Plus className="w-3 h-3" aria-hidden="true" />
                    Add Subject
                  </button>
                </div>
              </div>

              {subjectEntryTab === 'select' ? (
                <div className="flex items-center gap-2">
                  <select
                    id="teacher-subject-select"
                    aria-label="Select Subject"
                    value={
                      switcherSuggestedSubjects.some(
                        (s) => s.toLowerCase() === switcherSubjectInput.trim().toLowerCase(),
                      )
                        ? switcherSuggestedSubjects.find(
                            (s) => s.toLowerCase() === switcherSubjectInput.trim().toLowerCase(),
                          )
                        : switcherSuggestedSubjects[0] ?? ''
                    }
                    onChange={(e) => setSwitcherSubjectInput(e.target.value)}
                    className="flex-1 min-w-0 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
                  >
                    {switcherActiveProgramme ? (
                      <>
                        {switcherCustomActiveSubjects.length > 0 && (
                          <optgroup label="Assigned / Custom Subjects">
                            {switcherCustomActiveSubjects.map((subj) => (
                              <option key={`cust-${subj}`} value={subj}>
                                {subj}
                              </option>
                            ))}
                          </optgroup>
                        )}
                        <optgroup label="Mandatory Core Subjects">
                          {switcherBreakdown.coreSubjects.map((subj) => (
                            <option key={`core-${subj}`} value={subj}>
                              {subj}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup
                          label={`${switcherActiveProgramme.shortLabel} · ${
                            switcherActiveProgramme.category === 'CTVET Trade' ? 'Trade Units' : 'Electives'
                          }`}
                        >
                          {switcherBreakdown.electiveSubjects.map((subj) => (
                            <option key={`elec-${subj}`} value={subj}>
                              {subj}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : (
                      switcherSuggestedSubjects.map((subj) => (
                        <option key={subj} value={subj}>
                          {subj}
                        </option>
                      ))
                    )}
                  </select>
                  <button
                    type="button"
                    disabled={activatingContext}
                    onClick={() => handleActivateClassSubject()}
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0 disabled:opacity-60"
                  >
                    {activatingContext ? 'Switching…' : 'Switch'}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setSubjectEntryTab('select')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-left text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] truncate"
                >
                  Adding to <span className="font-semibold text-slate-900 dark:text-white">{switcherSelectedResolved.className}</span>…
                </button>
              )}
            </div>
          </div>

          {switcherActiveProgramme && (
            <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="min-w-0">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {switcherActiveProgramme.category}: {switcherActiveProgramme.label}
                </span>
                <span className="text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                <span className="text-slate-600 dark:text-slate-300">{switcherActiveProgramme.description}</span>
              </div>
              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
                {switcherBreakdown.coreSubjects.length} Core · {switcherBreakdown.electiveSubjects.length}{' '}
                {switcherActiveProgramme.category === 'CTVET Trade' ? 'Trade Units' : 'Electives'}
              </div>
            </div>
          )}

          {subjectEntryTab === 'custom' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleActivateClassSubject({
                  subject: customSubjectName,
                  room: customSubjectRoom,
                  periodsPerWeek: customSubjectPeriods,
                }).catch(() => {});
              }}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-white">
                    Add Unlisted Subject to {switcherSelectedResolved.className}
                    {switcherActiveProgramme ? ` · ${switcherActiveProgramme.shortLabel}` : ''}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    Enter a subject you teach if it is not listed under {CURRICULUM_FRAMEWORK_MAP[switcherFramework].shortName} for this class or programme.
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setSubjectEntryTab('select')}
                  className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  Back to listed subjects
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                <div className="sm:col-span-5">
                  <label htmlFor="teacher-custom-subject-input" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Subject Name You Teach
                  </label>
                  <input
                    id="teacher-custom-subject-input"
                    type="text"
                    required
                    minLength={2}
                    maxLength={80}
                    value={customSubjectName}
                    onChange={(e) => setCustomSubjectName(e.target.value)}
                    placeholder="e.g. Robotics, Catering Craft, Elective French"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor="teacher-custom-subject-room" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Room / Lab (Optional)
                  </label>
                  <input
                    id="teacher-custom-subject-room"
                    type="text"
                    maxLength={60}
                    value={customSubjectRoom}
                    onChange={(e) => setCustomSubjectRoom(e.target.value)}
                    placeholder={`e.g. ${switcherSelectedResolved.className} Room`}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[40px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="teacher-custom-subject-periods" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Periods / Week
                  </label>
                  <input
                    id="teacher-custom-subject-periods"
                    type="number"
                    min={1}
                    max={10}
                    value={customSubjectPeriods}
                    onChange={(e) => setCustomSubjectPeriods(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-mono tabular-nums text-slate-900 dark:text-white min-h-[40px]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <button
                    type="submit"
                    disabled={activatingContext || customSubjectName.trim().length < 2}
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    {activatingContext ? 'Adding…' : 'Add & Switch'}
                  </button>
                </div>
              </div>
            </form>
          ) : switcherActiveProgramme ? (
            <div className="space-y-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500 mr-1">Core:</span>
                {switcherBreakdown.coreSubjects.map((subj) => {
                  const isSelectedInput = switcherSubjectInput.trim().toLowerCase() === subj.toLowerCase();
                  return (
                    <button
                      key={`btn-core-${subj}`}
                      type="button"
                      onClick={() => {
                        setSwitcherSubjectInput(subj);
                        handleActivateClassSubject(subj).catch(() => {});
                      }}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSelectedInput
                          ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 mr-1">
                  {switcherActiveProgramme.shortLabel}{' '}
                  {switcherActiveProgramme.category === 'CTVET Trade' ? 'Trade Units' : 'Electives'}:
                </span>
                {switcherBreakdown.electiveSubjects.map((subj) => {
                  const isSelectedInput = switcherSubjectInput.trim().toLowerCase() === subj.toLowerCase();
                  return (
                    <button
                      key={`btn-elec-${subj}`}
                      type="button"
                      onClick={() => {
                        setSwitcherSubjectInput(subj);
                        handleActivateClassSubject(subj).catch(() => {});
                      }}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSelectedInput
                          ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                          : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSubjectEntryTab('custom')}
                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  Not listed? Add subject
                </button>
              </div>
            </div>
          ) : (
            switcherSuggestedSubjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500 mr-1">
                  {switcherSelectedResolved.className} subjects:
                </span>
                {switcherSuggestedSubjects.map((subj) => {
                  const isSelectedInput = switcherSubjectInput.trim().toLowerCase() === subj.toLowerCase();
                  return (
                    <button
                      key={subj}
                      type="button"
                      onClick={() => {
                        setSwitcherSubjectInput(subj);
                        handleActivateClassSubject(subj).catch(() => {});
                      }}
                      className={`rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        isSelectedInput
                          ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => setSubjectEntryTab('custom')}
                  className="inline-flex items-center gap-1 rounded-md border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-slate-400 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3 h-3" aria-hidden="true" />
                  Not listed? Add subject
                </button>
              </div>
            )
          )}
        </div>

        {/* Multi-Class Quick Strip (Active Assigned Sections) */}
        {classSubjects.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500 mr-1">My Active Sections:</span>
            {classSubjects.map((opt) => {
              const active = opt.key === activeOption?.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setSelectedKey(opt.key)}
                  style={
                    active
                      ? {borderColor: 'var(--ui-accent-link)', backgroundColor: 'var(--brand-surface)'}
                      : undefined
                  }
                  className={`rounded-lg border px-3 py-1.5 text-left text-xs transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'font-semibold text-slate-900 dark:text-white'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800'
                  }`}
                >
                  <span>{opt.className}</span>
                  {opt.programme && (
                    <>
                      <span className="text-slate-400 dark:text-slate-500 mx-1">·</span>
                      <span className="text-slate-600 dark:text-slate-300">{opt.programme}</span>
                    </>
                  )}
                  <span className="text-slate-400 dark:text-slate-500 mx-1.5">·</span>
                  <span>{opt.subject}</span>
                  <span className="ml-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                    ({opt.studentCount})
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Class Section Roster</span>
            <Users className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {classStudents.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 truncate">
            {activeOption ? `${activeOption.className} · ${activeOption.subject}` : 'Select class'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Assessments &amp; Marking</span>
            <FileCheck2 className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {assessments.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            {overviewCounters.pendingSubmissionsCount} submission(s) awaiting grade
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Parent Comms &amp; Alerts</span>
            <BellRing className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {missedAlerts.length}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            {overviewCounters.unreadParentMessages} unread parent message(s)
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Approved CPD &amp; Leave</span>
            <Award className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {approvedCpdHours}h
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            {overviewCounters.pendingCpdCount} CPD · {overviewCounters.pendingLeaveCount} leave pending
          </div>
        </div>
      </div>

      {/* Sub-Navigation Bar */}
      <div className="flex flex-wrap gap-2 border-b border-slate-200 dark:border-slate-800 pb-3" role="tablist" aria-label="Teachers Hub sections">
        {SUB_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveTab(tab.id)}
              style={
                active
                  ? {backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}
                  : undefined
              }
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0 transition-colors ${
                active
                  ? ''
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33]'
              }`}
            >
              <Icon className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {toastMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg('')} className="underline shrink-0">
            Dismiss
          </button>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-medium text-red-800 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* =====================================================================
          TAB 1: CLASS ROSTER, PER-PERIOD ATTENDANCE, MISSED LESSON ALERTS, LIVE CLASS, CLASS ANNOUNCEMENTS
         ===================================================================== */}
      {activeTab === 'classroom' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Per-Period Attendance & Direct Missed Lesson Alert */}
            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      Daily &amp; Per-Period Attendance — {activeOption?.className ?? 'Class'}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Subject: {activeSubject} · Mark attendance per lesson and alert parents instantly on missed lessons
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next: Record<string, {status: AttendanceStatus; note: string}> = {};
                        for (const s of classStudents) {
                          next[s.id] = {status: 'present', note: attDraft[s.id]?.note ?? ''};
                        }
                        setAttDraft(next);
                      }}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap shrink-0"
                    >
                      Mark All Present
                    </button>
                    <button
                      type="button"
                      disabled={savingAtt || classStudents.length === 0}
                      onClick={handleSavePeriodAttendance}
                      style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                      className="rounded-lg px-3.5 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0"
                    >
                      {savingAtt ? 'Saving...' : 'Save Period Attendance'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Lesson Date</label>
                    <input
                      type="date"
                      value={attDate}
                      onChange={(e) => setAttDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-mono min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Period / Session</label>
                    <select
                      value={attPeriod}
                      onChange={(e) => setAttPeriod(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                    >
                      {PERIOD_OPTIONS.map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-end">
                    <label className="flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer w-full min-h-[38px]">
                      <input
                        type="checkbox"
                        checked={syncDailyRoll}
                        onChange={(e) => setSyncDailyRoll(e.target.checked)}
                      />
                      <span>Also sync to Daily Roll Call</span>
                    </label>
                  </div>
                </div>

                {absentOrLateStudents.length > 0 && (
                  <div className="rounded-lg border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="text-xs text-amber-950 dark:text-amber-200">
                      <strong>{absentOrLateStudents.length} learner(s)</strong> marked Absent or Late in {attPeriod}.
                      <input
                        type="text"
                        value={alertCustomNote}
                        onChange={(e) => setAlertCustomNote(e.target.value)}
                        placeholder="Optional message note to parents..."
                        className="mt-1.5 w-full sm:w-80 block rounded border border-amber-300 dark:border-amber-700/80 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={sendingAlertStudentId !== null}
                      onClick={() => handleSendMissedLessonAlerts(absentOrLateStudents.map((s) => s.id))}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-amber-900 text-white px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                    >
                      <BellRing className="w-3.5 h-3.5" aria-hidden="true" />
                      Alert All Absent Parents ({absentOrLateStudents.length})
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {classStudents.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No active learners enrolled in this class section.
                  </div>
                ) : (
                  classStudents.map((stu) => {
                    const entry = attDraft[stu.id] ?? {status: 'present' as AttendanceStatus, note: ''};
                    const existingRec = periodRecordMap.get(stu.id);
                    const isMissed = entry.status === 'absent' || entry.status === 'late';
                    return (
                      <div key={stu.id} className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-semibold text-sm text-slate-900 dark:text-white">
                              {stu.firstName} {stu.lastName}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{stu.studentCode}</span>
                            {existingRec?.parentAlertedAt && (
                              <span className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-1.5 py-0.5 text-[10px] font-mono font-semibold text-amber-900 dark:text-amber-200">
                                Alerted {existingRec.parentAlertedAt.slice(11, 16)}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono mt-0.5">
                            Guardian: {stu.guardianName} ({stu.guardianPhone}) · SMS Consent:{' '}
                            {stu.dpaConsentSms ? 'Yes' : 'Portal Only'}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {(['present', 'absent', 'late', 'excused'] as AttendanceStatus[]).map((st) => {
                            const active = entry.status === st;
                            const activeCls =
                              st === 'present'
                                ? 'border-emerald-700 bg-emerald-700 text-white'
                                : st === 'absent'
                                  ? 'border-red-700 bg-red-700 text-white'
                                  : st === 'late'
                                    ? 'border-amber-700 bg-amber-700 text-white'
                                    : 'border-slate-700 bg-slate-700 text-white';
                            return (
                              <button
                                key={st}
                                type="button"
                                onClick={() =>
                                  setAttDraft((prev) => ({
                                    ...prev,
                                    [stu.id]: {status: st, note: prev[stu.id]?.note ?? ''},
                                  }))
                                }
                                className={`rounded border px-2.5 py-1 text-xs font-semibold capitalize min-h-[32px] whitespace-nowrap ${
                                  active ? activeCls : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33]'
                                }`}
                              >
                                {st}
                              </button>
                            );
                          })}

                          {isMissed && (
                            <button
                              type="button"
                              disabled={sendingAlertStudentId === stu.id}
                              onClick={() => handleSendMissedLessonAlerts([stu.id])}
                              className="inline-flex items-center gap-1 rounded border border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/40 px-2.5 py-1 text-xs font-semibold text-red-900 dark:text-red-200 hover:bg-red-100 dark:hover:bg-red-900/50 min-h-[32px] whitespace-nowrap"
                            >
                              <BellRing className="w-3 h-3" aria-hidden="true" />
                              Alert Parent
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setProgressStudentId(stu.id);
                              setActiveTab('grades');
                            }}
                            className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:bg-slate-800 min-h-[32px] whitespace-nowrap"
                          >
                            Progress
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Missed Lesson Alert Log + Quick Parent Dispatch */}
            <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Missed-Lesson Parent Alert Log</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">Delivered to Parent Hub inbox &amp; SMS (Act 843 checked)</p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[420px] overflow-y-auto">
                {missedAlerts.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No missed-lesson alerts sent for this class yet.
                  </div>
                ) : (
                  missedAlerts.map((al) => (
                    <div key={al.id} className="p-3.5 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-xs text-slate-900 dark:text-white">{al.studentName}</span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                          {al.date} · {al.sentAt.slice(11, 16)}
                        </span>
                      </div>
                      <div className="text-[11px] font-mono text-amber-800 dark:text-amber-300">{al.channel}</div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{al.deliveryNote}</p>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Active In-App Custom Audio & Video Conference Studio */}
          {activeConferenceSession && (
            <LiveConferenceRoom
              user={user}
              session={activeConferenceSession}
              onClose={() => setActiveConferenceSession(null)}
              onSessionEnded={() => {
                setActiveConferenceSession(null);
                void loadClassScopedData();
              }}
            />
          )}

          {/* Live Class Studio + Class-Wide Announcements */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Live Class Section */}
            <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Video className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Live Audio &amp; Video Studio</h2>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {liveClasses.filter((l) => l.status === 'live').length} live now
                </span>
              </div>

              <div className="rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/30 px-3 py-2 flex items-start gap-2 text-xs text-blue-900 dark:text-blue-200">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-blue-700 dark:text-blue-300" aria-hidden="true" />
                <span>
                  <strong>Access Rule Enforced:</strong> Learners <strong>age 12+</strong> join live audio &amp; video directly. Learners{' '}
                  <strong>under age 12</strong> are joined exclusively by their <strong>Parent as Guardian</strong>.
                </span>
              </div>

              <form onSubmit={handleCreateLiveClass} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-2.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Session Title</label>
                    <input
                      type="text"
                      required
                      value={liveTitle}
                      onChange={(e) => setLiveTitle(e.target.value)}
                      placeholder={`e.g. ${activeSubject} Interactive Live Conference`}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Conference Mode</label>
                    <select
                      value={liveMode}
                      onChange={(e) => setLiveMode(e.target.value as LiveClassMode)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                    >
                      <option value="Custom A/V Conference">Custom A/V Conference (WebRTC)</option>
                      <option value="Google Meet">Google Meet</option>
                      <option value="Zoom Meeting">Zoom Meeting</option>
                      <option value="WhatsApp Voice / Video">WhatsApp Voice / Video</option>
                      <option value="Hybrid Stream">Hybrid Stream</option>
                      <option value="Virtual Classroom">Virtual Classroom</option>
                      <option value="Lab / Workshop Live">Lab / Workshop Live</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Scheduled Time</label>
                    <input
                      type="text"
                      required
                      value={liveScheduledStart}
                      onChange={(e) => setLiveScheduledStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-mono min-h-[38px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        External Video / Voice Conference URL (WhatsApp, Google Meet, Zoom)
                      </label>
                      {liveExternalUrl.trim() && (() => {
                        const preview = sanitizeSafeExternalConferenceUrl(liveExternalUrl);
                        return (
                          <span
                            className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${
                              preview.valid
                                ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300'
                            }`}
                          >
                            {preview.valid ? `Detected: ${formatConferenceProviderLabel(preview.provider)}` : 'HTTPS URL required'}
                          </span>
                        );
                      })()}
                    </div>
                    <input
                      type="url"
                      value={liveExternalUrl}
                      onChange={(e) => setLiveExternalUrl(e.target.value)}
                      placeholder="https://meet.google.com/... or https://zoom.us/j/... or https://call.whatsapp.com/..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-mono min-h-[38px]"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Lesson Topic</label>
                    <input
                      type="text"
                      value={liveTopic}
                      onChange={(e) => setLiveTopic(e.target.value)}
                      placeholder="Key concepts covered in this conference..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                    />
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={liveStartNow}
                      onChange={(e) => setLiveStartNow(e.target.checked)}
                    />
                    <span>Go live immediately &amp; open A/V studio</span>
                  </label>
                  <button
                    type="submit"
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap"
                  >
                    <Radio className="w-3.5 h-3.5" aria-hidden="true" />
                    {liveStartNow ? 'Go Live (A/V Studio)' : 'Schedule Session'}
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {liveClasses.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    No live or scheduled conferences for this class yet.
                  </div>
                ) : (
                  liveClasses.map((sess) => {
                    const safeExternal = sess.externalUrl
                      ? sanitizeSafeExternalConferenceUrl(sess.externalUrl).normalizedUrl
                      : null;
                    const providerLabel = formatConferenceProviderLabel(sess.externalProvider);
                    const isEditingUrl = editingLinkSessionId === sess.id;

                    return (
                      <div key={sess.id} className="py-3 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">{sess.title}</span>
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase ${
                                  sess.status === 'live'
                                    ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                    : sess.status === 'scheduled'
                                      ? 'border-indigo-200 dark:border-blue-800/80 bg-indigo-50 dark:bg-blue-950/40 text-indigo-800 dark:text-blue-300'
                                      : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {sess.status}
                              </span>
                              {safeExternal && (
                                <span className="rounded border border-blue-200 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-300 whitespace-nowrap">
                                  {providerLabel}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                              {sess.subject} · {sess.mode} · Age {sess.minLearnerAge ?? 12}+ Direct / &lt;{sess.minLearnerAge ?? 12} Guardian · Code{' '}
                              <span className="font-mono font-semibold text-slate-900 dark:text-white">{sess.joinCode}</span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {safeExternal && (
                              <a
                                href={safeExternal}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border border-blue-300 dark:border-blue-700/80 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                Open in {providerLabel}
                              </a>
                            )}
                            {sess.status === 'scheduled' && (
                              <button
                                type="button"
                                onClick={() => handleToggleLiveStatus(sess, 'live')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                              >
                                <Play className="w-3 h-3" aria-hidden="true" />
                                Go Live &amp; Open Studio
                              </button>
                            )}
                            {sess.status === 'live' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => setActiveConferenceSession(sess)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                                >
                                  <Video className="w-3 h-3" aria-hidden="true" />
                                  {activeConferenceSession?.id === sess.id ? 'Studio Open' : 'Open A/V Studio'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleLiveStatus(sess, 'ended')}
                                  className="inline-flex items-center gap-1 rounded-lg border border-red-300 dark:border-red-700/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                                >
                                  <Square className="w-3 h-3" aria-hidden="true" />
                                  End Stream
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          <span className="truncate">{safeExternal ?? sess.meetingLink}</span>
                          <div className="flex items-center gap-3 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                if (isEditingUrl) {
                                  setEditingLinkSessionId(null);
                                  setEditingExternalUrl('');
                                } else {
                                  setEditingLinkSessionId(sess.id);
                                  setEditingExternalUrl(sess.externalUrl ?? '');
                                }
                              }}
                              className="inline-flex items-center gap-1 text-blue-700 dark:text-blue-300 hover:underline font-sans font-semibold"
                            >
                              {safeExternal ? 'Edit URL' : 'Add WhatsApp / Meet / Zoom URL'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                const linkToCopy = safeExternal ?? sess.meetingLink;
                                navigator.clipboard?.writeText(`${linkToCopy} (Join Code: ${sess.joinCode})`).catch(() => {});
                                notifySuccess(`Copied live conference link & join code ${sess.joinCode}.`);
                              }}
                              className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-200 hover:underline"
                            >
                              <Copy className="w-3 h-3" aria-hidden="true" />
                              Copy Link
                            </button>
                          </div>
                        </div>

                        {isEditingUrl && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void handleUpdateSessionExternalUrl(sess, editingExternalUrl);
                            }}
                            className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161F33] p-2.5 flex flex-wrap items-center gap-2"
                          >
                            <input
                              type="url"
                              value={editingExternalUrl}
                              onChange={(e) => setEditingExternalUrl(e.target.value)}
                              placeholder="https://meet.google.com/... or https://zoom.us/j/... or https://call.whatsapp.com/..."
                              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-mono min-h-[34px]"
                            />
                            <button
                              type="submit"
                              disabled={savingExternalLink}
                              className="rounded-lg bg-slate-900 dark:bg-blue-700 text-white px-3 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap disabled:opacity-60"
                            >
                              {savingExternalLink ? 'Saving...' : 'Save URL'}
                            </button>
                            {sess.externalUrl && (
                              <button
                                type="button"
                                disabled={savingExternalLink}
                                onClick={() => void handleUpdateSessionExternalUrl(sess, '')}
                                className="rounded-lg border border-red-300 dark:border-red-700/80 text-red-700 dark:text-red-300 px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                              >
                                Clear
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setEditingLinkSessionId(null);
                                setEditingExternalUrl('');
                              }}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 min-h-[34px] whitespace-nowrap"
                            >
                              Cancel
                            </button>
                          </form>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>

            {/* Class-Wide Announcements */}
            <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Class-Wide Announcements ({activeOption?.className ?? 'Class'})
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                  {classAnnouncements.length} posted
                </span>
              </div>

              <form onSubmit={handlePostClassAnnouncement} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Announcement Headline</label>
                  <input
                    type="text"
                    required
                    value={annTitle}
                    onChange={(e) => setAnnTitle(e.target.value)}
                    placeholder={`e.g. ${activeOption?.className ?? 'Class'} Practical Kit Checklist`}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Message to Class &amp; Parents</label>
                  <textarea
                    required
                    rows={3}
                    value={annBody}
                    onChange={(e) => setAnnBody(e.target.value)}
                    placeholder="Instructions, reminders, or class timetable updates..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={annPinned}
                      onChange={(e) => setAnnPinned(e.target.checked)}
                    />
                    <span>Pin to top of class feed</span>
                  </label>
                  <button
                    type="submit"
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    Post to Class
                  </button>
                </div>
              </form>

              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
                {classAnnouncements.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No class-specific announcements posted yet.
                  </div>
                ) : (
                  classAnnouncements.map((a) => (
                    <div key={a.id} className="py-3 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-xs text-slate-900 dark:text-white">
                          {a.pinned ? '[Pinned] ' : ''}
                          {a.title}
                        </span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                          {a.publishedAt.slice(0, 10)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{a.body}</p>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">Posted by {a.authorName}</div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 2: CURRICULUM-DRIVEN ITEMIZED GRADEBOOK & REPORT CARD ENGINE
         ===================================================================== */}
      {activeTab === 'grades' && (
        <div className="space-y-6">
          {/* Curriculum Assessment Rule & Calculation Engine Bar */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1 min-w-0">
                <div className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  {activeAssessTemplate.authority} · {activeAssessTemplate.applicableLevels}
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Curriculum Assessment Logic &amp; Calculation Engine ({activeSubject})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">{activeAssessTemplate.assessmentRule.summary}</p>
              </div>

              <div className="flex flex-col sm:flex-row sm:items-end gap-2.5 shrink-0">
                <div className="min-w-[270px]">
                  <label
                    htmlFor="assess-curriculum-select"
                    className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1"
                  >
                    Select Curriculum Assessment Rule
                  </label>
                  <select
                    id="assess-curriculum-select"
                    value={assessFramework}
                    onChange={(e) => handleSelectAssessFramework(e.target.value as CurriculumFrameworkId)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
                  >
                    {CURRICULUM_FRAMEWORKS.map((fw) => (
                      <option key={fw.id} value={fw.id}>
                        {fw.name}
                      </option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => handleRecalculateReportCards(assessFramework)}
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
                >
                  Apply &amp; Recalculate Under Rule
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs border-t border-slate-100 dark:border-slate-800 pt-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-semibold">
                  Bucket A · {activeAssessTemplate.assessmentRule.bucketALabel}
                </div>
                <div className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {activeAssessTemplate.assessmentRule.bucketAWeightPct}% Weight (Scaled /
                  {activeAssessTemplate.assessmentRule.bucketAMaxDisplay})
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  {activeAssessTemplate.assessmentRule.practicalMapsToBucketAOnly
                    ? 'Workshop Practical observations & job sheets ONLY'
                    : 'Assignments, quizzes, class tasks & practicals'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-semibold">
                  Bucket B · {activeAssessTemplate.assessmentRule.bucketBLabel}
                </div>
                <div className="font-mono font-bold text-sm text-slate-900 dark:text-white tabular-nums mt-0.5">
                  {activeAssessTemplate.assessmentRule.bucketBWeightPct}% Weight (Scaled /
                  {activeAssessTemplate.assessmentRule.bucketBMaxDisplay})
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  {activeAssessTemplate.assessmentRule.practicalMapsToBucketAOnly
                    ? 'Trade theory assignments, OHS quizzes & oral/theory exams'
                    : 'Terminal, summative & standardized checks'}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-semibold">Grading Scale &amp; Formula</div>
                <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-white mt-0.5">
                  {activeAssessTemplate.assessmentRule.scaleReference}
                </div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                  {activeAssessTemplate.assessmentRule.requireBucketAPassFloorPct !== null
                    ? `Mandatory >= ${activeAssessTemplate.assessmentRule.requireBucketAPassFloorPct}% practical pass required to clear NYC.`
                    : activeAssessTemplate.assessmentRule.calculationFormulaText}
                </div>
              </div>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Assessment Builder + Selector */}
            <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 self-start">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Create {activeAssessTemplate.shortName} Assessment
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    {activeSubject} · {activeOption?.className ?? 'Class'}
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateAssessment} className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    Curriculum Assessment Component
                  </label>
                  <select
                    value={newAssessSubtype}
                    onChange={(e) => handleSelectAssessOption(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[38px]"
                  >
                    {activeAssessTemplate.assessmentRule.options.map((opt) => (
                      <option key={opt.subtype} value={opt.subtype}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 mt-1">
                    {activeAssessTemplate.assessmentRule.options.find((o) => o.subtype === newAssessSubtype)
                      ?.guidance ?? 'Feeds curriculum gradebook calculation.'}
                  </p>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Assessment Title</label>
                  <input
                    type="text"
                    required
                    value={newAssessTitle}
                    onChange={(e) => setNewAssessTitle(e.target.value)}
                    placeholder={`e.g. ${activeSubject} ${newAssessSubtype}`}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Max Score</label>
                    <input
                      type="number"
                      min={5}
                      max={200}
                      required
                      value={newAssessMax}
                      onChange={(e) => setNewAssessMax(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Bucket Wt %</label>
                    <input
                      type="number"
                      min={5}
                      max={100}
                      required
                      value={newAssessWeight}
                      onChange={(e) => setNewAssessWeight(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Due Date</label>
                    <input
                      type="date"
                      required
                      value={newAssessDue}
                      onChange={(e) => setNewAssessDue(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <button
                  type="submit"
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
                >
                  Add to {activeAssessTemplate.shortName} Gradebook
                </button>
              </form>

              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Assessments for {activeOption?.className} · {activeSubject}
                </div>
                {assessments.length === 0 ? (
                  <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No assessments created yet.</div>
                ) : (
                  assessments.map((a) => {
                    const active = a.id === selectedAssessmentId;
                    const aFw = a.curriculumFramework
                      ? CURRICULUM_FRAMEWORK_MAP[a.curriculumFramework]
                      : activeAssessTemplate;
                    const bucketTag =
                      resolveBucketForAssessment(a.curriculumFramework ?? assessFramework, a.assessmentType) === 'A'
                        ? aFw.assessmentRule.bucketALabel
                        : aFw.assessmentRule.bucketBLabel;
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => setSelectedAssessmentId(a.id)}
                        style={
                          active
                            ? {borderColor: 'var(--ui-accent-link)', backgroundColor: 'var(--brand-surface)'}
                            : undefined
                        }
                        className={`w-full rounded-lg border p-2.5 text-left text-xs transition-colors ${
                          active ? 'font-semibold' : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] hover:bg-slate-100 dark:bg-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-slate-900 dark:text-white truncate">{a.title}</span>
                          <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300 shrink-0">
                            {a.assessmentType}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate">
                          {a.assessmentSubtype || bucketTag} · {aFw.shortName}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 mt-0.5 tabular-nums">
                          Max {a.maxScore} · Wt {a.weightPct}% · {a.gradedCount ?? 0}/{classStudents.length} graded
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </section>

            {/* Score Entry + Live Report Card Sync */}
            <section className="lg:col-span-8 space-y-6">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {selectedAssessment
                        ? `Enter Scores: ${selectedAssessment.title} (Max ${selectedAssessment.maxScore})`
                        : 'Select or Create an Assessment'}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      Auto-computes {activeAssessTemplate.assessmentRule.bucketALabel} (
                      {activeAssessTemplate.assessmentRule.bucketAWeightPct}%) +{' '}
                      {activeAssessTemplate.assessmentRule.bucketBLabel} (
                      {activeAssessTemplate.assessmentRule.bucketBWeightPct}%) into Report Cards
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleRecalculateReportCards(assessFramework)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[38px] whitespace-nowrap"
                    >
                      Re-sync Report Cards
                    </button>
                    <button
                      type="button"
                      disabled={!selectedAssessment || savingScores}
                      onClick={handleSaveAssessmentScores}
                      style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                      className="rounded-lg px-3.5 py-1.5 text-xs font-semibold min-h-[38px] whitespace-nowrap"
                    >
                      {savingScores ? 'Syncing...' : 'Save Scores & Auto-Feed Report Cards'}
                    </button>
                  </div>
                </div>

                {selectedAssessment ? (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#161F33] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">Learner</th>
                          <th className="px-4 py-2.5 font-semibold">Score (/ {selectedAssessment.maxScore})</th>
                          <th className="px-4 py-2.5 font-semibold">Teacher Remark</th>
                          <th className="px-4 py-2.5 font-semibold text-right">Dossier</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {classStudents.map((stu) => {
                          const draft = scoreDrafts[stu.id] ?? {score: '', remark: ''};
                          return (
                            <tr key={stu.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#161F33]">
                              <td className="px-4 py-2.5">
                                <div className="font-semibold text-slate-900 dark:text-white">
                                  {stu.firstName} {stu.lastName}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{stu.studentCode}</div>
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  type="number"
                                  min={0}
                                  max={selectedAssessment.maxScore}
                                  step="0.5"
                                  value={draft.score}
                                  onChange={(e) =>
                                    setScoreDrafts((prev) => ({
                                      ...prev,
                                      [stu.id]: {score: e.target.value, remark: prev[stu.id]?.remark ?? ''},
                                    }))
                                  }
                                  placeholder="0"
                                  className="w-24 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono tabular-nums"
                                />
                              </td>
                              <td className="px-4 py-2.5">
                                <input
                                  type="text"
                                  value={draft.remark}
                                  onChange={(e) =>
                                    setScoreDrafts((prev) => ({
                                      ...prev,
                                      [stu.id]: {score: prev[stu.id]?.score ?? '', remark: e.target.value},
                                    }))
                                  }
                                  placeholder="Feedback note..."
                                  className="w-full min-w-[180px] rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                                />
                              </td>
                              <td className="px-4 py-2.5 text-right">
                                <button
                                  type="button"
                                  onClick={() => setProgressStudentId(stu.id)}
                                  className="text-xs font-semibold hover:underline"
                                  style={{color: 'var(--ui-accent-link)'}}
                                >
                                  Inspect
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    Create a curriculum-aligned assessment on the left to record itemized marks.
                  </div>
                )}
              </div>

              {/* Auto-Calculated Report Card Preview */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                      Synchronized Terminal Report Card Ledger ({activeSubject})
                    </h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {effectiveServerConfig?.label ?? activeAssessTemplate.name} ·{' '}
                      {activeAssessTemplate.assessmentRule.calculationFormulaText}
                    </p>
                  </div>
                  <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                    {syncedGrades.length} learner(s)
                  </span>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-[#161F33] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">Learner</th>
                        <th className="px-4 py-2.5 font-semibold text-right">
                          {activeAssessTemplate.assessmentRule.bucketALabel} (/
                          {activeAssessTemplate.assessmentRule.bucketAMaxDisplay})
                        </th>
                        <th className="px-4 py-2.5 font-semibold text-right">
                          {activeAssessTemplate.assessmentRule.bucketBLabel} (/
                          {activeAssessTemplate.assessmentRule.bucketBMaxDisplay})
                        </th>
                        <th className="px-4 py-2.5 font-semibold text-right">Total %</th>
                        <th className="px-4 py-2.5 font-semibold">Grade</th>
                        <th className="px-4 py-2.5 font-semibold">Descriptor</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {syncedGrades.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            Save itemized scores above to populate terminal report card grades.
                          </td>
                        </tr>
                      ) : (
                        syncedGrades.map((g) => (
                          <tr key={g.id}>
                            <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">
                              {g.studentName ?? g.studentId}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">{g.classScore.toFixed(1)}</td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">{g.examScore.toFixed(1)}</td>
                            <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                              {g.totalScore.toFixed(1)}%
                            </td>
                            <td className="px-4 py-2.5 font-mono font-bold text-slate-900 dark:text-white">{g.gradeLetter}</td>
                            <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">{g.gradeRemark}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </section>
          </div>

          {/* Individual Student Progress Report Panel */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Individual Student Progress Report Dossier</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Cross-subject grades, itemized quiz/practical scores, attendance rate, homework completion &amp; pastoral notes
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select learner for progress report"
                  value={progressStudentId}
                  onChange={(e) => setProgressStudentId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold min-h-[38px]"
                >
                  {classStudents.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} ({s.studentCode})
                    </option>
                  ))}
                </select>
                {progressDossier && (
                  <button
                    type="button"
                    onClick={() => downloadStudentProgressReportPdf(school, progressDossier)}
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" aria-hidden="true" />
                    Download Progress Report PDF
                  </button>
                )}
              </div>
            </div>

            {loadingDossier || !progressDossier ? (
              <div className="py-6 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Loading individual learner progress dossier...</div>
            ) : (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Attendance Rate</div>
                    <div className="text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {progressDossier.attendanceSummary.ratePct}%
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300">
                      {progressDossier.attendanceSummary.missedLessonsCount} missed-lesson alert(s)
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Homework Mastery</div>
                    <div className="text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {progressDossier.homeworkStats.avgScorePct !== null
                        ? `${progressDossier.homeworkStats.avgScorePct}%`
                        : '—'}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                      {progressDossier.homeworkStats.submittedCount}/{progressDossier.homeworkStats.assignedCount} submitted
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Recorded Grades</div>
                    <div className="text-lg font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                      {progressDossier.grades.length}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                      {progressDossier.assessments.length} itemized assessment(s)
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Guardian &amp; Clearance</div>
                    <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 truncate">
                      {progressDossier.student.guardianName}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono">
                      {progressDossier.activeRestrictions.length > 0
                        ? `${progressDossier.activeRestrictions.length} active hold`
                        : 'Clear standing'}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <div className="lg:col-span-7 overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-[#161F33] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3 py-2 font-semibold">Subject</th>
                          <th className="px-3 py-2 font-semibold">Term</th>
                          <th className="px-3 py-2 font-semibold text-right">Total %</th>
                          <th className="px-3 py-2 font-semibold">Grade</th>
                          <th className="px-3 py-2 font-semibold">Remark</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {progressDossier.grades.map((g) => (
                          <tr key={g.id}>
                            <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{g.subject}</td>
                            <td className="px-3 py-2 font-mono text-slate-600 dark:text-slate-300">{g.term}</td>
                            <td className="px-3 py-2 text-right font-mono font-bold tabular-nums">
                              {g.totalScore.toFixed(1)}%
                            </td>
                            <td className="px-3 py-2 font-mono font-bold">{g.gradeLetter}</td>
                            <td className="px-3 py-2 text-slate-600 dark:text-slate-300">{g.teacherRemark || g.gradeRemark}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  <div className="lg:col-span-5 space-y-3">
                    <form onSubmit={handleAddBehaviorNote} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3 space-y-2">
                      <div className="text-xs font-bold text-slate-900 dark:text-white">Record Observation / Commendation</div>
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={noteCategory}
                          onChange={(e) => setNoteCategory(e.target.value as typeof noteCategory)}
                          className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2 py-1.5 text-xs"
                        >
                          <option value="commendation">Commendation</option>
                          <option value="academic">Academic</option>
                          <option value="pastoral">Pastoral</option>
                          <option value="behavior">Behavior</option>
                        </select>
                        <input
                          type="text"
                          required
                          value={noteTitle}
                          onChange={(e) => setNoteTitle(e.target.value)}
                          placeholder="Observation headline..."
                          className="col-span-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={noteBody}
                          onChange={(e) => setNoteBody(e.target.value)}
                          placeholder="Detailed observation shared with parents..."
                          className="flex-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="submit"
                          className="rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap"
                        >
                          Save Note
                        </button>
                      </div>
                    </form>

                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {progressDossier.behaviorNotes.map((b) => (
                        <div key={b.id} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 text-xs">
                          <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                            <span>{b.title}</span>
                            <span className="font-mono text-[10px] uppercase text-slate-500 dark:text-slate-400 dark:text-slate-500">{b.category}</span>
                          </div>
                          <p className="text-slate-600 dark:text-slate-300 mt-0.5">{b.note}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
          TAB 3: CURRICULUM-DRIVEN LESSON PLAN BUILDER + HOMEWORK + ONLINE SUBMISSIONS
         ===================================================================== */}
      {activeTab === 'plans_homework' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Curriculum-Driven Lesson Plan Builder */}
            <form onSubmit={handleCreateLessonPlan} className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3.5 self-start">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Lesson Plan Builder ({activeSubject})
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={handleLoadLessonTemplateStarter}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap shrink-0"
                >
                  Load Current Template Starter
                </button>
              </div>

              {/* Curriculum Template Selector */}
              <div>
                <label htmlFor="lesson-curriculum-select" className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Select Curriculum Type &amp; Builder Template
                </label>
                <select
                  id="lesson-curriculum-select"
                  value={lnFramework}
                  onChange={(e) => handleSelectLessonFramework(e.target.value as CurriculumFrameworkId)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white min-h-[40px]"
                >
                  {CURRICULUM_FRAMEWORKS.map((fw) => (
                    <option key={fw.id} value={fw.id}>
                      {fw.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Dynamic Current Curriculum Template Guide */}
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161F33] p-3.5 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 dark:text-white">{activeLessonTemplate.authority}</span>
                  <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                    {activeLessonTemplate.applicableLevels}
                  </span>
                </div>
                <p className="text-slate-700 dark:text-slate-200 font-medium">{activeLessonTemplate.lessonPlanStructureSummary}</p>
                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 list-disc pl-4">
                  {activeLessonTemplate.guideChecklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Link Academic Calendar</label>
                  <select
                    value={lnCalendarId}
                    onChange={(e) => {
                      const cid = e.target.value;
                      setLnCalendarId(cid);
                      const ev = calendarEvents.find((x) => x.id === cid);
                      if (ev) setLnScheduledDate(ev.startDate);
                    }}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[38px]"
                  >
                    <option value="">Independent date</option>
                    {calendarEvents.map((ev) => (
                      <option key={ev.id} value={ev.id}>
                        {ev.startDate} · {ev.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Delivery Date</label>
                    <input
                      type="date"
                      value={lnScheduledDate}
                      onChange={(e) => setLnScheduledDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Week #</label>
                    <input
                      type="number"
                      min={1}
                      max={20}
                      required
                      value={lnWeek}
                      onChange={(e) => setLnWeek(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {activeLessonTemplate.syllabusCodeLabel}
                </label>
                <input
                  type="text"
                  value={lnSyllabusCode}
                  onChange={(e) => setLnSyllabusCode(e.target.value)}
                  placeholder={activeLessonTemplate.syllabusCodeExample}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {activeLessonTemplate.strandLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={lnStrand}
                    onChange={(e) => setLnStrand(e.target.value)}
                    placeholder={activeLessonTemplate.strandPlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {activeLessonTemplate.subStrandLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={lnSubStrand}
                    onChange={(e) => setLnSubStrand(e.target.value)}
                    placeholder={activeLessonTemplate.subStrandPlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                  {activeLessonTemplate.objectivesLabel}
                </label>
                <input
                  type="text"
                  value={lnObjectives}
                  onChange={(e) => setLnObjectives(e.target.value)}
                  placeholder={activeLessonTemplate.objectivesPlaceholder}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {activeLessonTemplate.materialsLabel}
                  </label>
                  <input
                    type="text"
                    value={lnMaterials}
                    onChange={(e) => setLnMaterials(e.target.value)}
                    placeholder={activeLessonTemplate.materialsPlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                    {activeLessonTemplate.assessmentLabel}
                  </label>
                  <input
                    type="text"
                    value={lnAssessmentPlan}
                    onChange={(e) => setLnAssessmentPlan(e.target.value)}
                    placeholder={activeLessonTemplate.assessmentPlaceholder}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Dynamic Per-Curriculum Lesson Stages */}
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {activeLessonTemplate.shortName} Lesson Stages
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    {activeLessonTemplate.sections.length} stages
                  </span>
                </div>
                {activeLessonTemplate.sections.map((sec) => (
                  <div key={sec.key} className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{sec.label}</label>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500 shrink-0">{sec.durationHint}</span>
                    </div>
                    <textarea
                      required={sec.required}
                      rows={2}
                      value={lnSections[sec.key] ?? ''}
                      onChange={(e) =>
                        setLnSections((prev) => ({
                          ...prev,
                          [sec.key]: e.target.value,
                        }))
                      }
                      placeholder={sec.placeholder}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                    />
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{sec.helperText}</p>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between gap-2 pt-1">
                <select
                  value={lnStatus}
                  onChange={(e) => setLnStatus(e.target.value as 'submitted' | 'draft')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs min-h-[38px]"
                >
                  <option value="submitted">Submit to Principal</option>
                  <option value="draft">Save as Draft</option>
                </select>
                <button
                  type="submit"
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap"
                >
                  Save {activeLessonTemplate.shortName} Plan
                </button>
              </div>
            </form>

            {/* Lesson Plans List */}
            <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Syllabus Lesson Plans ({activeOption?.className ?? 'Class'})
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Curriculum-formatted notes linked to calendar milestones &amp; Principal review
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{classLessonNotes.length} plan(s)</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {classLessonNotes.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No lesson plans logged for this class section yet.
                  </div>
                ) : (
                  classLessonNotes.map((ln) => {
                    const tpl = ln.curriculumFramework
                      ? CURRICULUM_FRAMEWORK_MAP[ln.curriculumFramework]
                      : null;
                    const secEntries =
                      tpl && ln.templateSections && Object.keys(ln.templateSections).length > 0
                        ? tpl.sections
                            .map((s) => ({
                              key: s.key,
                              label: s.label,
                              val: ln.templateSections?.[s.key] ?? '',
                            }))
                            .filter((x) => x.val.trim().length > 0)
                        : [];

                    return (
                      <div key={ln.id} className="p-4 space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">
                                Week {ln.weekNumber} · {ln.subject}: {ln.strand}
                              </span>
                              {ln.syllabusCode && (
                                <span className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-slate-700 dark:text-slate-200">
                                  {ln.syllabusCode}
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                              {ln.subStrand} · {tpl ? tpl.shortName : (ln.curriculum ?? 'GES')}
                              {ln.scheduledDate ? ` · Scheduled ${ln.scheduledDate}` : ''}
                              {ln.calendarEventTitle ? ` (${ln.calendarEventTitle})` : ''}
                            </div>
                          </div>

                          <span
                            className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase shrink-0 ${
                              ln.status === 'approved'
                                ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                : ln.status === 'revision_requested'
                                  ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                                  : 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                            }`}
                          >
                            {ln.status.replace('_', ' ')}
                          </span>
                        </div>
                        {ln.objectives && (
                          <div className="text-xs text-slate-700 dark:text-slate-200">
                            <strong>{tpl ? tpl.objectivesLabel.split('(')[0].trim() : 'Objectives'}:</strong>{' '}
                            {ln.objectives}
                          </div>
                        )}
                        {secEntries.length > 0 ? (
                          <div className="space-y-1.5 border-t border-slate-100 dark:border-slate-800 pt-2">
                            {secEntries.map((sec) => (
                              <div key={sec.key} className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                                <span className="font-semibold text-slate-800 dark:text-slate-100">{sec.label}: </span>
                                {sec.val}
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">{ln.content}</p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          <span>Author: {ln.authorName}</span>
                          {canReviewGovernance && ln.status !== 'approved' && (
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleReviewLessonNote(ln.id, 'approved')}
                                className="rounded border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300"
                              >
                                Approve Plan
                              </button>
                              <button
                                type="button"
                                onClick={() => handleReviewLessonNote(ln.id, 'revision_requested')}
                                className="rounded border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-2.5 py-1 text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                              >
                                Request Revision
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>

          {/* Distribute Homework & Online Submission Collection */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleCreateHomework} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Create &amp; Distribute Assignment</h2>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Assignment Title</label>
                <input
                  type="text"
                  required
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  placeholder={`e.g. ${activeSubject} Problem Set 3`}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={hwDueDate}
                    onChange={(e) => setHwDueDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Max Points</label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={hwMaxPoints}
                    onChange={(e) => setHwMaxPoints(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Submission Mode</label>
                <select
                  value={hwType}
                  onChange={(e) => setHwType(e.target.value as typeof hwType)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[38px]"
                >
                  <option value="online">Online Digital Upload</option>
                  <option value="practical">Workshop / Lab Practical</option>
                  <option value="in_class">In-Class Notebook</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Instructions</label>
                <textarea
                  required
                  rows={3}
                  value={hwInstructions}
                  onChange={(e) => setHwInstructions(e.target.value)}
                  placeholder="Clear task steps, rubric & submission guidance..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Publish Assignment to Class
              </button>
            </form>

            {/* Online Submission Collection Desk */}
            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Online Submission Collection &amp; Grading</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Inspect student uploads, record scores &amp; leave feedback</p>
                </div>
                <select
                  aria-label="Select homework assignment"
                  value={selectedHomeworkId}
                  onChange={(e) => setSelectedHomeworkId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold min-h-[38px]"
                >
                  {homeworkList.length === 0 ? (
                    <option value="">No assignments yet</option>
                  ) : (
                    homeworkList.map((hw) => (
                      <option key={hw.id} value={hw.id}>
                        {hw.title} · {hw.subject} (Due {hw.dueDate})
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {submissions.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    Select or create an assignment to collect and grade online learner submissions.
                  </div>
                ) : (
                  submissions.map((sub) => {
                    const draft = subGradeDrafts[sub.studentId] ?? {score: '', feedback: ''};
                    return (
                      <div key={sub.studentId} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-bold text-sm text-slate-900 dark:text-white">{sub.studentName}</span>
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{sub.studentCode}</span>
                              <span
                                className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase ${
                                  sub.status === 'graded'
                                    ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                    : sub.status === 'submitted'
                                      ? 'border-indigo-200 dark:border-blue-800/80 bg-indigo-50 dark:bg-blue-950/40 text-indigo-800 dark:text-blue-300'
                                      : sub.status === 'late'
                                        ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                                        : 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {sub.status}
                              </span>
                            </div>
                            {sub.note && (
                              <div className="text-xs text-slate-700 dark:text-slate-200 mt-1">
                                <strong>Learner note:</strong> {sub.note}
                              </div>
                            )}
                            {sub.attachmentUrl && (
                              <a
                                href={sub.attachmentUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-mono text-indigo-700 dark:text-blue-300 hover:underline mt-1"
                              >
                                <ExternalLink className="w-3 h-3" aria-hidden="true" />
                                {sub.attachmentUrl}
                              </a>
                            )}
                          </div>
                          {sub.submittedAt && (
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                              Submitted {sub.submittedAt.slice(0, 10)}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">Score:</span>
                            <input
                              type="number"
                              min={0}
                              max={sub.maxPoints}
                              step="0.5"
                              value={draft.score}
                              onChange={(e) =>
                                setSubGradeDrafts((prev) => ({
                                  ...prev,
                                  [sub.studentId]: {score: e.target.value, feedback: prev[sub.studentId]?.feedback ?? ''},
                                }))
                              }
                              className="w-20 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 text-xs font-mono tabular-nums"
                            />
                            <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">/ {sub.maxPoints}</span>
                          </div>
                          <input
                            type="text"
                            value={draft.feedback}
                            onChange={(e) =>
                              setSubGradeDrafts((prev) => ({
                                ...prev,
                                [sub.studentId]: {score: prev[sub.studentId]?.score ?? '', feedback: e.target.value},
                              }))
                            }
                            placeholder="Teacher marking feedback..."
                            className="flex-1 min-w-[180px] rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleGradeSubmission(sub)}
                            className="rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap"
                          >
                            Grade &amp; Save
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 4: DIRECT PARENT MESSAGING & EXTRACURRICULAR INVOLVEMENT
         ===================================================================== */}
      {activeTab === 'parents_clubs' && (
        <div className="space-y-6">
          {/* Direct Messaging with Parents */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33]">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Select Learner / Parent Thread</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">{activeOption?.className} Guardians</p>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-96 overflow-y-auto">
                {classStudents.map((stu) => {
                  const active = stu.id === msgStudentId;
                  return (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => setMsgStudentId(stu.id)}
                      style={
                        active
                          ? {backgroundColor: 'var(--brand-surface)', borderColor: 'var(--ui-accent-link)'}
                          : undefined
                      }
                      className={`w-full px-4 py-3 text-left transition-colors ${
                        active ? 'font-semibold' : 'hover:bg-slate-50 dark:bg-[#161F33]'
                      }`}
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        {stu.firstName} {stu.lastName}
                      </div>
                      <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 mt-0.5">
                        {stu.guardianName} · {stu.guardianPhone}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
                <div className="flex items-center gap-2">
                  <MessageSquare className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Direct Parent Conversation —{' '}
                    {(() => {
                      const st = classStudents.find((s) => s.id === msgStudentId);
                      return st ? `${st.firstName} ${st.lastName} (Guardian: ${st.guardianName})` : 'Learner';
                    })()}
                  </h2>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{parentMessages.length} msg(s)</span>
              </div>

              <div className="space-y-2.5 max-h-64 overflow-y-auto pr-1">
                {parentMessages.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No messages exchanged with this guardian yet. Start a direct thread below.
                  </div>
                ) : (
                  parentMessages.map((m) => {
                    const isTeacherMsg = m.senderId === user.id || m.senderRole !== 'parent';
                    return (
                      <div
                        key={m.id}
                        className={`rounded-lg border p-3 text-xs space-y-1 ${
                          isTeacherMsg
                            ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] ml-4'
                            : 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/70 dark:bg-emerald-950/40 mr-4'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">
                            {m.senderName} ({formatRoleLabel(m.senderRole)})
                          </span>
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                            {m.createdAt.slice(0, 16).replace('T', ' ')}
                          </span>
                        </div>
                        <div className="font-semibold text-slate-800 dark:text-slate-100">{m.subject}</div>
                        <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{m.body}</p>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendParentMessage} className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-2.5">
                <input
                  type="text"
                  required
                  value={msgSubject}
                  onChange={(e) => setMsgSubject(e.target.value)}
                  placeholder="Message subject (e.g. Progress update or home practice tip)..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                />
                <div className="flex flex-col sm:flex-row gap-2">
                  <textarea
                    required
                    rows={2}
                    value={msgBody}
                    onChange={(e) => setMsgBody(e.target.value)}
                    placeholder="Write directly to parent / guardian..."
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs"
                  />
                  <button
                    type="submit"
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[42px] whitespace-nowrap shrink-0 self-end"
                  >
                    <Send className="w-3.5 h-3.5" aria-hidden="true" />
                    Send to Parent
                  </button>
                </div>
              </form>
            </section>
          </div>

          {/* Extracurricular Involvement */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 self-start">
              <div className="flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Extracurricular Clubs &amp; Projects</h2>
              </div>

              <div className="space-y-2">
                {activities.map((act) => {
                  const active = act.id === selectedActivityId;
                  return (
                    <button
                      key={act.id}
                      type="button"
                      onClick={() => setSelectedActivityId(act.id)}
                      style={
                        active
                          ? {borderColor: 'var(--ui-accent-link)', backgroundColor: 'var(--brand-surface)'}
                          : undefined
                      }
                      className={`w-full rounded-lg border p-3 text-left text-xs transition-colors ${
                        active ? 'font-semibold' : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] hover:bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900 dark:text-white">{act.title}</span>
                        <span className="font-mono text-[10px] uppercase text-slate-600 dark:text-slate-300">{act.kind}</span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        Mentor: {act.mentorName} · {act.scheduleText} · {act.enrolledCount}/{act.capacity} enrolled
                      </div>
                    </button>
                  );
                })}
              </div>

              <form onSubmit={handleCreateActivity} className="border-t border-slate-200 dark:border-slate-800 pt-3.5 space-y-2.5">
                <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Launch New Club / Project</div>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="text"
                    required
                    value={actTitle}
                    onChange={(e) => setActTitle(e.target.value)}
                    placeholder="Club or project title..."
                    className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[36px]"
                  />
                  <select
                    value={actKind}
                    onChange={(e) => setActKind(e.target.value as ExtracurricularActivity['kind'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[36px]"
                  >
                    <option value="club">Club</option>
                    <option value="project">Academic Project</option>
                    <option value="sports">Sports</option>
                    <option value="competition">Competition</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={actCategory}
                    onChange={(e) => setActCategory(e.target.value)}
                    placeholder="Category"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[36px]"
                  />
                  <input
                    type="text"
                    required
                    value={actSchedule}
                    onChange={(e) => setActSchedule(e.target.value)}
                    placeholder="Schedule"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[36px]"
                  />
                  <input
                    type="text"
                    required
                    value={actLocation}
                    onChange={(e) => setActLocation(e.target.value)}
                    placeholder="Location"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[36px]"
                  />
                  <input
                    type="text"
                    required
                    value={actDesc}
                    onChange={(e) => setActDesc(e.target.value)}
                    placeholder="Activity focus and student goals..."
                    className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[36px]"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                >
                  Publish Club / Project
                </button>
              </form>
            </section>

            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Enrolled Student Mentorship Roster</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Assign student project roles and mentor milestone notes</p>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                  {selectedActivityRoster.length} learner(s)
                </span>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {selectedActivityRoster.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No learners signed up for this club/project yet. Parents &amp; students can sign up via Parent Hub.
                  </div>
                ) : (
                  selectedActivityRoster.map((item) => {
                    const draft = rosterDrafts[item.signupId] ?? {
                      projectRole: item.projectRole,
                      status: item.status,
                      milestone: item.teacherMilestoneNote,
                    };
                    return (
                      <div key={item.signupId} className="p-4 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <span className="font-bold text-sm text-slate-900 dark:text-white">{item.studentName}</span>
                            <span className="ml-2 font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                              {item.studentCode} · {item.className}
                            </span>
                          </div>
                          {item.guardianNote && (
                            <span className="text-[11px] text-slate-600 dark:text-slate-300">Guardian note: {item.guardianNote}</span>
                          )}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                          <input
                            type="text"
                            value={draft.projectRole}
                            onChange={(e) =>
                              setRosterDrafts((prev) => ({
                                ...prev,
                                [item.signupId]: {...draft, projectRole: e.target.value},
                              }))
                            }
                            placeholder="Project Role (e.g. Lead Coder)"
                            className="sm:col-span-4 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                          />
                          <input
                            type="text"
                            value={draft.milestone}
                            onChange={(e) =>
                              setRosterDrafts((prev) => ({
                                ...prev,
                                [item.signupId]: {...draft, milestone: e.target.value},
                              }))
                            }
                            placeholder="Mentor milestone note..."
                            className="sm:col-span-6 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveRosterMilestone(item)}
                            className="sm:col-span-2 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 5: DEPARTMENT AFFILIATION, CPD TRACKING (PRINCIPAL APPROVAL) & LEAVE REQUESTS
         ===================================================================== */}
      {activeTab === 'dept_cpd_leave' && (
        <div className="space-y-6">
          {/* Department Affiliation & Colleagues */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveDepartmentProfile}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start"
            >
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">My Department Affiliation</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Staff Code</label>
                  <input
                    type="text"
                    required
                    value={deptForm.staffCode}
                    onChange={(e) => setDeptForm((f) => ({...f, staffCode: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Office / Staffroom</label>
                  <input
                    type="text"
                    value={deptForm.officeRoom}
                    onChange={(e) => setDeptForm((f) => ({...f, officeRoom: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Department</label>
                  <input
                    type="text"
                    required
                    value={deptForm.department}
                    onChange={(e) => setDeptForm((f) => ({...f, department: e.target.value}))}
                    placeholder="e.g. Mathematics & Applied STEM"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Subject Specialization</label>
                  <input
                    type="text"
                    required
                    value={deptForm.specialization}
                    onChange={(e) => setDeptForm((f) => ({...f, specialization: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Qualification</label>
                  <input
                    type="text"
                    required
                    value={deptForm.qualification}
                    onChange={(e) => setDeptForm((f) => ({...f, qualification: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Homeroom Form Class</label>
                  <select
                    value={deptForm.homeroomClassId}
                    onChange={(e) => setDeptForm((f) => ({...f, homeroomClassId: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[38px]"
                  >
                    <option value="">None assigned</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.curriculum})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Professional Bio</label>
                  <textarea
                    rows={2}
                    value={deptForm.bio}
                    onChange={(e) => setDeptForm((f) => ({...f, bio: e.target.value}))}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Update Department Profile
              </button>
            </form>

            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Faculty &amp; Department Directory</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Teaching leadership and subject departments</p>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{colleagues.length} faculty</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#161F33] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">Educator</th>
                      <th className="px-4 py-2.5 font-semibold">Department &amp; Specialization</th>
                      <th className="px-4 py-2.5 font-semibold">Homeroom</th>
                      <th className="px-4 py-2.5 font-semibold">Room</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {colleagues.map((col) => (
                      <tr key={col.userId}>
                        <td className="px-4 py-2.5">
                          <div className="font-semibold text-slate-900 dark:text-white">{col.fullName}</div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{col.staffCode}</div>
                        </td>
                        <td className="px-4 py-2.5">
                          <div className="font-medium text-slate-900 dark:text-white">{col.department}</div>
                          <div className="text-[11px] text-slate-600 dark:text-slate-300">{col.specialization}</div>
                        </td>
                        <td className="px-4 py-2.5 text-slate-700 dark:text-slate-200">{col.homeroomClassName ?? 'Floating'}</td>
                        <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300">{col.officeRoom}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>

          {/* CPD Tracking (Optional, Principal Approval Required) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleLogCpd}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Award className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">CPD Portfolio (Optional)</h2>
                </div>
                <span className="rounded border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 px-2 py-0.5 text-[10px] font-mono font-semibold text-amber-900 dark:text-amber-200">
                  Principal Approval Required
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Log Ghana NTC workshops, curriculum clinics, or STEM/TVET certifications for Headteacher / Principal verification.
              </p>

              <div className="space-y-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Course / Workshop Title</label>
                  <input
                    type="text"
                    required
                    value={cpdTitle}
                    onChange={(e) => setCpdTitle(e.target.value)}
                    placeholder="e.g. NaCCA Differentiated Assessment Workshop"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Provider / Body</label>
                    <input
                      type="text"
                      required
                      value={cpdProvider}
                      onChange={(e) => setCpdProvider(e.target.value)}
                      placeholder="National Teaching Council"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Category</label>
                    <select
                      value={cpdCategory}
                      onChange={(e) => setCpdCategory(e.target.value as TeacherCpdCategory)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2 py-1.5 text-xs min-h-[38px]"
                    >
                      <option value="Curriculum & NaCCA">Curriculum &amp; NaCCA</option>
                      <option value="Pedagogy">Pedagogy</option>
                      <option value="Digital & ICT Literacy">Digital &amp; ICT Literacy</option>
                      <option value="STEM / TVET Practical">STEM / TVET Practical</option>
                      <option value="Assessment & Inclusion">Assessment &amp; Inclusion</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Credit Hours</label>
                    <input
                      type="number"
                      min={0.5}
                      max={120}
                      step="0.5"
                      required
                      value={cpdHours}
                      onChange={(e) => setCpdHours(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Completed Date</label>
                    <input
                      type="date"
                      required
                      value={cpdDate}
                      onChange={(e) => setCpdDate(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Certificate Ref (Optional)</label>
                  <input
                    type="text"
                    value={cpdCertRef}
                    onChange={(e) => setCpdCertRef(e.target.value)}
                    placeholder="NTC-2026-..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Classroom Application Notes</label>
                  <textarea
                    rows={2}
                    value={cpdNotes}
                    onChange={(e) => setCpdNotes(e.target.value)}
                    placeholder="Summary of training evidence..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Submit CPD for Principal Approval
              </button>
            </form>

            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">CPD Approval &amp; Credit Ledger</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Total Approved: <strong className="font-mono">{approvedCpdHours} credit hour(s)</strong>
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{cpdList.length} entry(s)</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {cpdList.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No CPD training logged yet.</div>
                ) : (
                  cpdList.map((c) => (
                    <div key={c.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="font-bold text-sm text-slate-900 dark:text-white">{c.title}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                            {c.teacherName ? `${c.teacherName} · ` : ''}
                            {c.provider} · {c.category} ·{' '}
                            <span className="font-mono font-semibold text-slate-900 dark:text-white">{c.creditHours}h</span> ·{' '}
                            {c.completedDate}
                          </div>
                        </div>
                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase shrink-0 ${
                            c.status === 'approved'
                              ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : c.status === 'revision_requested'
                                ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                                : 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {c.status.replace('_', ' ')}
                        </span>
                      </div>
                      {c.evidenceNotes && <p className="text-xs text-slate-600 dark:text-slate-300">{c.evidenceNotes}</p>}
                      {c.reviewedBy && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          Reviewed by {c.reviewedBy}: {c.reviewNote}
                        </div>
                      )}
                      {canReviewGovernance && c.status === 'pending_approval' && (
                        <div className="flex items-center gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => handleReviewCpd(c.id, 'approved')}
                            className="rounded border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
                          >
                            Approve CPD
                          </button>
                          <button
                            type="button"
                            onClick={() => handleReviewCpd(c.id, 'revision_requested')}
                            className="rounded border border-red-200 dark:border-red-800/80 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400"
                          >
                            Request Revision
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Leave Request Submission & Live Tracker */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSubmitLeave}
              className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start"
            >
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Apply for Leave</h2>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Leave Type</label>
                  <select
                    value={leaveType}
                    onChange={(e) => setLeaveType(e.target.value as TeacherLeaveType)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[38px]"
                  >
                    <option value="Annual Leave">Annual Leave</option>
                    <option value="Sick / Medical">Sick / Medical</option>
                    <option value="Study / Exam Leave">Study / Exam Leave</option>
                    <option value="Official Duty">Official Duty</option>
                    <option value="Maternity / Paternity">Maternity / Paternity</option>
                    <option value="Compassionate">Compassionate</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Start Date</label>
                  <input
                    type="date"
                    required
                    value={leaveStart}
                    onChange={(e) => setLeaveStart(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">End Date</label>
                  <input
                    type="date"
                    required
                    value={leaveEnd}
                    onChange={(e) => setLeaveEnd(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Cover Teacher Arranged</label>
                  <input
                    type="text"
                    value={leaveCover}
                    onChange={(e) => setLeaveCover(e.target.value)}
                    placeholder="Colleague covering your periods..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Reason</label>
                  <textarea
                    required
                    rows={2}
                    value={leaveReason}
                    onChange={(e) => setLeaveReason(e.target.value)}
                    placeholder="Explain reason for leave request..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Lesson Handover Notes</label>
                  <input
                    type="text"
                    value={leaveHandover}
                    onChange={(e) => setLeaveHandover(e.target.value)}
                    placeholder="Lesson notes & worksheets left for cover teacher..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
              >
                Submit Leave Application
              </button>
            </form>

            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Leave Requests &amp; Approval Status</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Track Head / Principal &amp; Administration decisions live</p>
                </div>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{leaveList.length} request(s)</span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {leaveList.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No leave requests submitted yet.</div>
                ) : (
                  leaveList.map((lr) => (
                    <div key={lr.id} className="p-4 space-y-2">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-bold text-sm text-slate-900 dark:text-white">{lr.leaveType}</span>
                            {lr.teacherName && lr.teacherUserId !== user.id && (
                              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">({lr.teacherName})</span>
                            )}
                            <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                              {lr.startDate} → {lr.endDate} ({lr.daysCount}d)
                            </span>
                          </div>
                          <p className="text-xs text-slate-700 dark:text-slate-200 mt-1">{lr.reason}</p>
                          {(lr.coverTeacherName || lr.handoverNotes) && (
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 mt-1">
                              {lr.coverTeacherName ? `Cover: ${lr.coverTeacherName}` : ''}
                              {lr.handoverNotes ? ` · Handover: ${lr.handoverNotes}` : ''}
                            </div>
                          )}
                        </div>

                        <span
                          className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase shrink-0 ${
                            lr.status === 'approved'
                              ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                              : lr.status === 'rejected'
                                ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                                : lr.status === 'cancelled'
                                  ? 'border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                  : 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {lr.status.replace('_', ' ')}
                        </span>
                      </div>

                      {lr.reviewedBy && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          Decision by {lr.reviewedBy}: {lr.reviewNote || 'Processed'}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {lr.status === 'pending_principal' && lr.teacherUserId === user.id && (
                          <button
                            type="button"
                            onClick={() => handleCancelLeave(lr.id)}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33]"
                          >
                            Cancel Pending Request
                          </button>
                        )}
                        {canDecideLeave && lr.status === 'pending_principal' && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleDecideLeave(lr.id, 'approved')}
                              className="rounded border border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300"
                            >
                              Approve Leave
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDecideLeave(lr.id, 'rejected')}
                              className="rounded border border-red-200 dark:border-red-800/80 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-red-700 dark:text-red-400"
                            >
                              Decline
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* =====================================================================
          TAB 6: OWN PAYSLIPS & SALARY HISTORY (STRICTLY SCOPED TO CALLER)
         ===================================================================== */}
      {activeTab === 'payslips' && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2 text-xs font-mono text-emerald-800 dark:text-emerald-300 font-semibold">
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  <span>CONFIDENTIAL PERSONAL PAYROLL RECORD</span>
                </div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white mt-1">
                  My Salary Profile &amp; Monthly Payslips — {user.fullName}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Scoped strictly to your authenticated staff account. Includes SSNIT (5.5% EE / 13% ER), Tier 3, PAYE &amp; Insurance breakdown.
                </p>
              </div>
              {payslipSummary?.profile && (
                <div className="text-right font-mono text-xs">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Disbursement Channel</div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {payslipSummary.profile.paymentChannel} · {payslipSummary.profile.accountRef}
                  </div>
                </div>
              )}
            </div>

            {!payslipSummary?.profile ? (
              <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No personal payroll profile is linked to your account yet. Contact Accounts / Bursary.
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Base Salary</div>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatGhs(payslipSummary.profile.baseSalaryGhs)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Allowances</div>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatGhs(payslipSummary.profile.allowancesGhs)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">SSNIT EE (5.5%)</div>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    -{formatGhs(payslipSummary.profile.ssnitEmployeeGhs)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Tier 3 + Insurance</div>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    -{formatGhs(payslipSummary.profile.tier3PensionGhs + payslipSummary.profile.insuranceDeductionGhs)}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">GRA PAYE Tax</div>
                  <div className="text-sm font-bold font-mono text-slate-900 dark:text-white tabular-nums mt-0.5">
                    -{formatGhs(payslipSummary.profile.payeTaxGhs)}
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 p-3">
                  <div className="text-emerald-800 dark:text-emerald-300 font-semibold">Monthly Net Pay</div>
                  <div className="text-sm font-bold font-mono text-emerald-950 dark:text-emerald-200 tabular-nums mt-0.5">
                    {formatGhs(payslipSummary.profile.netSalaryGhs)}
                  </div>
                </div>
              </div>
            )}
          </div>

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">My Monthly Payslip History</h3>
                <p className="text-xs text-slate-600 dark:text-slate-300">Download official signed PDF payslips on demand</p>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                {payslipSummary?.history.length ?? 0} cycle(s)
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#161F33] border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Pay Period</th>
                    <th className="px-4 py-2.5 font-semibold">Approval Stage</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Gross (GHS)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total Deductions</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Net Pay (GHS)</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Payslip PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {!payslipSummary || payslipSummary.history.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        No payroll cycles processed for your staff profile yet.
                      </td>
                    </tr>
                  ) : (
                    payslipSummary.history.map((h) => {
                      const gross = h.item.baseSalaryGhs + h.item.allowancesGhs;
                      return (
                        <tr key={h.runId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#161F33]">
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white">{h.monthLabel}</div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">{h.payPeriod}</div>
                          </td>
                          <td className="px-4 py-3">
                            <span
                              className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold uppercase ${
                                h.runStatus === 'paid'
                                  ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                  : 'border-indigo-200 dark:border-blue-800/80 bg-indigo-50 dark:bg-blue-950/40 text-indigo-800 dark:text-blue-300'
                              }`}
                            >
                              {h.runStatus.replace(/_/g, ' ')}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{gross.toFixed(2)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-red-700 dark:text-red-400">
                            -{h.item.deductionsGhs.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                            {h.item.netSalaryGhs.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              onClick={() =>
                                downloadTeacherPayslipPdf({
                                  school,
                                  staffName: user.fullName,
                                  staffEmail: user.email,
                                  monthLabel: h.monthLabel,
                                  payPeriod: h.payPeriod,
                                  runStatus: h.runStatus,
                                  paidAt: h.paidAt,
                                  item: h.item,
                                })
                              }
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap"
                            >
                              <Download className="w-3.5 h-3.5" aria-hidden="true" />
                              Payslip PDF
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
