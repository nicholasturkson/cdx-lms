import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Award,
  Bell,
  BellRing,
  BookOpen,
  CalendarCheck2,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  FileCheck2,
  FileDown,
  FileSignature,
  FileText,
  GraduationCap,
  Landmark,
  Lock,
  Mail,
  MapPin,
  Megaphone,
  MessageSquare,
  Phone,
  Radio,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trophy,
  UserCheck,
  Users,
  Video,
} from 'lucide-react';
import {
  formatConferenceProviderLabel,
  formatRoleLabel,
  formatSchoolLevel,
  sanitizeSafeExternalConferenceUrl,
  type ActivityKind,
  type AttendanceRecord,
  type AuthUser,
  type BehaviorNote,
  type CalendarEventType,
  type ConferenceMeetingMode,
  type ConferenceRoomSummary,
  type ConferenceSlot,
  type DownloadableDocumentItem,
  type ExtracurricularActivity,
  type FeeInvoice,
  type FeeStructure,
  type GradeRecord,
  type MomoProvider,
  type MomoTransaction,
  type NotificationDigestMode,
  type ParentAlertItem,
  type ParentAlertPreferences,
  type ParentCohortData,
  type ParentHomeworkItem,
  type ParentMessage,
  type ParentProgressTrendsData,
  type ParentTeacherContact,
  type PermissionSlipItem,
  type School,
  type SchoolAnnouncement,
  type SchoolCalendarEvent,
  type Student,
  type StudentRestriction,
  type TimetableSlot,
} from '../../shared/types';
import {apiJson, subscribeSchoolEvents} from '../lib/api';
import {
  type ReportCardPayload,
  downloadCertificatePdf,
  downloadFeeReceiptPdf,
  downloadReportCardPdf,
  downloadTranscriptPdf,
} from '../lib/pdfReportCard';
import {CurriculumBadge} from '../components/CurriculumBadge';
import {LiveConferenceRoom} from '../components/LiveConferenceRoom';
import {ProgressTrendChart} from '../components/ProgressTrendChart';

type HubSection =
  | 'overview'
  | 'live_classes'
  | 'grades'
  | 'attendance'
  | 'homework'
  | 'activities'
  | 'conferences'
  | 'slips'
  | 'documents'
  | 'messages'
  | 'fees'
  | 'alerts'
  | 'school_life';

type LegacySection = HubSection | 'cohort' | 'calendar' | 'newsletters';
type SchoolLifeTab = 'cohort' | 'calendar' | 'newsletters';

const HUB_SECTIONS: Array<{
  id: HubSection;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'overview', label: 'Overview', icon: Sparkles},
  {id: 'live_classes', label: 'Live Classes', icon: Video},
  {id: 'grades', label: 'Grades & Trends', icon: GraduationCap},
  {id: 'attendance', label: 'Attendance', icon: UserCheck},
  {id: 'homework', label: 'Homework', icon: ClipboardList},
  {id: 'activities', label: 'Clubs & Projects', icon: Trophy},
  {id: 'conferences', label: 'Conferences', icon: CalendarCheck2},
  {id: 'slips', label: 'Permission Slips', icon: FileSignature},
  {id: 'documents', label: 'Documents', icon: FileCheck2},
  {id: 'messages', label: 'Messages', icon: MessageSquare},
  {id: 'fees', label: 'Fees & MoMo', icon: CreditCard},
  {id: 'alerts', label: 'Alerts & Digest', icon: BellRing},
  {id: 'school_life', label: 'Cohort & Calendar', icon: CalendarDays},
];

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const DIGEST_TIMES = ['07:00', '12:30', '16:30', '18:30', '20:00'];
const DIGEST_DAYS = ['Monday', 'Wednesday', 'Friday', 'Saturday', 'Sunday'];
const ROLE_OPTIONS = ['Participant', 'Team Lead', 'Researcher', 'Presenter', 'Captain', 'Secretary'];

function resolveInitialNav(initial?: LegacySection): {section: HubSection; schoolLifeTab: SchoolLifeTab} {
  if (initial === 'cohort') return {section: 'school_life', schoolLifeTab: 'cohort'};
  if (initial === 'calendar') return {section: 'school_life', schoolLifeTab: 'calendar'};
  if (initial === 'newsletters') return {section: 'school_life', schoolLifeTab: 'newsletters'};
  return {section: initial ?? 'overview', schoolLifeTab: 'cohort'};
}

export const ParentHubView: React.FC<{
  user: AuthUser;
  school: School;
  restrictions?: StudentRestriction[];
  initialSection?: LegacySection;
}> = ({user, school, restrictions = [], initialSection = 'overview'}) => {
  const initialNav = resolveInitialNav(initialSection);
  const [section, setSection] = useState<HubSection>(initialNav.section);
  const [schoolLifeTab, setSchoolLifeTab] = useState<SchoolLifeTab>(initialNav.schoolLifeTab);

  const [children, setChildren] = useState<Student[]>([]);
  const [selectedChildId, setSelectedChildId] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [childLoading, setChildLoading] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Existing v1 states
  const [grades, setGrades] = useState<GradeRecord[]>([]);
  const [termFilter, setTermFilter] = useState<string>('ALL');
  const [subjectSearch, setSubjectSearch] = useState('');
  const [reportCard, setReportCard] = useState<ReportCardPayload | null>(null);

  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [attSummary, setAttSummary] = useState({
    totalDays: 0,
    presentDays: 0,
    lateDays: 0,
    absentDays: 0,
    excusedDays: 0,
    attendanceRate: 100,
  });
  const [attFilter, setAttFilter] = useState<'all' | 'alerts' | 'present'>('all');

  const [homework, setHomework] = useState<ParentHomeworkItem[]>([]);
  const [hwFilter, setHwFilter] = useState<'all' | 'due' | 'late' | 'submitted'>('all');
  const [hwNoteById, setHwNoteById] = useState<Record<string, string>>({});
  const [submittingHwId, setSubmittingHwId] = useState<string | null>(null);

  const [cohort, setCohort] = useState<ParentCohortData | null>(null);
  const [classmateSearch, setClassmateSearch] = useState('');

  const [teachers, setTeachers] = useState<ParentTeacherContact[]>([]);
  const [messages, setMessages] = useState<ParentMessage[]>([]);
  const [msgTeacherId, setMsgTeacherId] = useState('');
  const [msgSubject, setMsgSubject] = useState('');
  const [msgBody, setMsgBody] = useState('');
  const [sendingMsg, setSendingMsg] = useState(false);

  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [feeStructure, setFeeStructure] = useState<FeeStructure | null>(null);
  const [payments, setPayments] = useState<MomoTransaction[]>([]);
  const [payProvider, setPayProvider] = useState<MomoProvider>('MTN MoMo');
  const [payPhone, setPayPhone] = useState(user.phone || '0244001122');
  const [payBankRef, setPayBankRef] = useState('');
  const [payAmount, setPayAmount] = useState('500');
  const [payingMomo, setPayingMomo] = useState(false);
  const [copiedAccountField, setCopiedAccountField] = useState<string | null>(null);

  const [alertPrefs, setAlertPrefs] = useState<ParentAlertPreferences | null>(null);
  const [alerts, setAlerts] = useState<ParentAlertItem[]>([]);
  const [behaviorNotes, setBehaviorNotes] = useState<BehaviorNote[]>([]);
  const [savingPrefs, setSavingPrefs] = useState(false);

  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<SchoolCalendarEvent[]>([]);
  const [calendarFilter, setCalendarFilter] = useState<'all' | CalendarEventType>('all');

  const [announcements, setAnnouncements] = useState<SchoolAnnouncement[]>([]);
  const [annFilter, setAnnFilter] = useState<'all' | SchoolAnnouncement['category']>('all');
  const [annSearch, setAnnSearch] = useState('');

  // New v2 feature states
  const [progressTrends, setProgressTrends] = useState<ParentProgressTrendsData | null>(null);

  const [activities, setActivities] = useState<ExtracurricularActivity[]>([]);
  const [activityFilter, setActivityFilter] = useState<'all' | ActivityKind>('all');
  const [activitySearch, setActivitySearch] = useState('');
  const [activityRoleById, setActivityRoleById] = useState<Record<string, string>>({});
  const [activityNoteById, setActivityNoteById] = useState<Record<string, string>>({});
  const [savingActivityId, setSavingActivityId] = useState<string | null>(null);

  const [conferences, setConferences] = useState<ConferenceSlot[]>([]);
  const [confTeacherFilter, setConfTeacherFilter] = useState<string>('ALL');
  const [confModeById, setConfModeById] = useState<Record<string, ConferenceMeetingMode>>({});
  const [confAgendaById, setConfAgendaById] = useState<Record<string, string>>({});
  const [bookingSlotId, setBookingSlotId] = useState<string | null>(null);

  const [permissionSlips, setPermissionSlips] = useState<PermissionSlipItem[]>([]);
  const [slipFilter, setSlipFilter] = useState<'all' | 'pending' | 'responded'>('all');
  const [expandedSlipId, setExpandedSlipId] = useState<string | null>(null);
  const [slipSigById, setSlipSigById] = useState<Record<string, string>>({});
  const [slipPhoneById, setSlipPhoneById] = useState<Record<string, string>>({});
  const [slipMedById, setSlipMedById] = useState<Record<string, string>>({});
  const [savingSlipId, setSavingSlipId] = useState<string | null>(null);

  const [documents, setDocuments] = useState<DownloadableDocumentItem[]>([]);
  const [downloadingDocId, setDownloadingDocId] = useState<string | null>(null);

  const [liveRooms, setLiveRooms] = useState<ConferenceRoomSummary[]>([]);
  const [activeConferenceRoom, setActiveConferenceRoom] = useState<ConferenceRoomSummary | null>(null);

  useEffect(() => {
    setLoading(true);
    apiJson<Student[]>('/api/students', {schoolId: school.id, cacheKey: 'parent_children'})
      .then((res) => {
        setChildren(res.data);
        setSelectedChildId((prev) => (prev && res.data.some((s) => s.id === prev) ? prev : res.data[0]?.id ?? ''));
      })
      .catch((err) => {
        setErrorMsg(err instanceof Error ? err.message : 'Unable to load enrolled children');
      })
      .finally(() => setLoading(false));
  }, [school.id]);

  const activeChild = useMemo(
    () => children.find((c) => c.id === selectedChildId) ?? children[0] ?? null,
    [children, selectedChildId],
  );

  const activeRestrictions = useMemo(
    () => (activeChild ? restrictions.filter((r) => r.isActive && r.studentId === activeChild.id) : []),
    [restrictions, activeChild],
  );

  const loadChildHubData = useCallback(
    async (child: Student) => {
      setErrorMsg('');
      setChildLoading(true);
      try {
        const [
          gradesRes,
          reportRes,
          attRes,
          hwRes,
          cohortRes,
          teachersRes,
          msgsRes,
          payRes,
          alertsRes,
          ttRes,
          calRes,
          annRes,
          trendsRes,
          actRes,
          confRes,
          slipsRes,
          docsRes,
        ] = await Promise.all([
          apiJson<GradeRecord[]>(`/api/grades?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_grades:${child.id}`,
          }).catch(() => ({data: [] as GradeRecord[]})),
          apiJson<ReportCardPayload>(`/api/report-cards/${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `report_card:${child.id}`,
          }).catch(() => ({data: null as ReportCardPayload | null})),
          apiJson<{records: AttendanceRecord[]; summary: typeof attSummary}>(
            `/api/parent/attendance?studentId=${encodeURIComponent(child.id)}`,
            {schoolId: school.id, cacheKey: `parent_att:${child.id}`},
          ).catch(() => ({
            data: {
              records: [] as AttendanceRecord[],
              summary: {totalDays: 0, presentDays: 0, lateDays: 0, absentDays: 0, excusedDays: 0, attendanceRate: 100},
            },
          })),
          apiJson<ParentHomeworkItem[]>(`/api/parent/homework?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_hw:${child.id}`,
          }).catch(() => ({data: [] as ParentHomeworkItem[]})),
          apiJson<ParentCohortData>(`/api/parent/cohort?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_cohort:${child.id}`,
          }).catch(() => ({data: null as ParentCohortData | null})),
          apiJson<ParentTeacherContact[]>(`/api/parent/teachers?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_teachers:${child.id}`,
          }).catch(() => ({data: [] as ParentTeacherContact[]})),
          apiJson<ParentMessage[]>(`/api/parent/messages?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_msgs:${child.id}`,
          }).catch(() => ({data: [] as ParentMessage[]})),
          apiJson<{invoices: FeeInvoice[]; feeStructure: FeeStructure | null; transactions: MomoTransaction[]}>(
            `/api/parent/payments?studentId=${encodeURIComponent(child.id)}`,
            {schoolId: school.id, cacheKey: `parent_pay:${child.id}`},
          ).catch(() => ({data: {invoices: [], feeStructure: null, transactions: []}})),
          apiJson<{preferences: ParentAlertPreferences; alerts: ParentAlertItem[]; behaviorNotes: BehaviorNote[]}>(
            `/api/parent/alerts?studentId=${encodeURIComponent(child.id)}`,
            {schoolId: school.id, cacheKey: `parent_alerts:${child.id}`},
          ).catch(() => ({data: {preferences: null as unknown as ParentAlertPreferences, alerts: [], behaviorNotes: []}})),
          apiJson<TimetableSlot[]>(`/api/p2/timetable?classId=${encodeURIComponent(child.classId)}`, {
            schoolId: school.id,
            cacheKey: `p2_timetable:${child.classId}`,
          }).catch(() => ({data: [] as TimetableSlot[]})),
          apiJson<SchoolCalendarEvent[]>('/api/calendar', {
            schoolId: school.id,
            cacheKey: 'school_calendar',
          }).catch(() => ({data: [] as SchoolCalendarEvent[]})),
          apiJson<SchoolAnnouncement[]>('/api/announcements', {
            schoolId: school.id,
            cacheKey: 'school_announcements',
          }).catch(() => ({data: [] as SchoolAnnouncement[]})),
          apiJson<ParentProgressTrendsData>(`/api/parent/progress-trends?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_trends:${child.id}`,
          }).catch(() => ({data: null as ParentProgressTrendsData | null})),
          apiJson<ExtracurricularActivity[]>(`/api/parent/activities?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_activities:${child.id}`,
          }).catch(() => ({data: [] as ExtracurricularActivity[]})),
          apiJson<ConferenceSlot[]>(`/api/parent/conferences?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_conferences:${child.id}`,
          }).catch(() => ({data: [] as ConferenceSlot[]})),
          apiJson<PermissionSlipItem[]>(`/api/parent/permission-slips?studentId=${encodeURIComponent(child.id)}`, {
            schoolId: school.id,
            cacheKey: `parent_slips:${child.id}`,
          }).catch(() => ({data: [] as PermissionSlipItem[]})),
          apiJson<{documents: DownloadableDocumentItem[]}>(
            `/api/parent/documents?studentId=${encodeURIComponent(child.id)}`,
            {schoolId: school.id, cacheKey: `parent_docs:${child.id}`},
          ).catch(() => ({data: {documents: [] as DownloadableDocumentItem[]}})),
          apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id}).catch(() => ({
            data: [] as ConferenceRoomSummary[],
          })),
        ]);

        setGrades(gradesRes.data);
        setReportCard(reportRes.data);
        setAttendance(attRes.data.records);
        setAttSummary(attRes.data.summary);
        setHomework(hwRes.data);
        setCohort(cohortRes.data);
        setTeachers(teachersRes.data);
        if (teachersRes.data.length > 0) {
          const homeroom = teachersRes.data.find((t) => t.isHomeroom) ?? teachersRes.data[0];
          setMsgTeacherId((prev) => (prev && teachersRes.data.some((t) => t.id === prev) ? prev : homeroom.id));
        }
        setMessages(msgsRes.data);
        setInvoices(payRes.data.invoices);
        setFeeStructure(payRes.data.feeStructure);
        setPayments(payRes.data.transactions);
        const firstDue = payRes.data.invoices.find((i) => i.balanceGhs > 0);
        setPayAmount(firstDue ? String(firstDue.balanceGhs) : '100');
        setAlertPrefs(alertsRes.data.preferences ?? null);
        setAlerts(alertsRes.data.alerts);
        setBehaviorNotes(alertsRes.data.behaviorNotes);
        setTimetable(ttRes.data);
        setCalendarEvents(calRes.data);
        setAnnouncements(annRes.data);

        setProgressTrends(trendsRes.data);
        setActivities(actRes.data);
        const roleDefaults: Record<string, string> = {};
        const noteDefaults: Record<string, string> = {};
        for (const a of actRes.data) {
          roleDefaults[a.id] = a.projectRole || 'Participant';
          noteDefaults[a.id] = a.guardianNote || '';
        }
        setActivityRoleById(roleDefaults);
        setActivityNoteById(noteDefaults);

        setConferences(confRes.data);
        setPermissionSlips(slipsRes.data);
        const sigDefaults: Record<string, string> = {};
        const phoneDefaults: Record<string, string> = {};
        const medDefaults: Record<string, string> = {};
        for (const sl of slipsRes.data) {
          sigDefaults[sl.id] = sl.guardianSignature || user.fullName;
          phoneDefaults[sl.id] = sl.emergencyPhone || user.phone || child.guardianPhone || '';
          medDefaults[sl.id] = sl.medicalNotes || '';
        }
        setSlipSigById(sigDefaults);
        setSlipPhoneById(phoneDefaults);
        setSlipMedById(medDefaults);

        setDocuments(docsRes.data.documents ?? []);
        const roomsRes = await apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id}).catch(() => ({
          data: [] as ConferenceRoomSummary[],
        }));
        setLiveRooms(roomsRes.data);
      } finally {
        setChildLoading(false);
      }
    },
    [school.id, user.fullName, user.phone],
  );

  useEffect(() => {
    if (!activeChild) return;
    loadChildHubData(activeChild).catch(() => {});
  }, [activeChild, loadChildHubData]);

  useEffect(() => {
    if (!activeChild) return;
    return subscribeSchoolEvents((eventName) => {
      if (eventName === 'conference_live' || eventName === 'conference_ended') {
        apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id})
          .then(({data}) => setLiveRooms(data))
          .catch(() => {});
      }
    });
  }, [activeChild, school.id]);

  // Derived values
  const availableTermOptions = useMemo(() => {
    const map = new Map<string, {term: string; academicYear: string; label: string}>();
    for (const g of grades) {
      const key = `${g.academicYear}::${g.term}`;
      if (!map.has(key)) {
        map.set(key, {term: g.term, academicYear: g.academicYear, label: `${g.academicYear} · ${g.term}`});
      }
    }
    return Array.from(map.entries()).map(([key, v]) => ({key, ...v}));
  }, [grades]);

  const filteredGrades = useMemo(() => {
    const q = subjectSearch.trim().toLowerCase();
    return grades.filter((g) => {
      if (termFilter !== 'ALL' && `${g.academicYear}::${g.term}` !== termFilter) return false;
      if (q && !g.subject.toLowerCase().includes(q) && !g.teacherRemark.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [grades, termFilter, subjectSearch]);

  const activeTermGrades = useMemo(
    () => grades.filter((g) => g.term === school.activeTerm && g.academicYear === school.academicYear),
    [grades, school.activeTerm, school.academicYear],
  );

  const averageGradeScore = useMemo(() => {
    const pool = termFilter === 'ALL' && activeTermGrades.length > 0 ? activeTermGrades : filteredGrades;
    if (pool.length === 0) return progressTrends?.latestAverage ?? 0;
    const sum = pool.reduce((acc, g) => acc + g.totalScore, 0);
    return Math.round((sum / pool.length) * 10) / 10;
  }, [termFilter, activeTermGrades, filteredGrades, progressTrends?.latestAverage]);

  const attendanceAlerts = useMemo(
    () => attendance.filter((a) => a.status === 'absent' || a.status === 'late'),
    [attendance],
  );

  const filteredAttendance = useMemo(() => {
    if (attFilter === 'alerts') return attendanceAlerts;
    if (attFilter === 'present') return attendance.filter((a) => a.status === 'present' || a.status === 'excused');
    return attendance;
  }, [attendance, attendanceAlerts, attFilter]);

  const homeworkCounts = useMemo(
    () => ({
      due: homework.filter((h) => h.submissionStatus === 'due').length,
      late: homework.filter((h) => h.submissionStatus === 'late').length,
      submitted: homework.filter((h) => h.submissionStatus === 'submitted' || h.submissionStatus === 'graded').length,
    }),
    [homework],
  );

  const filteredHomework = useMemo(() => {
    if (hwFilter === 'all') return homework;
    if (hwFilter === 'submitted') {
      return homework.filter((h) => h.submissionStatus === 'submitted' || h.submissionStatus === 'graded');
    }
    return homework.filter((h) => h.submissionStatus === hwFilter);
  }, [homework, hwFilter]);

  const enrolledActivities = useMemo(
    () => activities.filter((a) => a.signupStatus === 'enrolled' || a.signupStatus === 'waitlisted'),
    [activities],
  );

  const filteredActivities = useMemo(() => {
    const q = activitySearch.trim().toLowerCase();
    return activities.filter((a) => {
      if (activityFilter !== 'all' && a.kind !== activityFilter) return false;
      if (
        q &&
        !a.title.toLowerCase().includes(q) &&
        !a.category.toLowerCase().includes(q) &&
        !a.mentorName.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [activities, activityFilter, activitySearch]);

  const bookedConferences = useMemo(
    () => conferences.filter((c) => c.status === 'booked'),
    [conferences],
  );

  const availableConferences = useMemo(
    () =>
      conferences.filter(
        (c) => c.status === 'available' && (confTeacherFilter === 'ALL' || c.teacherUserId === confTeacherFilter),
      ),
    [conferences, confTeacherFilter],
  );

  const conferenceTeachers = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of conferences) {
      map.set(c.teacherUserId, c.teacherName);
    }
    return Array.from(map.entries()).map(([id, name]) => ({id, name}));
  }, [conferences]);

  const pendingSlips = useMemo(
    () => permissionSlips.filter((s) => s.responseStatus === 'pending'),
    [permissionSlips],
  );

  const filteredSlips = useMemo(() => {
    if (slipFilter === 'pending') return pendingSlips;
    if (slipFilter === 'responded') return permissionSlips.filter((s) => s.responseStatus !== 'pending');
    return permissionSlips;
  }, [permissionSlips, pendingSlips, slipFilter]);

  const primaryInvoice = invoices[0] ?? null;
  const activeAlerts = useMemo(() => alerts.filter((a) => a.enabled), [alerts]);

  // Handlers
  const handleMarkHomeworkSubmitted = async (homeworkId: string) => {
    if (!activeChild) return;
    setSubmittingHwId(homeworkId);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(`/api/parent/homework/${homeworkId}/submit`, {
        method: 'POST',
        body: {
          studentId: activeChild.id,
          note: hwNoteById[homeworkId] ?? 'Completed and reviewed at home.',
        },
      });
      setStatusMsg('Homework marked as submitted.');
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit homework status');
    } finally {
      setSubmittingHwId(null);
    }
  };

  const handleActivitySignup = async (activity: ExtracurricularActivity) => {
    if (!activeChild) return;
    setSavingActivityId(activity.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const res = await apiJson<{ok: boolean; status: string}>(
        `/api/parent/activities/${encodeURIComponent(activity.id)}/signup`,
        {
          method: 'POST',
          body: {
            studentId: activeChild.id,
            projectRole: activityRoleById[activity.id] || 'Participant',
            guardianNote: activityNoteById[activity.id] || '',
          },
        },
      );
      setStatusMsg(
        res.data.status === 'waitlisted'
          ? `${activeChild.firstName} added to the waitlist for ${activity.title}.`
          : `${activeChild.firstName} registered for ${activity.title} (${activityRoleById[activity.id] || 'Participant'}).`,
      );
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to complete sign-up');
    } finally {
      setSavingActivityId(null);
    }
  };

  const handleActivityWithdraw = async (activity: ExtracurricularActivity) => {
    if (!activeChild) return;
    setSavingActivityId(activity.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(
        `/api/parent/activities/${encodeURIComponent(activity.id)}/signup?studentId=${encodeURIComponent(activeChild.id)}`,
        {method: 'DELETE'},
      );
      setStatusMsg(`Withdrew ${activeChild.firstName} from ${activity.title}.`);
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to withdraw from activity');
    } finally {
      setSavingActivityId(null);
    }
  };

  const handleBookConference = async (slot: ConferenceSlot) => {
    if (!activeChild) return;
    setBookingSlotId(slot.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(`/api/parent/conferences/${encodeURIComponent(slot.id)}/book`, {
        method: 'POST',
        body: {
          studentId: activeChild.id,
          meetingMode: confModeById[slot.id] ?? slot.meetingMode,
          agendaNote: confAgendaById[slot.id] ?? `Review ${activeChild.firstName}'s academic progress`,
        },
      });
      setStatusMsg(`Booked conference with ${slot.teacherName} on ${slot.slotDate} at ${slot.startTime}.`);
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to book conference slot');
    } finally {
      setBookingSlotId(null);
    }
  };

  const handleCancelConference = async (slot: ConferenceSlot) => {
    if (!activeChild) return;
    setBookingSlotId(slot.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(`/api/parent/conferences/${encodeURIComponent(slot.id)}/cancel`, {
        method: 'POST',
      });
      setStatusMsg(`Cancelled conference on ${slot.slotDate} (${slot.startTime}). You can book another open slot anytime.`);
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to cancel conference booking');
    } finally {
      setBookingSlotId(null);
    }
  };

  const handleRespondPermissionSlip = async (slip: PermissionSlipItem, status: 'approved' | 'declined') => {
    if (!activeChild) return;
    const sig = (slipSigById[slip.id] ?? '').trim();
    if (sig.length < 2) {
      setErrorMsg('Please type your full guardian signature before submitting consent.');
      return;
    }
    setSavingSlipId(slip.id);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson(`/api/parent/permission-slips/${encodeURIComponent(slip.id)}/respond`, {
        method: 'POST',
        body: {
          studentId: activeChild.id,
          status,
          guardianSignature: sig,
          emergencyPhone: slipPhoneById[slip.id] ?? '',
          medicalNotes: slipMedById[slip.id] ?? '',
        },
      });
      setStatusMsg(
        `${status === 'approved' ? 'Approved and signed' : 'Declined'} "${slip.title}" for ${activeChild.firstName}.`,
      );
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save consent response');
    } finally {
      setSavingSlipId(null);
    }
  };

  const handleDownloadDocument = async (doc: DownloadableDocumentItem) => {
    if (!activeChild || doc.lockedByRestriction) return;
    setDownloadingDocId(doc.id);
    setErrorMsg('');
    try {
      if (doc.kind === 'report_card') {
        const res = await apiJson<ReportCardPayload>(
          `/api/report-cards/${encodeURIComponent(activeChild.id)}?term=${encodeURIComponent(doc.term)}&academicYear=${encodeURIComponent(doc.academicYear)}`,
          {schoolId: school.id},
        );
        await downloadReportCardPdf(res.data);
      } else if (doc.kind === 'transcript') {
        await downloadTranscriptPdf({
          school,
          student: {
            firstName: activeChild.firstName,
            lastName: activeChild.lastName,
            studentCode: activeChild.studentCode,
            className: activeChild.className ?? 'Cohort',
            level: activeChild.level ?? 'JHS',
            curriculum: activeChild.curriculum,
            house: activeChild.house,
          },
          verificationCode: doc.verificationCode,
          terms: progressTrends?.terms ?? [],
        });
      } else if (doc.kind === 'certificate') {
        await downloadCertificatePdf({
          school,
          student: {
            firstName: activeChild.firstName,
            lastName: activeChild.lastName,
            studentCode: activeChild.studentCode,
            className: activeChild.className ?? 'Cohort',
            level: activeChild.level ?? 'JHS',
            curriculum: activeChild.curriculum,
            house: activeChild.house,
          },
          attendanceRate: attSummary.attendanceRate,
          averageScore: averageGradeScore,
          verificationCode: doc.verificationCode,
        });
      } else if (doc.kind === 'fee_receipt') {
        await downloadFeeReceiptPdf({
          school,
          student: {
            firstName: activeChild.firstName,
            lastName: activeChild.lastName,
            studentCode: activeChild.studentCode,
            className: activeChild.className ?? 'Cohort',
            momoRef: activeChild.momoRef,
          },
          invoice: {
            term: primaryInvoice?.term ?? school.activeTerm,
            academicYear: primaryInvoice?.academicYear ?? school.academicYear,
            amountDueGhs: primaryInvoice?.amountDueGhs ?? feeStructure?.totalGhs ?? 0,
            amountPaidGhs: primaryInvoice?.amountPaidGhs ?? 0,
            balanceGhs: primaryInvoice?.balanceGhs ?? 0,
            status: primaryInvoice?.status ?? 'paid',
          },
          transactions: payments,
          verificationCode: doc.verificationCode,
        });
      }
      setStatusMsg(`Downloaded ${doc.title} (${doc.verificationCode}).`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to generate PDF document');
    } finally {
      setDownloadingDocId(null);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChild || !msgTeacherId) return;
    setSendingMsg(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/parent/messages', {
        method: 'POST',
        body: {
          studentId: activeChild.id,
          teacherUserId: msgTeacherId,
          subject: msgSubject,
          body: msgBody,
        },
      });
      setMsgSubject('');
      setMsgBody('');
      setStatusMsg('Direct message sent to teacher.');
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message');
    } finally {
      setSendingMsg(false);
    }
  };

  const copyToClipboard = (label: string, val: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedAccountField(label);
    setTimeout(() => setCopiedAccountField(null), 1800);
  };

  const handlePayMomo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChild) return;
    const amountNum = Number(payAmount);
    if (!Number.isFinite(amountNum) || amountNum <= 0) {
      setErrorMsg('Enter a valid GHS payment amount.');
      return;
    }
    if (payProvider === 'Bank Transfer' && !school.bankAccountNumber) {
      setErrorMsg('This school has not configured a receiving bank account yet. Use Mobile Money or contact the Bursar.');
      return;
    }
    setPayingMomo(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      const {data} = await apiJson<{
        externalTxId: string;
        momoRef: string;
        invoiceStatus: string | null;
        balanceGhs: number | null;
        receiptNumber?: string | null;
      }>('/api/parent/pay-momo', {
        method: 'POST',
        idempotencyKey: `parent-pay-${activeChild.id}-${Date.now()}`,
        body: {
          studentId: activeChild.id,
          provider: payProvider,
          payerPhone: payPhone.trim() || user.phone || 'Bank Depositor',
          ...(payProvider === 'Bank Transfer' && payBankRef.trim() ? {bankTransferRef: payBankRef.trim()} : {}),
          amountGhs: amountNum,
        },
      });
      setStatusMsg(
        payProvider === 'Bank Transfer'
          ? `Bank Transfer recorded to ${school.bankName} (${school.bankAccountNumber}) · Ref ${data.externalTxId}${data.receiptNumber ? ` · Receipt ${data.receiptNumber}` : ''}. New balance: GHS ${(data.balanceGhs ?? 0).toFixed(2)}.`
          : `Payment confirmed via ${payProvider} (${data.externalTxId}). New fee balance: GHS ${(data.balanceGhs ?? 0).toFixed(2)}.`,
      );
      setPayBankRef('');
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Online payment failed');
    } finally {
      setPayingMomo(false);
    }
  };

  const handleSaveAlertPreferences = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeChild || !alertPrefs) return;
    setSavingPrefs(true);
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/parent/alerts/preferences', {
        method: 'PUT',
        body: {
          studentId: activeChild.id,
          gradeDrops: alertPrefs.gradeDrops,
          absenceLateness: alertPrefs.absenceLateness,
          missedHomework: alertPrefs.missedHomework,
          behaviorNotes: alertPrefs.behaviorNotes,
          feeReminders: alertPrefs.feeReminders,
          gradeThreshold: alertPrefs.gradeThreshold,
          channelPush: alertPrefs.channelPush,
          channelEmail: alertPrefs.channelEmail,
          channelSms: alertPrefs.channelSms,
          channelWhatsapp: alertPrefs.channelWhatsapp,
          channelInApp: alertPrefs.channelInApp,
          digestMode: alertPrefs.digestMode,
          digestTime: alertPrefs.digestTime,
          digestDay: alertPrefs.digestDay,
          quietHoursEnabled: alertPrefs.quietHoursEnabled,
        },
      });
      setStatusMsg(`Saved notification channels & ${alertPrefs.digestMode} digest schedule for ${activeChild.firstName}.`);
      await loadChildHubData(activeChild);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save notification preferences');
    } finally {
      setSavingPrefs(false);
    }
  };

  const handleMessageTeacherShortcut = (teacherId?: string, prefillSubject?: string) => {
    if (teacherId) setMsgTeacherId(teacherId);
    if (prefillSubject) setMsgSubject(prefillSubject);
    setSection('messages');
  };

  const openSchoolLife = (sub: SchoolLifeTab) => {
    setSchoolLifeTab(sub);
    setSection('school_life');
  };

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  if (!activeChild) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center space-y-2">
        <Users className="w-8 h-8 text-slate-400 dark:text-slate-500 mx-auto" aria-hidden="true" />
        <h1 className="text-lg font-bold text-slate-900 dark:text-white">No Enrolled Children Linked Yet</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
          Ask your school’s Proprietor or Head / Principal to link your guardian account to your child’s student profile.
        </p>
      </div>
    );
  }

  const digestChannelsList = alertPrefs
    ? [
        alertPrefs.channelPush && 'Push',
        alertPrefs.channelEmail && 'Email',
        alertPrefs.channelSms && 'SMS',
        alertPrefs.channelWhatsapp && 'WhatsApp',
        alertPrefs.channelInApp && 'In-App',
      ].filter(Boolean)
    : [];

  return (
    <div className="space-y-6">
      {/* Top Family Command Header + Multi-Child Switcher */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Parent Hub</h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {user.fullName} · {school.name} · {school.activeTerm} ({school.academicYear})
              {childLoading ? ' · Updating...' : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {reportCard && activeRestrictions.every((r) => !r.blockGrades && !r.blockPortal) && (
              <button
                type="button"
                onClick={() => downloadReportCardPdf(reportCard)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0 transition-colors"
              >
                <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                PDF Report Card
              </button>
            )}
            <button
              type="button"
              onClick={() => handleMessageTeacherShortcut(cohort?.homeroomTeacher?.id)}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              Message Teacher
            </button>
          </div>
        </div>

        {/* Multi-Child Switcher */}
        <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span className="font-semibold text-slate-600 dark:text-slate-300">
              Enrolled Children ({children.length})
            </span>
            <span>Select a child to switch academics, clubs, consent slips &amp; fee ledger</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {children.map((child) => {
              const selected = child.id === activeChild.id;
              const initials = `${child.firstName[0] ?? ''}${child.lastName[0] ?? ''}`.toUpperCase();
              return (
                <button
                  key={child.id}
                  type="button"
                  onClick={() => setSelectedChildId(child.id)}
                  style={
                    selected
                      ? {borderColor: 'var(--ui-accent-link)', backgroundColor: 'var(--brand-surface)'}
                      : undefined
                  }
                  className={`flex items-center justify-between gap-3 rounded-xl border px-3.5 py-2.5 text-left transition-colors min-h-[58px] ${
                    selected ? 'ring-1 ring-slate-900/5' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      style={
                        selected
                          ? {backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}
                          : undefined
                      }
                      className={`w-10 h-10 rounded-lg flex items-center justify-center font-bold text-sm shrink-0 ${
                        selected ? '' : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {initials}
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {child.firstName} {child.lastName}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 truncate">
                        {child.className} · <span className="font-mono tabular-nums">{child.studentCode}</span>
                      </div>
                    </div>
                  </div>
                  <div className="shrink-0">
                    <CurriculumBadge curriculum={child.curriculum ?? 'GES'} />
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Feedback & Active Hold Banners */}
      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{statusMsg}</span>
          </div>
          <button type="button" onClick={() => setStatusMsg('')} className="text-xs font-semibold underline shrink-0">
            Dismiss
          </button>
        </div>
      )}
      {errorMsg && (
        <div
          role="alert"
          className="rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-300 flex items-center justify-between gap-3"
        >
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} className="text-xs font-semibold underline shrink-0">
            Dismiss
          </button>
        </div>
      )}
      {activeRestrictions.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3.5 flex items-start gap-3 text-amber-950 dark:text-amber-200">
          <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-800 dark:text-amber-300" aria-hidden="true" />
          <div className="text-xs sm:text-sm space-y-0.5">
            <div className="font-bold">Active Hold Notice for {activeChild.firstName}</div>
            <div>{activeRestrictions.map((r) => r.reason).join(' · ')}</div>
          </div>
        </div>
      )}

      {/* 4-Card KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => setSection('grades')}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-left hover:border-slate-300 dark:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Term Average &amp; Trend</span>
            <GraduationCap className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              {averageGradeScore.toFixed(1)}%
            </span>
            {progressTrends?.overallDelta !== null && progressTrends?.overallDelta !== undefined && (
              <span
                className={`text-xs font-mono font-semibold tabular-nums ${
                  progressTrends.overallDelta >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {progressTrends.overallDelta >= 0
                  ? `+${progressTrends.overallDelta.toFixed(1)}%`
                  : `${progressTrends.overallDelta.toFixed(1)}%`}
              </span>
            )}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {progressTrends?.terms.length ?? 1} term{(progressTrends?.terms.length ?? 1) === 1 ? '' : 's'} tracked ·{' '}
            {activeChild.curriculum ?? 'GES'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSection('attendance')}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-left hover:border-slate-300 dark:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Attendance &amp; Punctuality</span>
            <UserCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {attSummary.attendanceRate}%
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
            {attSummary.absentDays} absent · {attSummary.lateDays} late · {attSummary.totalDays} days
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSection(pendingSlips.length > 0 ? 'slips' : 'homework')}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-left hover:border-slate-300 dark:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Action Queue</span>
            <FileSignature className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            {pendingSlips.length + homeworkCounts.due + homeworkCounts.late} Pending
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
            {pendingSlips.length} consent slip{pendingSlips.length === 1 ? '' : 's'} ·{' '}
            {homeworkCounts.due + homeworkCounts.late} homework
          </div>
        </button>

        <button
          type="button"
          onClick={() => setSection('fees')}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 text-left hover:border-slate-300 dark:border-slate-700 transition-colors"
        >
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
            <span>Fee Balance</span>
            <Smartphone className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
          </div>
          <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
            GHS {(primaryInvoice?.balanceGhs ?? 0).toFixed(2)}
          </div>
          <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono truncate">
            Ref {primaryInvoice?.momoRef ?? activeChild.momoRef} · {primaryInvoice?.status ?? 'paid'}
          </div>
        </button>
      </div>

      {/* Editorial Underline Navigation Rail */}
      <nav aria-label="Parent Hub modules" className="border-b border-slate-200 dark:border-slate-800 overflow-x-auto">
        <div className="flex items-center gap-1 min-w-max">
          {HUB_SECTIONS.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            const count =
              item.id === 'live_classes'
                ? liveRooms.filter((r) => r.status === 'live' && r.classId === activeChild.classId).length
                : item.id === 'slips'
                  ? pendingSlips.length
                  : item.id === 'homework'
                    ? homeworkCounts.late
                    : item.id === 'alerts'
                      ? activeAlerts.length
                      : item.id === 'conferences'
                        ? bookedConferences.length
                        : 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                style={active ? {borderColor: 'var(--ui-accent-link)', color: 'var(--ui-accent-link)'} : undefined}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 min-h-[42px] ${
                  active
                    ? 'text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-white hover:border-slate-300 dark:border-slate-700'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
                {count > 0 && (
                  <span className="font-mono text-[11px] tabular-nums opacity-80">({count})</span>
                )}
              </button>
            );
          })}
        </div>
      </nav>

      {/* LIVE CLASS AUDIO & VIDEO CONFERENCES (Parent as Guardian for Age < 12) */}
      {section === 'live_classes' && (
        <div className="space-y-6">
          {activeConferenceRoom && (
            <LiveConferenceRoom
              user={user}
              session={activeConferenceRoom}
              studentId={activeChild.id}
              onClose={() => setActiveConferenceRoom(null)}
              onSessionEnded={() => {
                setActiveConferenceRoom(null);
                void loadChildHubData(activeChild);
              }}
            />
          )}

          <div className="rounded-xl border border-blue-200 dark:border-blue-800/80 bg-blue-50/80 dark:bg-blue-950/30 p-4 flex items-start gap-3 text-xs sm:text-sm text-blue-950 dark:text-blue-100">
            <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-300 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <div className="font-bold">Under-12 Guardian Supervision Policy</div>
              <p className="text-blue-900 dark:text-blue-200">
                For learners <strong>under age 12</strong>, Parents join custom live audio &amp; video lessons as their{' '}
                <strong>Guardian</strong>. Learners <strong>age 12 and above</strong> join directly from their own Student account.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {liveRooms.filter((r) => r.classId === activeChild.classId).length === 0 ? (
              <div className="md:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
                No live audio &amp; video lessons scheduled for {activeChild.firstName}’s class ({activeChild.className}) yet.
              </div>
            ) : (
              liveRooms
                .filter((r) => r.classId === activeChild.classId)
                .map((room) => {
                  const childInfo = room.eligibleStudents.find((s) => s.id === activeChild.id);
                  const isUnder12 = childInfo ? childInfo.requiresGuardianProxy : false;
                  const canGuardianJoin = isUnder12 && room.status === 'live';
                  const safeExternalUrl =
                    canGuardianJoin && room.externalUrl
                      ? sanitizeSafeExternalConferenceUrl(room.externalUrl).normalizedUrl
                      : null;
                  const providerLabel = formatConferenceProviderLabel(room.externalProvider);

                  return (
                    <div
                      key={room.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 flex flex-col justify-between"
                    >
                      <div className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                                room.status === 'live'
                                  ? 'bg-red-600 text-white'
                                  : room.status === 'scheduled'
                                    ? 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200'
                                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {room.status === 'live' && <Radio className="w-3 h-3 animate-pulse" aria-hidden="true" />}
                              {room.status}
                            </span>
                            {safeExternalUrl && (
                              <span className="rounded border border-blue-200 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-300 whitespace-nowrap">
                                {providerLabel}
                              </span>
                            )}
                          </div>
                          <span className="font-mono text-xs text-slate-500 dark:text-slate-400">Code {room.joinCode}</span>
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">{room.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          {room.subject} · {room.className} · Host: {room.hostName}
                        </p>
                        {room.topic && <p className="text-xs text-slate-700 dark:text-slate-200">{room.topic}</p>}
                      </div>

                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2.5">
                        {childInfo && !isUnder12 ? (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#161F33] px-3 py-2 text-xs text-slate-700 dark:text-slate-200">
                            <strong>Age {childInfo.ageYears} (12+ Direct):</strong> {activeChild.firstName} joins live audio &amp; video directly via their Student portal.
                          </div>
                        ) : (
                          <div className="text-xs text-emerald-800 dark:text-emerald-300 font-medium">
                            Parent Guardian Entry Eligible for {activeChild.firstName}
                            {childInfo?.ageYears !== null && childInfo?.ageYears !== undefined ? ` (Age ${childInfo.ageYears})` : ''}
                          </div>
                        )}

                        {canGuardianJoin && (
                          <div className="space-y-2">
                            <button
                              type="button"
                              onClick={() => setActiveConferenceRoom(room)}
                              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                              className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[42px]"
                            >
                              <Video className="w-4 h-4" aria-hidden="true" />
                              Join Live A/V as Guardian ({activeChild.firstName})
                            </button>
                            {safeExternalUrl && (
                              <a
                                href={safeExternalUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-4 py-2 text-xs font-semibold min-h-[38px]"
                              >
                                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                                Open in {providerLabel} (Guardian)
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
            )}
          </div>
        </div>
      )}

      {/* 1. OVERVIEW */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            {/* Term-over-Term Progress Trend Chart */}
            <ProgressTrendChart
              trends={progressTrends}
              targetThreshold={alertPrefs?.gradeThreshold ?? 70}
              compact
              onOpenFullTrends={() => setSection('grades')}
            />

            {/* Family Action Queue: Consent Slips, Homework, Conferences */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Action Required for {activeChild.firstName}</h2>
                <button
                  type="button"
                  onClick={() => setSection('slips')}
                  style={{color: 'var(--ui-accent-link)'}}
                  className="text-xs font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  All Consent Slips
                </button>
              </div>
              {pendingSlips.length === 0 && homeworkCounts.due + homeworkCounts.late === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  All permission slips and open homework assignments are up to date.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {pendingSlips.slice(0, 2).map((slip) => (
                    <div key={slip.id} className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs text-amber-800 dark:text-amber-300 font-semibold">
                          Permission Slip Due <span className="font-mono">{slip.dueDate}</span>
                          {slip.feeGhs > 0 ? ` · GHS ${slip.feeGhs.toFixed(2)}` : ''}
                        </div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white truncate">{slip.title}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedSlipId(slip.id);
                          setSection('slips');
                        }}
                        style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                        className="rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 min-h-[36px]"
                      >
                        Review &amp; Sign
                      </button>
                    </div>
                  ))}
                  {homework
                    .filter((h) => h.submissionStatus === 'due' || h.submissionStatus === 'late')
                    .slice(0, 2)
                    .map((hw) => (
                      <div key={hw.id} className="py-3 first:pt-1 last:pb-1 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {hw.subject} · Due <span className="font-mono">{hw.dueDate}</span> ·{' '}
                            <span className={hw.submissionStatus === 'late' ? 'text-red-700 dark:text-red-400 font-semibold' : 'text-amber-700 dark:text-amber-400 font-semibold'}>
                              {hw.submissionStatus}
                            </span>
                          </div>
                          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{hw.title}</div>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSection('homework')}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap shrink-0 min-h-[36px]"
                        >
                          Open Tracker
                        </button>
                      </div>
                    ))}
                </div>
              )}
            </div>

            {/* Live Priority Alerts */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Live Alerts &amp; Digest Status
                </h2>
                <button
                  type="button"
                  onClick={() => setSection('alerts')}
                  className="text-xs font-semibold hover:underline whitespace-nowrap shrink-0"
                  style={{color: 'var(--ui-accent-link)'}}
                >
                  Channels &amp; Digest
                </button>
              </div>
              {alertPrefs && (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                  Cadence: <strong className="text-slate-900 dark:text-white capitalize">{alertPrefs.digestMode}</strong>
                  {alertPrefs.digestMode !== 'instant' ? ` at ${alertPrefs.digestTime}` : ''} · Channels:{' '}
                  <strong className="text-slate-900 dark:text-white">{digestChannelsList.join(', ') || 'In-App'}</strong>
                </div>
              )}
              {activeAlerts.length === 0 ? (
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  No active alerts right now. Attendance, grades, and homework are on track.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeAlerts.slice(0, 3).map((al) => (
                    <div key={al.id} className="py-3 first:pt-1 last:pb-1 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        {al.severity === 'critical' ? (
                          <ShieldAlert className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : al.severity === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Bell className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-slate-900 dark:text-white">{al.title}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{al.detail}</div>
                        </div>
                      </div>
                      <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 dark:text-slate-500 shrink-0">{al.date}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right Column */}
          <div className="lg:col-span-5 space-y-6">
            {/* Conferences & Clubs Snapshot */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Conferences &amp; Activities</h2>
                <button
                  type="button"
                  onClick={() => setSection('conferences')}
                  style={{color: 'var(--ui-accent-link)'}}
                  className="text-xs font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Schedule Slot
                </button>
              </div>
              {bookedConferences.length > 0 ? (
                <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                  <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Scheduled Parent-Teacher Conferences</div>
                  {bookedConferences.map((slot) => (
                    <div key={slot.id} className="text-xs space-y-0.5">
                      <div className="font-bold text-slate-900 dark:text-white">
                        {slot.teacherName} · <span className="font-mono">{slot.slotDate} ({slot.startTime})</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300">
                        {slot.meetingMode} · {slot.location}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-slate-600 dark:text-slate-300 border-b border-slate-100 dark:border-slate-800 pb-3">
                  {availableConferences.length} open teacher conference slot{availableConferences.length === 1 ? '' : 's'} available to book directly.
                </div>
              )}

              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Enrolled Clubs &amp; Projects ({enrolledActivities.length})</span>
                  <button
                    type="button"
                    onClick={() => setSection('activities')}
                    style={{color: 'var(--ui-accent-link)'}}
                    className="font-semibold hover:underline"
                  >
                    Browse All
                  </button>
                </div>
                {enrolledActivities.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-300">No club or project sign-up yet for {activeChild.firstName}.</p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {enrolledActivities.map((act) => (
                      <div key={act.id} className="py-2 first:pt-0 last:pb-0 text-xs">
                        <div className="font-bold text-slate-900 dark:text-white">{act.title}</div>
                        <div className="text-slate-600 dark:text-slate-300">
                          {act.projectRole} · {act.scheduleText}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Quick Documents Vault Access */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">On-Demand Documents</h2>
                <button
                  type="button"
                  onClick={() => setSection('documents')}
                  style={{color: 'var(--ui-accent-link)'}}
                  className="text-xs font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  Open Vault ({documents.length})
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {documents.slice(0, 3).map((doc) => (
                  <div key={doc.id} className="py-2.5 flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{doc.title}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">{doc.verificationCode}</div>
                    </div>
                    <button
                      type="button"
                      disabled={doc.lockedByRestriction || downloadingDocId === doc.id}
                      onClick={() => handleDownloadDocument(doc)}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] disabled:opacity-50 whitespace-nowrap shrink-0"
                    >
                      {doc.lockedByRestriction ? 'Hold' : downloadingDocId === doc.id ? '...' : 'PDF'}
                    </button>
                  </div>
                ))}
              </div>
            </div>

            {/* Class Cohort & Newsletters Quick Links */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Class Cohort &amp; Calendar</h2>
                <button
                  type="button"
                  onClick={() => openSchoolLife('cohort')}
                  style={{color: 'var(--ui-accent-link)'}}
                  className="text-xs font-semibold hover:underline whitespace-nowrap shrink-0"
                >
                  View Roster
                </button>
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <div>
                  <strong className="text-slate-900 dark:text-white">{activeChild.className}</strong> · {formatSchoolLevel(activeChild.level)} ·{' '}
                  {cohort?.classmates.length ?? 0} learners
                </div>
                {cohort?.homeroomTeacher && (
                  <div>
                    Homeroom: <strong className="text-slate-900 dark:text-white">{cohort.homeroomTeacher.fullName}</strong> ({cohort.homeroomTeacher.phone})
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => openSchoolLife('calendar')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap shrink-0"
                >
                  Timetable &amp; Dates
                </button>
                <button
                  type="button"
                  onClick={() => openSchoolLife('newsletters')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap shrink-0"
                >
                  Newsletters ({announcements.filter((a) => a.scope === 'school').length})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. GRADES & PROGRESS TRENDS */}
      {section === 'grades' && (
        <div className="space-y-6">
          <ProgressTrendChart
            trends={progressTrends}
            targetThreshold={alertPrefs?.gradeThreshold ?? 70}
          />

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-2">
                <label htmlFor="parent-term-filter" className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Term:
                </label>
                <select
                  id="parent-term-filter"
                  value={termFilter}
                  onChange={(e) => setTermFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[40px]"
                >
                  <option value="ALL">All Recorded Terms</option>
                  {availableTermOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" aria-hidden="true" />
                <input
                  type="text"
                  value={subjectSearch}
                  onChange={(e) => setSubjectSearch(e.target.value)}
                  placeholder="Filter by subject or remark..."
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-9 pr-3 py-2 text-sm min-h-[40px]"
                />
              </div>
              <CurriculumBadge curriculum={activeChild.curriculum ?? 'GES'} variant="detailed" />
            </div>

            {reportCard && (
              <button
                type="button"
                onClick={async () => {
                  if (termFilter !== 'ALL') {
                    const [year, term] = termFilter.split('::');
                    const res = await apiJson<ReportCardPayload>(
                      `/api/report-cards/${encodeURIComponent(activeChild.id)}?term=${encodeURIComponent(term)}&academicYear=${encodeURIComponent(year)}`,
                      {schoolId: school.id},
                    );
                    await downloadReportCardPdf(res.data);
                  } else {
                    await downloadReportCardPdf(reportCard);
                  }
                }}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[42px] whitespace-nowrap shrink-0"
              >
                <FileDown className="w-4 h-4" aria-hidden="true" />
                Download PDF Report Card
              </button>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#161F33]">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                {activeChild.firstName} {activeChild.lastName} · {activeChild.className}
              </div>
              <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                Scale: {school.gradingConfig.label} · Average: <strong>{averageGradeScore.toFixed(1)}%</strong>
              </div>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">Subject</th>
                    <th className="px-4 py-3">Term</th>
                    <th className="px-4 py-3 text-right">Class ({school.gradingConfig.classWeight}%)</th>
                    <th className="px-4 py-3 text-right">Exam ({school.gradingConfig.examWeight}%)</th>
                    <th className="px-4 py-3 text-right">Weighted Total</th>
                    <th className="px-4 py-3">Grade</th>
                    <th className="px-4 py-3">Teacher Comment</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredGrades.length === 0 ? (
                    <tr>
                      <td colSpan={7} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        No subject grades match the selected term or filter.
                      </td>
                    </tr>
                  ) : (
                    filteredGrades.map((g) => (
                      <tr key={g.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{g.subject}</td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300 font-mono">
                          {g.academicYear} · {g.term}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{g.classScore.toFixed(1)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{g.examScore.toFixed(1)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {g.totalScore.toFixed(1)}%
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          <span className="font-mono font-bold text-slate-900 dark:text-white">{g.gradeLetter}</span> · {g.gradeRemark}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{g.teacherRemark || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 3. ATTENDANCE */}
      {section === 'attendance' && (
        <div className="space-y-4">
          {attendanceAlerts.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-950 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 text-amber-800 dark:text-amber-300 shrink-0" aria-hidden="true" />
                <span>
                  Safety &amp; Punctuality Alerts ({attendanceAlerts.length} absence / lateness record
                  {attendanceAlerts.length === 1 ? '' : 's'})
                </span>
              </div>
              <div className="divide-y divide-amber-200/80 dark:divide-amber-800/60 bg-white dark:bg-[#0F172A] rounded-lg border border-amber-200 dark:border-amber-800/70 px-4">
                {attendanceAlerts.slice(0, 4).map((al) => (
                  <div key={al.id ?? al.date} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                    <div>
                      <span className={`font-bold uppercase ${al.status === 'absent' ? 'text-red-700 dark:text-red-400' : 'text-amber-800 dark:text-amber-300'}`}>
                        {al.status}
                      </span>{' '}
                      · <span className="text-slate-700 dark:text-slate-200">{al.note || 'No arrival/absence note recorded.'}</span>
                    </div>
                    <div className="font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 shrink-0">
                      {al.date} · {al.recordedBy}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 font-mono tabular-nums">
                Present: <strong>{attSummary.presentDays}</strong> · Late: <strong>{attSummary.lateDays}</strong> ·
                Absent: <strong>{attSummary.absentDays}</strong> · Rate: <strong>{attSummary.attendanceRate}%</strong>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    {id: 'all', label: `All (${attendance.length})`},
                    {id: 'alerts', label: `Absences & Lateness (${attendanceAlerts.length})`},
                    {id: 'present', label: `Present (${attSummary.presentDays + attSummary.excusedDays})`},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setAttFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                      attFilter === f.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">Date</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Teacher Note</th>
                    <th className="px-4 py-3">Recorded By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {filteredAttendance.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-8 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        No attendance records match this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredAttendance.map((rec) => (
                      <tr key={rec.id ?? rec.date} className="hover:bg-slate-50 dark:bg-[#161F33]">
                        <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white">{rec.date}</td>
                        <td className="px-4 py-3 text-xs font-semibold capitalize">
                          <span
                            className={
                              rec.status === 'present'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : rec.status === 'absent'
                                  ? 'text-red-700 dark:text-red-400'
                                  : rec.status === 'late'
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : 'text-slate-700 dark:text-slate-200'
                            }
                          >
                            {rec.status}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-200">{rec.note || 'On time for morning roll call'}</td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{rec.recordedBy}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. HOMEWORK TRACKER */}
      {section === 'homework' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Homework &amp; Assignment Tracker · {activeChild.className}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Track due, late, and submitted assignments for {activeChild.firstName}.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  {id: 'all', label: `All (${homework.length})`},
                  {id: 'due', label: `Due (${homeworkCounts.due})`},
                  {id: 'late', label: `Late (${homeworkCounts.late})`},
                  {id: 'submitted', label: `Submitted (${homeworkCounts.submitted})`},
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setHwFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                    hwFilter === f.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredHomework.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
              No homework assignments match this status filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filteredHomework.map((hw) => {
                const isSubmitted = hw.submissionStatus === 'submitted' || hw.submissionStatus === 'graded';
                const isLate = hw.submissionStatus === 'late';
                return (
                  <div key={hw.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-slate-600 dark:text-slate-300">
                          {hw.subject} · Due <span className="font-mono">{hw.dueDate}</span>
                        </span>
                        <span
                          className={`font-bold uppercase ${
                            isLate ? 'text-red-700 dark:text-red-400' : isSubmitted ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {hw.submissionStatus}
                        </span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{hw.title}</h3>
                      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{hw.instructions}</p>
                      <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Assigned by {hw.createdBy}</div>
                    </div>

                    {isSubmitted ? (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 text-xs text-emerald-900 dark:text-emerald-200 space-y-0.5">
                        <div className="font-semibold flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          Submitted {hw.submittedAt ? `on ${hw.submittedAt.slice(0, 10)}` : ''}
                          {hw.submittedLate ? ' (After due date)' : ''}
                        </div>
                        {hw.submissionNote && <div className="text-slate-600 dark:text-slate-300">{hw.submissionNote}</div>}
                      </div>
                    ) : (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                        <input
                          type="text"
                          value={hwNoteById[hw.id] ?? ''}
                          onChange={(e) => setHwNoteById((prev) => ({...prev, [hw.id]: e.target.value}))}
                          placeholder="Optional parent note (e.g. checked exercise book)..."
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                        />
                        <button
                          type="button"
                          disabled={submittingHwId === hw.id}
                          onClick={() => handleMarkHomeworkSubmitted(hw.id)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="w-full rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
                        >
                          {submittingHwId === hw.id ? 'Updating...' : 'Mark Homework Submitted'}
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. EXTRA-CURRICULAR & PROJECT SIGN-UP */}
      {section === 'activities' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Extra-Curricular Clubs, Sports &amp; Term Projects · {activeChild.firstName}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Enroll {activeChild.firstName} in co-curricular clubs or capstone teams, choose a project role, and track seat capacity in real time.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" aria-hidden="true" />
                <input
                  type="text"
                  value={activitySearch}
                  onChange={(e) => setActivitySearch(e.target.value)}
                  placeholder="Search club or mentor..."
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-9 pr-3 py-2 text-xs min-h-[38px]"
                />
              </div>
              <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    {id: 'all', label: `All (${activities.length})`},
                    {id: 'club', label: 'Clubs'},
                    {id: 'project', label: 'Projects'},
                    {id: 'sports', label: 'Sports'},
                    {id: 'competition', label: 'Competitions'},
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setActivityFilter(f.id)}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                      activityFilter === f.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {filteredActivities.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
              No clubs or projects match your filter.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              {filteredActivities.map((act) => {
                const isEnrolled = act.signupStatus === 'enrolled';
                const isWaitlisted = act.signupStatus === 'waitlisted';
                const fillPct = Math.min(100, Math.round((act.enrolledCount / Math.max(1, act.capacity)) * 100));
                const spotsLeft = Math.max(0, act.capacity - act.enrolledCount);
                return (
                  <div key={act.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-semibold capitalize">
                          {act.kind} · {act.category} · {act.levelScope}
                        </span>
                        <span
                          className={`font-bold ${
                            isEnrolled
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : isWaitlisted
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {isEnrolled ? 'Enrolled' : isWaitlisted ? 'Waitlisted' : `${spotsLeft} seats open`}
                        </span>
                      </div>

                      <h3 className="text-base font-bold text-slate-900 dark:text-white">{act.title}</h3>
                      <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{act.description}</p>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300 pt-1">
                        <div>
                          Mentor: <strong className="text-slate-900 dark:text-white">{act.mentorName}</strong>
                        </div>
                        <div>
                          Schedule: <strong className="text-slate-900 dark:text-white">{act.scheduleText}</strong>
                        </div>
                        <div className="flex items-center gap-1">
                          <MapPin className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                          <span>{act.location}</span>
                        </div>
                        <div className="font-mono tabular-nums">
                          Capacity: {act.enrolledCount} / {act.capacity} seats
                        </div>
                      </div>

                      {/* Capacity Bar */}
                      <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${fillPct}%`,
                            backgroundColor: spotsLeft === 0 ? '#D97706' : 'var(--brand-primary)',
                          }}
                        />
                      </div>
                    </div>

                    {/* Sign-Up / Manage Controls */}
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3.5 space-y-2.5">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label htmlFor={`act-role-${act.id}`} className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Preferred Role
                          </label>
                          <select
                            id={`act-role-${act.id}`}
                            value={activityRoleById[act.id] ?? 'Participant'}
                            onChange={(e) => setActivityRoleById((prev) => ({...prev, [act.id]: e.target.value}))}
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs min-h-[38px]"
                          >
                            {ROLE_OPTIONS.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label htmlFor={`act-note-${act.id}`} className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Guardian / Pickup Note
                          </label>
                          <input
                            id={`act-note-${act.id}`}
                            type="text"
                            value={activityNoteById[act.id] ?? ''}
                            onChange={(e) => setActivityNoteById((prev) => ({...prev, [act.id]: e.target.value}))}
                            placeholder="Optional equipment or pickup note..."
                            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                          />
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={savingActivityId === act.id}
                          onClick={() => handleActivitySignup(act)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="flex-1 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
                        >
                          {savingActivityId === act.id
                            ? 'Saving...'
                            : isEnrolled || isWaitlisted
                              ? 'Update Registration'
                              : spotsLeft === 0
                                ? `Join Waitlist (${activeChild.firstName})`
                                : `Sign Up ${activeChild.firstName}`}
                        </button>
                        {(isEnrolled || isWaitlisted) && (
                          <button
                            type="button"
                            disabled={savingActivityId === act.id}
                            onClick={() => handleActivityWithdraw(act)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6. PARENT-TEACHER CONFERENCE SCHEDULING */}
      {section === 'conferences' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left: My Scheduled Conferences */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                My Booked Conferences ({bookedConferences.length})
              </h2>
              <CalendarCheck2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            </div>
            {bookedConferences.length === 0 ? (
              <div className="p-6 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No conference slot booked yet. Choose an open time slot on the right to schedule directly with a teacher.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {bookedConferences.map((slot) => (
                  <div key={slot.id} className="p-5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">Confirmed Slot</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {slot.slotDate} · {slot.startTime}–{slot.endTime}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{slot.teacherName}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      For <strong>{slot.bookedStudentName ?? activeChild.firstName}</strong> · {slot.meetingMode} ·{' '}
                      {slot.location}
                    </div>
                    {slot.agendaNote && (
                      <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#161F33] rounded-lg px-3 py-2">
                        Agenda: {slot.agendaNote}
                      </div>
                    )}
                    <div className="pt-1 flex items-center gap-2">
                      <button
                        type="button"
                        disabled={bookingSlotId === slot.id}
                        onClick={() => handleCancelConference(slot)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap shrink-0"
                      >
                        {bookingSlotId === slot.id ? 'Updating...' : 'Cancel / Reschedule'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Right: Open Slots Directory */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Available Teacher Conference Slots ({availableConferences.length})
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">Book a 1-on-1 slot directly without back-and-forth messaging</p>
              </div>
              <select
                aria-label="Filter conference slots by teacher"
                value={confTeacherFilter}
                onChange={(e) => setConfTeacherFilter(e.target.value)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold min-h-[36px]"
              >
                <option value="ALL">All Teachers</option>
                {conferenceTeachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>

            {availableConferences.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No open slots available for this filter right now.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {availableConferences.map((slot) => {
                  const selectedMode = confModeById[slot.id] ?? slot.meetingMode;
                  return (
                    <div key={slot.id} className="p-5 space-y-3">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                        <div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">
                            {slot.teacherName}{' '}
                            <span className="text-xs font-normal text-slate-500 dark:text-slate-400 dark:text-slate-500">
                              ({formatRoleLabel(slot.teacherRole ?? 'teacher')})
                            </span>
                          </div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5 flex items-center gap-2">
                            <span className="font-mono font-semibold text-slate-800 dark:text-slate-100">
                              {slot.slotDate} · {slot.startTime}–{slot.endTime}
                            </span>
                            <span>·</span>
                            <span>{slot.location}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
                          {(['In-Person', 'Video Call', 'Phone Call'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setConfModeById((prev) => ({...prev, [slot.id]: mode}))}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 ${
                                selectedMode === mode ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {mode === 'Video Call' ? (
                                <Video className="w-3 h-3" aria-hidden="true" />
                              ) : mode === 'Phone Call' ? (
                                <Phone className="w-3 h-3" aria-hidden="true" />
                              ) : (
                                <Users className="w-3 h-3" aria-hidden="true" />
                              )}
                              {mode}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row gap-2">
                        <input
                          type="text"
                          value={confAgendaById[slot.id] ?? ''}
                          onChange={(e) => setConfAgendaById((prev) => ({...prev, [slot.id]: e.target.value}))}
                          placeholder={`Discussion topic for ${activeChild.firstName} (e.g. Science lab progress)...`}
                          className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px]"
                        />
                        <button
                          type="button"
                          disabled={bookingSlotId === slot.id}
                          onClick={() => handleBookConference(slot)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                        >
                          {bookingSlotId === slot.id ? 'Booking...' : `Book for ${activeChild.firstName}`}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 7. DIGITAL PERMISSION SLIPS & CONSENT FORMS */}
      {section === 'slips' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Digital Permission Slips &amp; Consent Forms · {activeChild.firstName}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Review excursion terms, Act 843 media consent, and medical authorizations — signed &amp; timestamped in-app.
              </p>
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  {id: 'all', label: `All (${permissionSlips.length})`},
                  {id: 'pending', label: `Pending (${pendingSlips.length})`},
                  {id: 'responded', label: `Signed / Responded (${permissionSlips.length - pendingSlips.length})`},
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setSlipFilter(f.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                    slipFilter === f.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredSlips.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
              No permission slips match this filter.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredSlips.map((slip) => {
                const isPending = slip.responseStatus === 'pending';
                const isApproved = slip.responseStatus === 'approved';
                const isExpanded = expandedSlipId === slip.id || isPending;
                return (
                  <div key={slip.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
                    <div className="flex flex-col md:flex-row md:items-start justify-between gap-3">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          <span className="capitalize font-semibold text-slate-700 dark:text-slate-200">
                            {slip.slipType.replace('_', ' ')}
                          </span>
                          <span>·</span>
                          <span>{slip.className || 'All School'}</span>
                          <span>·</span>
                          <span>
                            Event <span className="font-mono">{slip.eventDate}</span>
                          </span>
                          <span>·</span>
                          <span>
                            Reply by <span className="font-mono">{slip.dueDate}</span>
                          </span>
                          {slip.feeGhs > 0 && (
                            <>
                              <span>·</span>
                              <span className="font-mono font-bold text-slate-900 dark:text-white">
                                Fee GHS {slip.feeGhs.toFixed(2)}
                              </span>
                            </>
                          )}
                        </div>
                        <h3 className="text-base font-bold text-slate-900 dark:text-white">{slip.title}</h3>
                        <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">{slip.summary}</p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            isApproved
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : slip.responseStatus === 'declined'
                                ? 'text-red-700 dark:text-red-400'
                                : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {isApproved
                            ? `Approved · ${slip.respondedAt?.slice(0, 10) ?? ''}`
                            : slip.responseStatus === 'declined'
                              ? `Declined · ${slip.respondedAt?.slice(0, 10) ?? ''}`
                              : 'Action Required'}
                        </span>
                        {!isPending && (
                          <button
                            type="button"
                            onClick={() => setExpandedSlipId(expandedSlipId === slip.id ? null : slip.id)}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap"
                          >
                            {expandedSlipId === slip.id ? 'Hide Form' : 'View / Update'}
                          </button>
                        )}
                      </div>
                    </div>

                    {isExpanded && (
                      <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-4">
                        <div className="rounded-lg bg-slate-50 dark:bg-[#161F33] px-4 py-3 text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                          <strong className="block text-slate-900 dark:text-white mb-1">Terms, Supervision &amp; Safety Conditions</strong>
                          {slip.fullTerms}
                          <div className="mt-1.5 text-slate-500 dark:text-slate-400 dark:text-slate-500">Issued by {slip.createdBy}</div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                          <div>
                            <label htmlFor={`slip-sig-${slip.id}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Guardian Digital Signature (Full Name)
                            </label>
                            <input
                              id={`slip-sig-${slip.id}`}
                              type="text"
                              value={slipSigById[slip.id] ?? ''}
                              onChange={(e) => setSlipSigById((prev) => ({...prev, [slip.id]: e.target.value}))}
                              placeholder={user.fullName}
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[40px] dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label htmlFor={`slip-phone-${slip.id}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Emergency Contact Phone
                            </label>
                            <input
                              id={`slip-phone-${slip.id}`}
                              type="text"
                              value={slipPhoneById[slip.id] ?? ''}
                              onChange={(e) => setSlipPhoneById((prev) => ({...prev, [slip.id]: e.target.value}))}
                              placeholder="0244..."
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                          <div>
                            <label htmlFor={`slip-med-${slip.id}`} className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                              Allergies / Medical / Special Notes
                            </label>
                            <input
                              id={`slip-med-${slip.id}`}
                              type="text"
                              value={slipMedById[slip.id] ?? ''}
                              onChange={(e) => setSlipMedById((prev) => ({...prev, [slip.id]: e.target.value}))}
                              placeholder="None or specify allergy/pickup note..."
                              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[40px] dark:bg-slate-900 dark:text-white"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-3">
                          {slip.respondedAt && (
                            <div className="text-xs text-slate-600 dark:text-slate-300 font-mono">
                              Signed as &ldquo;{slip.guardianSignature}&rdquo; on {slip.respondedAt.slice(0, 16).replace('T', ' ')}
                            </div>
                          )}
                          <div className="flex flex-wrap items-center gap-2 ml-auto">
                            <button
                              type="button"
                              disabled={savingSlipId === slip.id}
                              onClick={() => handleRespondPermissionSlip(slip, 'declined')}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
                            >
                              Decline Consent
                            </button>
                            <button
                              type="button"
                              disabled={savingSlipId === slip.id}
                              onClick={() => handleRespondPermissionSlip(slip, 'approved')}
                              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                              className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
                            >
                              <FileSignature className="w-3.5 h-3.5" aria-hidden="true" />
                              {savingSlipId === slip.id ? 'Submitting...' : 'Approve & Sign Digitally'}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 8. DOWNLOADABLE DOCUMENTS VAULT */}
      {section === 'documents' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Downloadable Official Documents Vault · {activeChild.firstName} {activeChild.lastName}
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                Instant branded PDF report cards, cumulative academic transcripts, enrollment certificates, and verified MoMo fee receipts — no office visit required.
              </p>
            </div>
            <CurriculumBadge curriculum={activeChild.curriculum ?? 'GES'} variant="detailed" />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {documents.map((doc) => {
              const Icon =
                doc.kind === 'certificate'
                  ? Award
                  : doc.kind === 'transcript'
                    ? GraduationCap
                    : doc.kind === 'fee_receipt'
                      ? CreditCard
                      : FileText;
              return (
                <div key={doc.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col justify-between gap-4">
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200 capitalize">
                        <Icon className="w-4 h-4 text-slate-500 dark:text-slate-400 dark:text-slate-500" aria-hidden="true" />
                        {doc.kind.replace('_', ' ')}
                      </span>
                      <span className="font-mono tabular-nums">{doc.issuedAt}</span>
                    </div>
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{doc.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{doc.subtitle}</p>
                    <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                      Verification ID: <strong className="text-slate-800 dark:text-slate-100">{doc.verificationCode}</strong>
                    </div>
                  </div>

                  {doc.lockedByRestriction ? (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between gap-3 text-xs text-amber-900 dark:text-amber-200">
                      <span className="flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                        {doc.lockReason || 'Academic record hold active'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSection('fees')}
                        className="font-semibold underline shrink-0"
                      >
                        Resolve Fees
                      </button>
                    </div>
                  ) : (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 flex items-center justify-between gap-3">
                      <span className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        {doc.term} · {doc.academicYear}
                      </span>
                      <button
                        type="button"
                        disabled={downloadingDocId === doc.id}
                        onClick={() => handleDownloadDocument(doc)}
                        style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                        className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                      >
                        <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                        {downloadingDocId === doc.id ? 'Generating PDF...' : 'Download PDF'}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 9. DIRECT MESSAGING WITH TEACHERS */}
      {section === 'messages' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50 dark:bg-[#161F33]">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Direct Messages · {activeChild.firstName} {activeChild.lastName}
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono tabular-nums">{messages.length} messages</span>
            </div>
            {messages.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No messages yet for {activeChild.firstName}. Start a conversation using the message composer.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {messages.map((m) => {
                  const isMine = m.senderId === user.id;
                  return (
                    <div key={m.id} className="p-5 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div className="font-semibold text-slate-900 dark:text-white">
                          {m.senderName}{' '}
                          <span className="font-normal text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            ({isMine ? 'You' : formatRoleLabel(m.senderRole)}) → {m.teacherName ?? 'Staff'}
                          </span>
                        </div>
                        <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          {m.createdAt.slice(0, 16).replace('T', ' ')}
                        </span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{m.subject}</div>
                      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{m.body}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <form onSubmit={handleSendMessage} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3.5 self-start">
            <div className="flex items-center gap-2">
              <Mail className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Message Teacher or Principal</h2>
            </div>
            <div>
              <label htmlFor="msg-teacher-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Recipient
              </label>
              <select
                id="msg-teacher-select"
                required
                value={msgTeacherId}
                onChange={(e) => setMsgTeacherId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
              >
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.fullName} ({t.isHomeroom ? 'Homeroom Teacher' : formatRoleLabel(t.role)})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="msg-subject" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Subject
              </label>
              <input
                id="msg-subject"
                type="text"
                required
                value={msgSubject}
                onChange={(e) => setMsgSubject(e.target.value)}
                placeholder={`Question regarding ${activeChild.firstName}...`}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label htmlFor="msg-body" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                Message
              </label>
              <textarea
                id="msg-body"
                required
                rows={4}
                value={msgBody}
                onChange={(e) => setMsgBody(e.target.value)}
                placeholder="Write your note to the teacher..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              disabled={sendingMsg || !msgTeacherId}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold min-h-[44px]"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              {sendingMsg ? 'Sending...' : 'Send Direct Message'}
            </button>
          </form>
        </div>
      )}

      {/* 10. FEES & MOMO PAYMENTS */}
      {section === 'fees' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50 dark:bg-[#161F33]">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Fee Invoices · {activeChild.firstName} {activeChild.lastName}
                </h2>
                <div className="flex items-center gap-3">
                  <span className="font-mono text-xs text-slate-600 dark:text-slate-300">Merchant {school.momoMerchantCode}</span>
                  <button
                    type="button"
                    onClick={() =>
                      downloadFeeReceiptPdf({
                        school,
                        student: {
                          firstName: activeChild.firstName,
                          lastName: activeChild.lastName,
                          studentCode: activeChild.studentCode,
                          className: activeChild.className ?? 'Cohort',
                          momoRef: activeChild.momoRef,
                        },
                        invoice: {
                          term: primaryInvoice?.term ?? school.activeTerm,
                          academicYear: primaryInvoice?.academicYear ?? school.academicYear,
                          amountDueGhs: primaryInvoice?.amountDueGhs ?? 0,
                          amountPaidGhs: primaryInvoice?.amountPaidGhs ?? 0,
                          balanceGhs: primaryInvoice?.balanceGhs ?? 0,
                          status: primaryInvoice?.status ?? 'paid',
                        },
                        transactions: payments,
                        verificationCode: `CDX-FEE-${activeChild.studentCode}-${school.code}`,
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33]"
                  >
                    <FileDown className="w-3.5 h-3.5" aria-hidden="true" />
                    Receipt PDF
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-4 py-3">Term</th>
                      <th className="px-4 py-3">MoMo Ref</th>
                      <th className="px-4 py-3 text-right">Due</th>
                      <th className="px-4 py-3 text-right">Paid</th>
                      <th className="px-4 py-3 text-right">Balance</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                          {inv.term} · {inv.academicYear}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs font-semibold">{inv.momoRef}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">GHS {inv.amountDueGhs.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                          GHS {inv.amountPaidGhs.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                          GHS {inv.balanceGhs.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold capitalize">
                          <span
                            className={
                              inv.status === 'paid' || inv.status === 'overpaid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : inv.status === 'partial'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-red-700 dark:text-red-400'
                            }
                          >
                            {inv.status}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {feeStructure && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {formatSchoolLevel(feeStructure.level)} Term Fee Schedule ({feeStructure.term})
                  </h3>
                  <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-white">
                    Total GHS {feeStructure.totalGhs.toFixed(2)}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono tabular-nums border-t border-slate-100 dark:border-slate-800 pt-3">
                  <div>
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-sans">Tuition</div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">GHS {feeStructure.tuitionGhs.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-sans">PTA Dues</div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">GHS {feeStructure.ptaGhs.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-sans">Feeding</div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">GHS {feeStructure.feedingGhs.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-sans">ICT / Lab</div>
                    <div className="font-bold text-slate-900 dark:text-white mt-0.5">GHS {feeStructure.ictLabGhs.toFixed(2)}</div>
                  </div>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">MoMo Receipt &amp; Payment History ({payments.length})</h3>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Network &amp; Tx ID</th>
                      <th className="px-4 py-3 text-right">Amount</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {payments.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-4 py-6 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500 text-xs">
                          No Mobile Money receipts recorded yet for {activeChild.firstName}.
                        </td>
                      </tr>
                    ) : (
                      payments.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{tx.receivedAt.slice(0, 10)}</td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-900 dark:text-white text-xs">{tx.provider}</div>
                            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                              {tx.externalTxId} · {tx.payerPhone}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-800 dark:text-emerald-300">
                            GHS {tx.amountGhs.toFixed(2)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold capitalize text-emerald-700 dark:text-emerald-400">
                            {tx.matchStatus.replace('_', ' ')}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4 self-start">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Landmark className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {school.name} Receiving Accounts
                  </h3>
                </div>
                <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                  Direct Settlement
                </span>
              </div>

              {school.bankAccountNumber ? (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-600 dark:text-slate-300">School Bank Account</span>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('bank_acct', school.bankAccountNumber)}
                      className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      <Copy className="w-3 h-3" aria-hidden="true" />
                      {copiedAccountField === 'bank_acct' ? 'Copied' : 'Copy Acct No.'}
                    </button>
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {school.bankName} {school.bankBranch ? `· ${school.bankBranch}` : ''}
                  </div>
                  <div className="text-slate-700 dark:text-slate-200">
                    Account Name: <span className="font-semibold">{school.bankAccountName || school.name}</span>
                  </div>
                  <div className="font-mono tabular-nums font-bold text-sm text-slate-950 dark:text-white">
                    Acct No: {school.bankAccountNumber}
                  </div>
                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3 text-xs text-slate-600 dark:text-slate-300">
                  Direct bank deposit details have not been published by the school yet. Use Mobile Money below.
                </div>
              )}

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400">MoMo Merchant:</span>{' '}
                  <span className="font-mono font-bold text-slate-900 dark:text-white">{school.momoMerchantCode}</span>
                </div>
                <button
                  type="button"
                  onClick={() => copyToClipboard('pupil_ref', primaryInvoice?.momoRef ?? activeChild.momoRef)}
                  className="inline-flex items-center gap-1 font-mono font-bold text-slate-900 dark:text-white hover:underline whitespace-nowrap shrink-0"
                >
                  <Copy className="w-3 h-3" aria-hidden="true" />
                  Ref: {primaryInvoice?.momoRef ?? activeChild.momoRef}{' '}
                  {copiedAccountField === 'pupil_ref' ? '(Copied)' : ''}
                </button>
              </div>
            </div>

            <form onSubmit={handlePayMomo} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center gap-2">
                {payProvider === 'Bank Transfer' ? (
                  <Landmark className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                ) : (
                  <Smartphone className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
                )}
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  {payProvider === 'Bank Transfer'
                    ? 'Record / Pay via School Bank Account'
                    : 'Pay School Fees Online (Mobile Money)'}
                </h2>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                Always quote pupil reference{' '}
                <span className="font-mono font-bold text-slate-900 dark:text-white">{primaryInvoice?.momoRef ?? activeChild.momoRef}</span>.
                {payProvider === 'Bank Transfer'
                  ? ` Transfer into ${school.bankName || 'the school bank account'} (${school.bankAccountNumber || 'unconfigured'}) and enter your transfer/deposit slip reference below.`
                  : ' Receipt updates your child’s fee ledger immediately.'}
              </p>
              <div>
                <label htmlFor="pay-provider" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Payment Method
                </label>
                <select
                  id="pay-provider"
                  value={payProvider}
                  onChange={(e) => setPayProvider(e.target.value as MomoProvider)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm min-h-[42px]"
                >
                  <option value="MTN MoMo">MTN MoMo</option>
                  <option value="Telecel Cash">Telecel Cash</option>
                  <option value="AT Money">AT Money</option>
                  <option value="Bank Transfer" disabled={!school.bankAccountNumber}>
                    Bank Transfer ({school.bankName ? `${school.bankName} · ${school.bankAccountNumber}` : 'Unavailable'})
                  </option>
                </select>
              </div>
              {payProvider === 'Bank Transfer' ? (
                <>
                  <div>
                    <label htmlFor="pay-bank-ref" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Bank Slip / Transfer Reference
                    </label>
                    <input
                      id="pay-bank-ref"
                      type="text"
                      value={payBankRef}
                      onChange={(e) => setPayBankRef(e.target.value.toUpperCase())}
                      placeholder="e.g. GCB-TRF-902114 (auto-generated if blank)"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label htmlFor="pay-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                      Depositor Contact Phone (Optional)
                    </label>
                    <input
                      id="pay-phone"
                      type="text"
                      value={payPhone}
                      onChange={(e) => setPayPhone(e.target.value)}
                      placeholder="0244..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </>
              ) : (
                <div>
                  <label htmlFor="pay-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Wallet Phone Number
                  </label>
                  <input
                    id="pay-phone"
                    type="text"
                    required
                    value={payPhone}
                    onChange={(e) => setPayPhone(e.target.value)}
                    placeholder="0244..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              )}
              <div>
                <label htmlFor="pay-amount" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                  Amount Paid (GHS)
                </label>
                <input
                  id="pay-amount"
                  type="number"
                  required
                  min={1}
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                disabled={payingMomo}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-sm font-semibold min-h-[44px]"
              >
                <CreditCard className="w-4 h-4" aria-hidden="true" />
                {payingMomo
                  ? 'Processing Payment...'
                  : payProvider === 'Bank Transfer'
                    ? `Submit Bank Transfer GHS ${Number(payAmount || 0).toFixed(2)}`
                    : `Pay GHS ${Number(payAmount || 0).toFixed(2)} Now`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* 11. NOTIFICATION CHANNELS, DIGEST MODE & CONFIGURABLE ALERTS */}
      {section === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-6 space-y-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] flex items-center justify-between">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Triggered Alerts ({activeAlerts.length})
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Filtered by your alert rules</span>
              </div>
              {activeAlerts.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  No active alerts match your enabled alert rules.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeAlerts.map((al) => (
                    <div key={al.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5">
                        {al.severity === 'critical' ? (
                          <ShieldAlert className="w-4 h-4 text-red-700 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : al.severity === 'warning' ? (
                          <AlertTriangle className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                        ) : (
                          <Bell className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                        )}
                        <div>
                          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500 capitalize">{al.type}</div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">{al.title}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{al.detail}</div>
                        </div>
                      </div>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 shrink-0">{al.date}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Teacher Behavior &amp; Pastoral Notes ({behaviorNotes.length})
                </h3>
              </div>
              {behaviorNotes.length === 0 ? (
                <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No behavior notes recorded yet.</div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {behaviorNotes.map((bn) => (
                    <div key={bn.id} className="p-4 space-y-1">
                      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        <span className="capitalize font-semibold text-slate-700 dark:text-slate-200">{bn.category}</span>
                        <span className="font-mono">{bn.createdAt.slice(0, 10)}</span>
                      </div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{bn.title}</div>
                      <p className="text-xs text-slate-700 dark:text-slate-200">{bn.note}</p>
                      <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Logged by {bn.recordedBy}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {alertPrefs && (
            <form
              onSubmit={handleSaveAlertPreferences}
              className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-5 self-start"
            >
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">
                  Notification Channels &amp; Digest Schedule ({activeChild.firstName})
                </h2>
              </div>

              {/* Channel Selection */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">1. Choose Delivery Channels</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {(
                    [
                      {key: 'channelPush', label: 'Push Alerts'},
                      {key: 'channelEmail', label: 'Email'},
                      {key: 'channelSms', label: 'SMS (Low-Data)'},
                      {key: 'channelWhatsapp', label: 'WhatsApp'},
                      {key: 'channelInApp', label: 'In-App Hub'},
                    ] as const
                  ).map((ch) => (
                    <label
                      key={ch.key}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 cursor-pointer hover:bg-slate-50 dark:bg-[#161F33]"
                    >
                      <span className="font-medium text-slate-800 dark:text-slate-100">{ch.label}</span>
                      <input
                        type="checkbox"
                        checked={alertPrefs[ch.key]}
                        onChange={(e) => setAlertPrefs({...alertPrefs, [ch.key]: e.target.checked})}
                        className="h-4 w-4 accent-emerald-800"
                      />
                    </label>
                  ))}
                </div>
              </div>

              {/* Digest Mode Selector */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  2. Delivery Cadence &amp; Digest Mode (saves bandwidth on patchy connections)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  {(
                    [
                      {
                        id: 'instant',
                        title: 'Instant Alerts',
                        desc: 'Send each update as teachers log marks or roll call.',
                      },
                      {
                        id: 'daily',
                        title: 'Daily Summary',
                        desc: 'One compact evening bundle instead of constant pings.',
                      },
                      {
                        id: 'weekly',
                        title: 'Weekly Summary',
                        desc: 'Single weekend digest with grades, attendance & fees.',
                      },
                    ] as const
                  ).map((opt) => {
                    const active = alertPrefs.digestMode === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setAlertPrefs({...alertPrefs, digestMode: opt.id as NotificationDigestMode})}
                        style={
                          active
                            ? {borderColor: 'var(--ui-accent-link)', backgroundColor: 'var(--brand-surface)'}
                            : undefined
                        }
                        className={`rounded-lg border p-3 text-left transition-colors ${
                          active ? 'ring-1 ring-slate-900/5' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:border-slate-700'
                        }`}
                      >
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{opt.title}</div>
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">{opt.desc}</div>
                      </button>
                    );
                  })}
                </div>

                {alertPrefs.digestMode !== 'instant' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label htmlFor="digest-time" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Preferred Delivery Time
                      </label>
                      <select
                        id="digest-time"
                        value={alertPrefs.digestTime}
                        onChange={(e) => setAlertPrefs({...alertPrefs, digestTime: e.target.value})}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-mono min-h-[38px]"
                      >
                        {DIGEST_TIMES.map((t) => (
                          <option key={t} value={t}>
                            {t} GMT
                          </option>
                        ))}
                      </select>
                    </div>
                    {alertPrefs.digestMode === 'weekly' && (
                      <div>
                        <label htmlFor="digest-day" className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Preferred Day of Week
                        </label>
                        <select
                          id="digest-day"
                          value={alertPrefs.digestDay}
                          onChange={(e) => setAlertPrefs({...alertPrefs, digestDay: e.target.value})}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                        >
                          {DIGEST_DAYS.map((d) => (
                            <option key={d} value={d}>
                              Every {d}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </div>
                )}

                <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2.5 cursor-pointer hover:bg-slate-50 dark:bg-[#161F33]">
                  <div>
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 block">Quiet Hours (21:00 – 06:00)</span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">Hold non-urgent push &amp; SMS notices overnight</span>
                  </div>
                  <input
                    type="checkbox"
                    checked={alertPrefs.quietHoursEnabled}
                    onChange={(e) => setAlertPrefs({...alertPrefs, quietHoursEnabled: e.target.checked})}
                    className="h-4 w-4 accent-emerald-800"
                  />
                </label>
              </div>

              {/* Alert Triggers + Threshold */}
              <div className="border-t border-slate-100 dark:border-slate-800 pt-4 space-y-2.5 text-sm">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">3. Trigger Rules &amp; Score Threshold</div>
                {(
                  [
                    {key: 'gradeDrops', label: 'Low Grade / Score Drop Alerts'},
                    {key: 'absenceLateness', label: 'Absence & Morning Lateness Alerts'},
                    {key: 'missedHomework', label: 'Missed or Overdue Homework Alerts'},
                    {key: 'behaviorNotes', label: 'Teacher Behavior & Pastoral Notes'},
                    {key: 'feeReminders', label: 'Term Fee & MoMo Balance Reminders'},
                  ] as const
                ).map((item) => (
                  <label
                    key={item.key}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 px-3.5 py-2 cursor-pointer hover:bg-slate-50 dark:bg-[#161F33]"
                  >
                    <span className="text-xs font-medium text-slate-800 dark:text-slate-100">{item.label}</span>
                    <input
                      type="checkbox"
                      checked={alertPrefs[item.key]}
                      onChange={(e) => setAlertPrefs({...alertPrefs, [item.key]: e.target.checked})}
                      className="h-4 w-4 accent-emerald-800"
                    />
                  </label>
                ))}

                <div className="pt-1">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    <span>Alert me if any subject drops below</span>
                    <span className="font-mono tabular-nums">{alertPrefs.gradeThreshold}%</span>
                  </div>
                  <input
                    type="range"
                    min={40}
                    max={90}
                    step={5}
                    value={alertPrefs.gradeThreshold}
                    onChange={(e) => setAlertPrefs({...alertPrefs, gradeThreshold: Number(e.target.value)})}
                    className="w-full"
                  />
                </div>
              </div>

              {/* Live Digest Preview */}
              <div className="rounded-lg bg-slate-50 dark:bg-[#161F33] px-3.5 py-3 text-xs text-slate-700 dark:text-slate-200 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">
                  {alertPrefs.digestMode === 'instant'
                    ? 'Live Alert Preview'
                    : `${alertPrefs.digestMode === 'daily' ? 'Daily' : `Weekly (${alertPrefs.digestDay})`} Digest Preview · ${alertPrefs.digestTime}`}
                </div>
                <p className="font-mono text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  [{school.code}] {activeChild.firstName} {activeChild.lastName} ({activeChild.className}): Avg{' '}
                  {averageGradeScore.toFixed(1)}% · Att {attSummary.attendanceRate}% · Open HW{' '}
                  {homeworkCounts.due + homeworkCounts.late} · Pending Slips {pendingSlips.length} · Bal GHS{' '}
                  {(primaryInvoice?.balanceGhs ?? 0).toFixed(2)}.
                </p>
              </div>

              <button
                type="submit"
                disabled={savingPrefs}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2.5 text-sm font-semibold min-h-[44px]"
              >
                {savingPrefs ? 'Saving Preferences...' : 'Save Channel & Digest Preferences'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* 12. COHORT, TIMETABLE, CALENDAR & NEWSLETTERS */}
      {section === 'school_life' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-bold text-slate-900 dark:text-white">
              {activeChild.firstName}’s Cohort, Weekly Timetable, Calendar &amp; School Newsletters
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  {id: 'cohort', label: 'Class & Cohort'},
                  {id: 'calendar', label: 'Timetable & Calendar'},
                  {id: 'newsletters', label: 'Newsletters'},
                ] as const
              ).map((sub) => (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setSchoolLifeTab(sub.id)}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                    schoolLifeTab === sub.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {sub.label}
                </button>
              ))}
            </div>
          </div>

          {schoolLifeTab === 'cohort' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-5 space-y-6">
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {cohort?.classInfo?.name ?? activeChild.className}
                    </h2>
                    <CurriculumBadge curriculum={cohort?.classInfo?.curriculum ?? activeChild.curriculum ?? 'GES'} />
                  </div>
                  <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                    <div>
                      Level: <strong>{formatSchoolLevel(cohort?.classInfo?.level ?? activeChild.level)}</strong> · Stream:{' '}
                      <strong>{cohort?.classInfo?.stream ?? 'A'}</strong>
                    </div>
                    <div>
                      Academic Year: <strong>{cohort?.classInfo?.academicYear ?? school.academicYear}</strong> · Enrolled:{' '}
                      <strong>{cohort?.classmates.length ?? 0} learners</strong>
                    </div>
                  </div>

                  {cohort?.homeroomTeacher && (
                    <div className="border-t border-slate-100 dark:border-slate-800 pt-3 space-y-2">
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Homeroom / Class Teacher</div>
                      <div className="text-sm font-bold text-slate-900 dark:text-white">{cohort.homeroomTeacher.fullName}</div>
                      <div className="text-xs text-slate-600 dark:text-slate-300">
                        {cohort.homeroomTeacher.email} · {cohort.homeroomTeacher.phone}
                      </div>
                      {cohort.homeroomTeacher.subjects.length > 0 && (
                        <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                          Subjects: {cohort.homeroomTeacher.subjects.join(', ')}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => handleMessageTeacherShortcut(cohort.homeroomTeacher?.id)}
                        style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                        className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px]"
                      >
                        <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
                        Message {cohort.homeroomTeacher.fullName}
                      </button>
                    </div>
                  )}
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Class-Specific Announcements</h2>
                  {!cohort || cohort.classAnnouncements.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">No class-specific announcements posted yet.</p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-slate-800">
                      {cohort.classAnnouncements.map((ann) => (
                        <div key={ann.id} className="py-3 first:pt-1 last:pb-1 space-y-1">
                          <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {ann.authorName} · <span className="font-mono">{ann.publishedAt.slice(0, 10)}</span>
                          </div>
                          <div className="text-sm font-bold text-slate-900 dark:text-white">{ann.title}</div>
                          <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{ann.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Class Roster &amp; Classmates ({cohort?.classmates.length ?? 0})
                  </h2>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-2.5" aria-hidden="true" />
                    <input
                      type="text"
                      value={classmateSearch}
                      onChange={(e) => setClassmateSearch(e.target.value)}
                      placeholder="Find classmate or house..."
                      className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-9 pr-3 py-1.5 text-xs min-h-[38px]"
                    />
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                        <th className="px-4 py-3">Learner</th>
                        <th className="px-4 py-3">Code</th>
                        <th className="px-4 py-3">House</th>
                        <th className="px-4 py-3">Track</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(cohort?.classmates ?? [])
                        .filter((m) => {
                          const q = classmateSearch.trim().toLowerCase();
                          if (!q) return true;
                          return (
                            `${m.firstName} ${m.lastName}`.toLowerCase().includes(q) ||
                            m.house.toLowerCase().includes(q) ||
                            m.studentCode.toLowerCase().includes(q)
                          );
                        })
                        .map((mate) => (
                          <tr key={mate.id} className={mate.id === activeChild.id ? 'bg-slate-50/90 dark:bg-[#161F33]' : 'hover:bg-slate-50 dark:bg-[#161F33]'}>
                            <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">
                              {mate.firstName} {mate.lastName}{' '}
                              {mate.id === activeChild.id && (
                                <span className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">(Your Child)</span>
                              )}
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{mate.studentCode}</td>
                            <td className="px-4 py-3 text-xs text-slate-700 dark:text-slate-200">{mate.house}</td>
                            <td className="px-4 py-3">
                              <CurriculumBadge curriculum={mate.curriculum} />
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {schoolLifeTab === 'calendar' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Weekly Class Timetable · {activeChild.className}
                  </h2>
                  <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                </div>
                {timetable.length === 0 ? (
                  <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    No timetable slots published for {activeChild.className} yet.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {WEEKDAYS.map((day) => {
                      const daySlots = timetable.filter((s) => s.dayOfWeek === day);
                      if (daySlots.length === 0) return null;
                      return (
                        <div key={day} className="p-4 space-y-2">
                          <div className="text-xs font-bold text-slate-500 dark:text-slate-400 dark:text-slate-500">{day}</div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            {daySlots.map((slot) => (
                              <div key={slot.id} className="border-t border-slate-100 dark:border-slate-800 pt-2 text-xs space-y-0.5">
                                <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400 dark:text-slate-500">
                                  {slot.startTime} – {slot.endTime} · {slot.room}
                                </div>
                                <div className="text-sm font-bold text-slate-900 dark:text-white">{slot.subject}</div>
                                <div className="text-slate-600 dark:text-slate-300">{slot.teacherName}</div>
                              </div>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
                <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] space-y-2">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">Academic Calendar</h2>
                    <BookOpen className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {(
                      [
                        {id: 'all', label: 'All'},
                        {id: 'pta', label: 'PTA'},
                        {id: 'exam', label: 'Exams'},
                        {id: 'holiday', label: 'Breaks'},
                        {id: 'sports', label: 'Sports'},
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCalendarFilter(f.id)}
                        className={`px-2.5 py-1 text-xs font-semibold rounded-md min-h-[30px] whitespace-nowrap shrink-0 ${
                          calendarFilter === f.id
                            ? 'bg-slate-900 dark:bg-blue-600 text-white'
                            : 'bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {calendarEvents
                    .filter((ev) => calendarFilter === 'all' || ev.eventType === calendarFilter)
                    .map((ev) => (
                      <div key={ev.id} className="p-4 space-y-1">
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-semibold capitalize text-slate-600 dark:text-slate-300">
                            {ev.eventType.replace('_', ' ')} · {ev.level}
                          </span>
                          <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                            {ev.startDate}
                            {ev.endDate !== ev.startDate ? ` → ${ev.endDate}` : ''}
                          </span>
                        </div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">{ev.title}</div>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{ev.description}</p>
                      </div>
                    ))}
                </div>
              </div>
            </div>
          )}

          {schoolLifeTab === 'newsletters' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 dark:text-slate-500 absolute left-3 top-3" aria-hidden="true" />
                  <input
                    type="text"
                    value={annSearch}
                    onChange={(e) => setAnnSearch(e.target.value)}
                    placeholder="Search newsletters, PTA notices, or class updates..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] pl-9 pr-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  {(['all', 'Newsletter', 'PTA', 'Academic', 'Urgent', 'Class Update'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setAnnFilter(cat)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[34px] whitespace-nowrap shrink-0 ${
                        annFilter === cat ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {cat === 'all' ? 'All Updates' : cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {announcements
                  .filter((a) => {
                    if (a.scope === 'class' && a.classId !== activeChild.classId) return false;
                    if (annFilter !== 'all' && a.category !== annFilter) return false;
                    const q = annSearch.trim().toLowerCase();
                    if (q && !a.title.toLowerCase().includes(q) && !a.body.toLowerCase().includes(q)) return false;
                    return true;
                  })
                  .map((ann) => (
                    <article key={ann.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        <span>
                          {ann.category} · {ann.scope === 'class' ? ann.className ?? activeChild.className : 'All School'}
                          {ann.pinned ? ' · Pinned' : ''}
                        </span>
                        <span className="font-mono tabular-nums">{ann.publishedAt.slice(0, 10)}</span>
                      </div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <Megaphone className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                        <span>{ann.title}</span>
                      </h3>
                      <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-wrap">{ann.body}</p>
                      <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 pt-2 border-t border-slate-100 dark:border-slate-800">
                        Published by {ann.authorName} ({formatRoleLabel(ann.authorRole)})
                      </div>
                    </article>
                  ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
