import React, {useCallback, useEffect, useState} from 'react';
import {
  BookOpen,
  Briefcase,
  Bus,
  ClipboardList,
  Cpu,
  FileCheck2,
  HeartPulse,
  Library,
  Lock,
  PhoneCall,
  Shield,
  Stethoscope,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type {
  AdminCommandOverview,
  ClassCurriculum,
  CounsellorCaseNote,
  CurriculumMapEntry,
  ExamTimetableEntry,
  FrontOfficeEnquiry,
  FrontOfficeVisitor,
  ItHelpdeskTicket,
  NurseClinicVisit,
  OrgHierarchyNode,
  School,
  SchoolBranch,
  SchoolClass,
  SchoolLevel,
  Student,
  TransportGateLog,
  UserRole,
} from '../../../shared/types';
import {apiJson} from '../../lib/api';
import {downloadBoardExecutiveReportPdf} from '../../lib/pdfReportCard';

interface SpecialistDesksProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
  classes: SchoolClass[];
  branches: SchoolBranch[];
  onNavigate: (tab: string) => void;
  onSwitchAdminTab: (tab: string) => void;
}

type DeskId =
  | 'teacher'
  | 'form_teacher'
  | 'hod'
  | 'exams_officer'
  | 'curriculum_coord'
  | 'principal'
  | 'registrar'
  | 'secretary'
  | 'it_admin'
  | 'bursar_procurement'
  | 'librarian'
  | 'counsellor'
  | 'nurse'
  | 'transport_security';

const DESK_LIST: Array<{id: DeskId; label: string; group: 'Teaching Staff' | 'Non-Teaching Staff'}> = [
  {id: 'teacher', label: 'Teacher / Lecturer', group: 'Teaching Staff'},
  {id: 'form_teacher', label: 'Class / Form Teacher', group: 'Teaching Staff'},
  {id: 'hod', label: 'Head of Department', group: 'Teaching Staff'},
  {id: 'exams_officer', label: 'Exams Officer', group: 'Teaching Staff'},
  {id: 'curriculum_coord', label: 'Curriculum Coordinator', group: 'Teaching Staff'},
  {id: 'principal', label: 'Head / Principal / Director', group: 'Non-Teaching Staff'},
  {id: 'registrar', label: 'Registrar / Admissions', group: 'Non-Teaching Staff'},
  {id: 'secretary', label: 'Secretary / Front Office', group: 'Non-Teaching Staff'},
  {id: 'it_admin', label: 'IT Officer / SysAdmin', group: 'Non-Teaching Staff'},
  {id: 'bursar_procurement', label: 'Bursar & Store Keeper', group: 'Non-Teaching Staff'},
  {id: 'librarian', label: 'Librarian', group: 'Non-Teaching Staff'},
  {id: 'counsellor', label: 'Guidance Counsellor', group: 'Non-Teaching Staff'},
  {id: 'nurse', label: 'School Nurse / Health', group: 'Non-Teaching Staff'},
  {id: 'transport_security', label: 'Transport / Gate / Estate', group: 'Non-Teaching Staff'},
];

export const AdminSpecialistDesksPanel: React.FC<SpecialistDesksProps> = ({
  user,
  school,
  classes,
  branches,
  onNavigate,
  onSwitchAdminTab,
}) => {
  const [activeDesk, setActiveDesk] = useState<DeskId>('exams_officer');
  const [overview, setOverview] = useState<AdminCommandOverview | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [hierarchy, setHierarchy] = useState<OrgHierarchyNode[]>([]);
  const [exams, setExams] = useState<ExamTimetableEntry[]>([]);
  const [curriculumMap, setCurriculumMap] = useState<CurriculumMapEntry[]>([]);
  const [visitors, setVisitors] = useState<FrontOfficeVisitor[]>([]);
  const [enquiries, setEnquiries] = useState<FrontOfficeEnquiry[]>([]);
  const [tickets, setTickets] = useState<ItHelpdeskTicket[]>([]);
  const [counsellorNotes, setCounsellorNotes] = useState<CounsellorCaseNote[]>([]);
  const [counsellorDenied, setCounsellorDenied] = useState('');
  const [clinicVisits, setClinicVisits] = useState<NurseClinicVisit[]>([]);
  const [clinicDenied, setClinicDenied] = useState('');
  const [transportLogs, setTransportLogs] = useState<TransportGateLog[]>([]);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Form states
  const [exClassId, setExClassId] = useState(classes[0]?.id ?? '');
  const [exSubject, setExSubject] = useState('');
  const [exDate, setExDate] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [exStart, setExStart] = useState('09:00');
  const [exEnd, setExEnd] = useState('11:00');
  const [exHall, setExHall] = useState('Assembly Exam Hall A');
  const [exInvig, setExInvig] = useState('');

  const [cmLevel, setCmLevel] = useState<SchoolLevel>('Primary');
  const [cmCurr, setCmCurr] = useState<ClassCurriculum>('GES');
  const [cmSubj, setCmSubj] = useState('');
  const [cmCode, setCmCode] = useState('');
  const [cmStrand, setCmStrand] = useState('');

  const [visName, setVisName] = useState('');
  const [visPhone, setVisPhone] = useState('');
  const [visOrg, setVisOrg] = useState('');
  const [visPurpose, setVisPurpose] = useState('');
  const [visHost, setVisHost] = useState('Head / Principal');

  const [enqType, setEnqType] = useState<FrontOfficeEnquiry['entryType']>('enquiry');
  const [enqContact, setEnqContact] = useState('');
  const [enqSubject, setEnqSubject] = useState('');
  const [enqSummary, setEnqSummary] = useState('');

  const [tktCategory, setTktCategory] = useState<ItHelpdeskTicket['category']>('Portal Access');
  const [tktPriority, setTktPriority] = useState<ItHelpdeskTicket['priority']>('medium');
  const [tktSubject, setTktSubject] = useState('');
  const [tktDesc, setTktDesc] = useState('');
  const [resetUserId, setResetUserId] = useState('');
  const [resetNewPass, setResetNewPass] = useState('ResetPass#2026');

  const [cnsStudentId, setCnsStudentId] = useState('');
  const [cnsCat, setCnsCat] = useState<CounsellorCaseNote['caseCategory']>('Wellbeing');
  const [cnsRisk, setCnsRisk] = useState<CounsellorCaseNote['riskLevel']>('low');
  const [cnsSummary, setCnsSummary] = useState('');
  const [cnsRef, setCnsRef] = useState('');

  const [nrsStudentId, setNrsStudentId] = useState('');
  const [nrsSymptoms, setNrsSymptoms] = useState('');
  const [nrsAllergy, setNrsAllergy] = useState('None reported');
  const [nrsVacc, setNrsVacc] = useState('');
  const [nrsTreatment, setNrsTreatment] = useState('');

  const [trType, setTrType] = useState<TransportGateLog['logType']>('bus_route');
  const [trRoute, setTrRoute] = useState('');
  const [trBadge, setTrBadge] = useState('');
  const [trOfficer, setTrOfficer] = useState('');
  const [trCount, setTrCount] = useState('28');

  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);
  const canResetPasswords = user.role === 'school_admin' || user.role === 'head_principal';

  const loadDesks = useCallback(async () => {
    try {
      const [ov, stu, org, ex, cm, fo, tk, tr] = await Promise.all([
        apiJson<AdminCommandOverview>('/api/admin/overview', {schoolId: school.id}),
        apiJson<Student[]>('/api/students', {schoolId: school.id}),
        apiJson<OrgHierarchyNode[]>('/api/admin/hierarchy', {schoolId: school.id}),
        apiJson<ExamTimetableEntry[]>('/api/admin/exams', {schoolId: school.id}),
        apiJson<CurriculumMapEntry[]>('/api/admin/curriculum-map', {schoolId: school.id}),
        apiJson<{visitors: FrontOfficeVisitor[]; enquiries: FrontOfficeEnquiry[]}>('/api/admin/front-office', {schoolId: school.id}),
        apiJson<ItHelpdeskTicket[]>('/api/admin/it-tickets', {schoolId: school.id}),
        apiJson<TransportGateLog[]>('/api/admin/transport-gate', {schoolId: school.id}),
      ]);
      setOverview(ov.data);
      setStudents(stu.data);
      setHierarchy(org.data);
      setExams(ex.data);
      setCurriculumMap(cm.data);
      setVisitors(fo.data.visitors);
      setEnquiries(fo.data.enquiries);
      setTickets(tk.data);
      setTransportLogs(tr.data);

      if (classes.length > 0 && !exClassId) setExClassId(classes[0].id);
      if (stu.data.length > 0) {
        if (!cnsStudentId) setCnsStudentId(stu.data[0].id);
        if (!nrsStudentId) setNrsStudentId(stu.data[0].id);
      }
      const nonProp = org.data.find((u) => u.role !== 'proprietor' && u.role !== 'school_owner');
      if (nonProp && !resetUserId) setResetUserId(nonProp.userId);

      // Confidential scopes (handle 403 cleanly)
      try {
        const cns = await apiJson<CounsellorCaseNote[]>('/api/admin/counsellor-notes', {schoolId: school.id});
        setCounsellorNotes(cns.data);
        setCounsellorDenied('');
      } catch (err) {
        setCounsellorDenied(err instanceof Error ? err.message : 'Restricted to Guidance Counsellor & Leadership');
      }
      try {
        const cln = await apiJson<NurseClinicVisit[]>('/api/admin/clinic-visits', {schoolId: school.id});
        setClinicVisits(cln.data);
        setClinicDenied('');
      } catch (err) {
        setClinicDenied(err instanceof Error ? err.message : 'Restricted to School Nurse & Leadership');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to load specialist desks');
    }
  }, [school.id, classes, exClassId, cnsStudentId, nrsStudentId, resetUserId]);

  useEffect(() => {
    loadDesks();
  }, [loadDesks]);

  const handleAddExam = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/exams', {
        method: 'POST',
        body: {
          classId: exClassId,
          subject: exSubject,
          examDate: exDate,
          startTime: exStart,
          endTime: exEnd,
          hallName: exHall,
          invigilatorName: exInvig,
        },
      });
      setExSubject('');
      setExInvig('');
      setFeedback('Exam timetable slot and invigilator scheduled.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to schedule exam');
    }
  };

  const handleExamMarkWindow = async (id: string, markEntryStatus: ExamTimetableEntry['markEntryStatus']) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/exams/${id}`, {method: 'PATCH', body: {markEntryStatus}});
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update mark window');
    }
  };

  const handleAddCurriculumMap = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/curriculum-map', {
        method: 'POST',
        body: {
          level: cmLevel,
          curriculum: cmCurr,
          subject: cmSubj,
          standardCode: cmCode,
          strandTitle: cmStrand,
          termLabel: school.activeTerm,
        },
      });
      setCmSubj('');
      setCmCode('');
      setCmStrand('');
      setFeedback('Curriculum standard mapped cleanly.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to map curriculum strand');
    }
  };

  const handleCheckInVisitor = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/front-office/visitors', {
        method: 'POST',
        body: {visitorName: visName, phone: visPhone, organization: visOrg, purpose: visPurpose, hostStaffName: visHost},
      });
      setVisName('');
      setVisPhone('');
      setVisOrg('');
      setVisPurpose('');
      setFeedback('Visitor checked in and badge issued.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Visitor check-in failed');
    }
  };

  const handleCheckOutVisitor = async (id: string) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/front-office/visitors/${id}/checkout`, {method: 'PATCH'});
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Visitor checkout failed');
    }
  };

  const handleAddEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/front-office/enquiries', {
        method: 'POST',
        body: {entryType: enqType, contactName: enqContact, subject: enqSubject, summary: enqSummary},
      });
      setEnqContact('');
      setEnqSubject('');
      setEnqSummary('');
      setFeedback('Front office log saved.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log front office item');
    }
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/it-tickets', {
        method: 'POST',
        body: {category: tktCategory, priority: tktPriority, subject: tktSubject, description: tktDesc},
      });
      setTktSubject('');
      setTktDesc('');
      setFeedback('IT helpdesk ticket logged.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create ticket');
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const {data} = await apiJson<{targetEmail: string}>('/api/admin/it/reset-password', {
        method: 'POST',
        body: {targetUserId: resetUserId, newPassword: resetNewPass},
      });
      setFeedback(`Issued temporary password reset for ${data.targetEmail}.`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Password reset failed');
    }
  };

  const handleAddCounsellorNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/counsellor-notes', {
        method: 'POST',
        body: {studentId: cnsStudentId, caseCategory: cnsCat, riskLevel: cnsRisk, summary: cnsSummary, referralTo: cnsRef},
      });
      setCnsSummary('');
      setCnsRef('');
      setFeedback('Confidential safeguarding/counselling note encrypted & stored.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save counselling note');
    }
  };

  const handleAddClinicVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/clinic-visits', {
        method: 'POST',
        body: {
          studentId: nrsStudentId,
          symptoms: nrsSymptoms,
          allergyAlert: nrsAllergy,
          vaccinationNote: nrsVacc,
          treatmentGiven: nrsTreatment,
          parentNotified: true,
        },
      });
      setNrsSymptoms('');
      setNrsVacc('');
      setNrsTreatment('');
      setFeedback('Clinic visit recorded cleanly.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to record clinic visit');
    }
  };

  const handleAddTransportLog = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/transport-gate', {
        method: 'POST',
        body: {
          logType: trType,
          routeOrGateName: trRoute,
          vehicleOrBadge: trBadge,
          driverOrOfficer: trOfficer,
          studentsCount: Number(trCount) || 0,
        },
      });
      setTrRoute('');
      setTrBadge('');
      setTrOfficer('');
      setFeedback('Transport / gate security entry logged.');
      await loadDesks();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log entry');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
      {/* Left Desk Switcher (All 5 Teaching + 10 Non-Teaching Desks) */}
      <aside className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-3 space-y-4">
        {(['Teaching Staff', 'Non-Teaching Staff'] as const).map((group) => (
          <div key={group} className="space-y-1">
            <div className="px-2.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">{group}</div>
            {DESK_LIST.filter((d) => d.group === group).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => setActiveDesk(d.id)}
                className={`w-full text-left rounded-lg px-3 py-2 text-xs font-semibold transition-colors ${
                  activeDesk === d.id
                    ? 'bg-blue-700 text-white dark:bg-blue-600'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        ))}
      </aside>

      {/* Right Desk Workspace */}
      <div className="lg:col-span-3 space-y-4">
        {errorMsg && (
          <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-2.5 text-xs font-medium text-red-800 dark:text-red-200">
            {errorMsg}
          </div>
        )}
        {feedback && (
          <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
            {feedback}
          </div>
        )}

        {/* Teaching Desks */}
        {(activeDesk === 'teacher' || activeDesk === 'form_teacher' || activeDesk === 'hod') && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <BookOpen className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              {DESK_LIST.find((d) => d.id === activeDesk)?.label} Workspace
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              {activeDesk === 'teacher' &&
                'Direct access to class registers, lesson planning, gradebook, assignments, quizzes, timetable view, and parent messaging.'}
              {activeDesk === 'form_teacher' &&
                'Form Teacher oversight: learner welfare summaries, report card comments, parent meeting scheduling, and daily roll call tracking.'}
              {activeDesk === 'hod' &&
                'Head of Department desk: scheme-of-work approval queue, mark moderation across subjects, departmental analytics, and teacher workload balancing.'}
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <button type="button" onClick={() => onNavigate('teacher_hub')} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]">
                <div className="font-bold text-slate-900 dark:text-white">Open Teachers Hub</div>
                <div className="text-slate-500 dark:text-slate-400 mt-1">Registers, Lesson Notes & Live A/V</div>
              </button>
              <button type="button" onClick={() => onNavigate('grades')} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]">
                <div className="font-bold text-slate-900 dark:text-white">Gradebook & Moderation</div>
                <div className="text-slate-500 dark:text-slate-400 mt-1">Scores, form remarks & PDF report cards</div>
              </button>
              <button type="button" onClick={() => onSwitchAdminTab('command')} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]">
                <div className="font-bold text-slate-900 dark:text-white">Scheme & Leave Approvals</div>
                <div className="text-slate-500 dark:text-slate-400 mt-1">E-sign departmental requests</div>
              </button>
            </div>
            <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
              <div className="font-bold text-slate-800 dark:text-slate-200 mb-2">Department Staff Roster ({hierarchy.filter((h) => h.role === 'teacher').length} Teachers)</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {hierarchy.filter((h) => h.role === 'teacher' || h.role === 'proctor').map((t) => (
                  <div key={t.userId} className="rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2 flex justify-between">
                    <span><strong>{t.fullName}</strong> · {t.designation || t.role}</span>
                    <span className="text-slate-500 dark:text-slate-400">{t.department}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Exams Officer Desk */}
        {activeDesk === 'exams_officer' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <ClipboardList className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Exams Officer — Exam Timetabling, Invigilation & Mark Windows
            </h3>
            {isLeadership || user.role === 'proctor' || user.role === 'teacher' ? (
              <form onSubmit={handleAddExam} className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <select value={exClassId} onChange={(e) => setExClassId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <input required value={exSubject} onChange={(e) => setExSubject(e.target.value)} placeholder="Subject" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <input type="date" value={exDate} onChange={(e) => setExDate(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
                <div className="grid grid-cols-2 gap-1">
                  <input value={exStart} onChange={(e) => setExStart(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
                  <input value={exEnd} onChange={(e) => setExEnd(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
                </div>
                <input required value={exHall} onChange={(e) => setExHall(e.target.value)} placeholder="Exam Hall" className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <input required value={exInvig} onChange={(e) => setExInvig(e.target.value)} placeholder="Lead Invigilator" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold px-3 py-2 whitespace-nowrap">
                  Schedule Exam
                </button>
              </form>
            ) : null}
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {exams.map((ex) => (
                <div key={ex.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{ex.className} · {ex.subject}</div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono">
                      {ex.examDate} ({ex.startTime}–{ex.endTime}) · {ex.hallName} · Invigilator: {ex.invigilatorName}
                    </div>
                  </div>
                  <select
                    disabled={!isLeadership && user.role !== 'proctor'}
                    value={ex.markEntryStatus}
                    onChange={(e) => handleExamMarkWindow(ex.id, e.target.value as ExamTimetableEntry['markEntryStatus'])}
                    className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 font-mono text-[11px] font-bold uppercase text-slate-800 dark:text-slate-100"
                  >
                    <option value="open">Marks Open</option>
                    <option value="locked">Marks Locked</option>
                    <option value="moderated">Moderated</option>
                    <option value="published">Published</option>
                  </select>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Curriculum Coordinator Desk */}
        {activeDesk === 'curriculum_coord' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Curriculum Coordinator — Standards & Strand Alignment</h3>
            <form onSubmit={handleAddCurriculumMap} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <select value={cmLevel} onChange={(e) => setCmLevel(e.target.value as SchoolLevel)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white">
                {['Nursery', 'KG', 'Primary', 'JHS', 'SHS', 'TVET'].map((l) => <option key={l} value={l}>{l}</option>)}
              </select>
              <select value={cmCurr} onChange={(e) => setCmCurr(e.target.value as ClassCurriculum)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white">
                <option value="GES">GES</option>
                <option value="International">International</option>
                <option value="TVET/Vocational">TVET/Vocational</option>
              </select>
              <input required value={cmSubj} onChange={(e) => setCmSubj(e.target.value)} placeholder="Subject" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
              <input required value={cmCode} onChange={(e) => setCmCode(e.target.value)} placeholder="Standard Code" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
              <input required value={cmStrand} onChange={(e) => setCmStrand(e.target.value)} placeholder="Strand / Unit Title" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
              <button type="submit" className="rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold px-3 py-2">
                Add Standard
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {curriculumMap.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      <span className="font-mono text-blue-700 dark:text-blue-400">{m.standardCode}</span> · {m.subject} ({m.level} · {m.curriculum})
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">{m.strandTitle} · {m.pacingWeeks}</div>
                  </div>
                  <span className="font-mono text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-400">{m.coverageStatus.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Head / Principal / Director */}
        {activeDesk === 'principal' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <Briefcase className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Head / Principal / Director Executive Desk
              </h3>
              <button
                type="button"
                disabled={!overview}
                onClick={() => overview && downloadBoardExecutiveReportPdf(school, overview, branches)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold px-3 py-1.5 whitespace-nowrap"
              >
                <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
                Generate Board Report PDF
              </button>
            </div>
            {overview && (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Learners</div>
                  <div className="text-lg font-bold text-slate-950 dark:text-white">{overview.totalEnrolledStudents}</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Attendance</div>
                  <div className="text-lg font-bold text-slate-950 dark:text-white">{overview.attendanceTodayPct}%</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Fee Rate</div>
                  <div className="text-lg font-bold text-emerald-700 dark:text-emerald-400">{overview.collectionRatePct}%</div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Pending Approvals</div>
                  <div className="text-lg font-bold text-amber-700 dark:text-amber-400">{overview.pendingApprovalsCount}</div>
                </div>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onNavigate('proprietor_hub')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">
                Proprietor Governance & Approvals →
              </button>
              <button type="button" onClick={() => onSwitchAdminTab('hierarchy')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">
                Branch & Org Chart →
              </button>
            </div>
          </div>
        )}

        {/* Registrar / Admissions */}
        {activeDesk === 'registrar' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white">Registrar & Admissions Records Desk</h3>
            <p className="text-slate-600 dark:text-slate-300">
              Manage online learner applications, offer letters, transfers, withdrawals, official transcripts, and student portal provisioning.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={() => onSwitchAdminTab('admissions')} className="rounded-lg bg-blue-700 text-white px-3 py-2 font-semibold">
                Open Admissions & Enrolment Pipeline
              </button>
              <button type="button" onClick={() => onNavigate('grades')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 font-semibold text-slate-700 dark:text-slate-200">
                Official Transcripts & Report Cards
              </button>
            </div>
          </div>
        )}

        {/* Secretary / Front Office */}
        {activeDesk === 'secretary' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Visitor Gate & Front Office Log
              </h3>
              <form onSubmit={handleCheckInVisitor} className="grid grid-cols-2 gap-2">
                <input required value={visName} onChange={(e) => setVisName(e.target.value)} placeholder="Visitor full name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <input value={visPhone} onChange={(e) => setVisPhone(e.target.value)} placeholder="Phone" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
                <input value={visOrg} onChange={(e) => setVisOrg(e.target.value)} placeholder="Organization / Parent" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <input required value={visHost} onChange={(e) => setVisHost(e.target.value)} placeholder="Host Staff" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <input required value={visPurpose} onChange={(e) => setVisPurpose(e.target.value)} placeholder="Purpose of visit" className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="col-span-2 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-2">
                  Check In Visitor & Print Badge
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {visitors.map((v) => (
                  <div key={v.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white"><span className="font-mono text-blue-700 dark:text-blue-400">{v.badgeNumber}</span> · {v.visitorName}</div>
                      <div className="text-slate-500 dark:text-slate-400">{v.purpose} · Seeing {v.hostStaffName}</div>
                    </div>
                    {v.status === 'on_site' ? (
                      <button type="button" onClick={() => handleCheckOutVisitor(v.id)} className="rounded bg-slate-900 dark:bg-blue-600 text-white px-2.5 py-1 font-semibold whitespace-nowrap">
                        Check Out
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-500">Checked Out</span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <PhoneCall className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                Enquiries, Correspondence & Meeting Minutes
              </h3>
              <form onSubmit={handleAddEnquiry} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select value={enqType} onChange={(e) => setEnqType(e.target.value as FrontOfficeEnquiry['entryType'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="enquiry">Call / Parent Enquiry</option>
                    <option value="correspondence">Official Correspondence</option>
                    <option value="minutes">Meeting Minutes</option>
                  </select>
                  <input required value={enqContact} onChange={(e) => setEnqContact(e.target.value)} placeholder="Contact / Chair" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                </div>
                <input required value={enqSubject} onChange={(e) => setEnqSubject(e.target.value)} placeholder="Subject / Letter Ref" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <textarea required rows={2} value={enqSummary} onChange={(e) => setEnqSummary(e.target.value)} placeholder="Notes or filing summary..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-semibold py-2">
                  Save Record
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {enquiries.map((e) => (
                  <div key={e.id} className="py-2">
                    <div className="font-bold text-slate-900 dark:text-white">[{e.entryType.toUpperCase()}] {e.subject}</div>
                    <div className="text-slate-500 dark:text-slate-400">{e.contactName} — {e.summary}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* IT Officer / System Administrator */}
        {activeDesk === 'it_admin' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <Cpu className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                IT Helpdesk Ticketing & LMS Support
              </h3>
              <form onSubmit={handleCreateTicket} className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <select value={tktCategory} onChange={(e) => setTktCategory(e.target.value as ItHelpdeskTicket['category'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="Hardware">Hardware</option>
                    <option value="Network">Network</option>
                    <option value="Portal Access">Portal Access</option>
                    <option value="LMS Config">LMS Config</option>
                    <option value="Integration">Integration</option>
                  </select>
                  <select value={tktPriority} onChange={(e) => setTktPriority(e.target.value as ItHelpdeskTicket['priority'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                    <option value="critical">Critical</option>
                  </select>
                </div>
                <input required value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} placeholder="Ticket subject" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <textarea required rows={2} value={tktDesc} onChange={(e) => setTktDesc(e.target.value)} placeholder="Technical details..." className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                <button type="submit" className="w-full rounded-lg bg-blue-700 text-white font-semibold py-2">Submit IT Ticket</button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {tickets.map((t) => (
                  <div key={t.id} className="py-2 flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white"><span className="font-mono text-blue-700 dark:text-blue-400">{t.ticketNo}</span> · {t.subject}</div>
                      <div className="text-slate-500 dark:text-slate-400">{t.category} · {t.priority.toUpperCase()} · {t.status}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-3">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <Lock className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Password Reset & System Security
              </h3>
              {canResetPasswords ? (
                <form onSubmit={handleResetPassword} className="space-y-2">
                  <select value={resetUserId} onChange={(e) => setResetUserId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    {hierarchy.filter((u) => u.role !== 'proprietor' && u.role !== 'school_owner').map((u) => (
                      <option key={u.userId} value={u.userId}>{u.fullName} ({u.email})</option>
                    ))}
                  </select>
                  <input required minLength={6} value={resetNewPass} onChange={(e) => setResetNewPass(e.target.value)} placeholder="New temporary password" className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
                  <button type="submit" className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white font-semibold py-2">
                    Reset Staff Account Password
                  </button>
                </form>
              ) : (
                <p className="text-slate-500 dark:text-slate-400">Password resets are restricted to School Administrator (IT Office) and Head / Principal roles.</p>
              )}
              <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap gap-2">
                <button type="button" onClick={() => onSwitchAdminTab('automation')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">
                  SSO, 2FA, Backups & Plugins →
                </button>
                <button type="button" onClick={() => onSwitchAdminTab('hierarchy')} className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200">
                  RBAC Permissions →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bursar & Procurement Link */}
        {activeDesk === 'bursar_procurement' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              Accountant / Bursar & Procurement Store Keeper Desk
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              Launch the dedicated 24/7 Accounts/Bursary Hub for tuition collection, bank/MoMo reconciliation, purchase orders, stock reorder triggers, and GRA statutory compliance.
            </p>
            <button type="button" onClick={() => onNavigate('bursary_hub')} className="rounded-lg bg-blue-700 text-white px-4 py-2 font-semibold">
              Open Accounts / Bursary & Procurement Hub →
            </button>
          </div>
        )}

        {/* Librarian Link */}
        {activeDesk === 'librarian' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Library className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Librarian — Catalogue, Borrowing & Digital Resources
            </h3>
            <p className="text-slate-600 dark:text-slate-300">
              Manage physical textbooks, borrowing/returns, digital curriculum packs, and overdue borrower alerts.
            </p>
            <button type="button" onClick={() => onNavigate('library')} className="rounded-lg bg-blue-700 text-white px-4 py-2 font-semibold">
              Open Library Catalogue & Loans →
            </button>
          </div>
        )}

        {/* Guidance Counsellor / Welfare Officer (Confidential) */}
        {activeDesk === 'counsellor' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Shield className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Guidance Counsellor & Safeguarding Case Notes (Confidential)
            </h3>
            {counsellorDenied ? (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-amber-800 dark:text-amber-200">
                {counsellorDenied}
              </div>
            ) : (
              <>
                <form onSubmit={handleAddCounsellorNote} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={cnsStudentId} onChange={(e) => setCnsStudentId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.className})</option>)}
                  </select>
                  <select value={cnsCat} onChange={(e) => setCnsCat(e.target.value as CounsellorCaseNote['caseCategory'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="Wellbeing">Wellbeing</option>
                    <option value="Academic Stress">Academic Stress</option>
                    <option value="Safeguarding">Safeguarding</option>
                    <option value="Family Support">Family Support</option>
                    <option value="Career Guidance">Career Guidance</option>
                  </select>
                  <select value={cnsRisk} onChange={(e) => setCnsRisk(e.target.value as CounsellorCaseNote['riskLevel'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    <option value="low">Low Risk</option>
                    <option value="moderate">Moderate Risk</option>
                    <option value="high">High Risk</option>
                  </select>
                  <input value={cnsRef} onChange={(e) => setCnsRef(e.target.value)} placeholder="Referral (e.g. Form Teacher / Parent Conference)" className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <button type="submit" className="rounded-lg bg-blue-700 text-white font-semibold px-3 py-2">Save Case Note</button>
                  <textarea required rows={2} value={cnsSummary} onChange={(e) => setCnsSummary(e.target.value)} placeholder="Confidential wellbeing summary & check-in plan..." className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                </form>
                <div className="space-y-2">
                  {counsellorNotes.map((n) => (
                    <div key={n.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                        <span>{n.studentName} ({n.className}) — {n.caseCategory}</span>
                        <span className={`font-mono uppercase ${n.riskLevel === 'high' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                          {n.riskLevel} risk
                        </span>
                      </div>
                      <p className="text-slate-600 dark:text-slate-300 mt-1">{n.summary}</p>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">Counsellor: {n.counsellorName} · Referral: {n.referralTo || 'Internal monitoring'}</div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* School Nurse / Health Officer */}
        {activeDesk === 'nurse' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <Stethoscope className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              School Nurse — Clinic Visits, Allergy Alerts & Vaccinations
            </h3>
            {clinicDenied ? (
              <div className="rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-3 text-amber-800 dark:text-amber-200">
                {clinicDenied}
              </div>
            ) : (
              <>
                <form onSubmit={handleAddClinicVisit} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select value={nrsStudentId} onChange={(e) => setNrsStudentId(e.target.value)} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                    {students.map((s) => <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.className})</option>)}
                  </select>
                  <input required value={nrsSymptoms} onChange={(e) => setNrsSymptoms(e.target.value)} placeholder="Symptoms / Complaint" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <input value={nrsAllergy} onChange={(e) => setNrsAllergy(e.target.value)} placeholder="Allergy Alert" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <input required value={nrsTreatment} onChange={(e) => setNrsTreatment(e.target.value)} placeholder="Treatment / First Aid Given" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <input value={nrsVacc} onChange={(e) => setNrsVacc(e.target.value)} placeholder="Vaccination record note" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
                  <button type="submit" className="rounded-lg bg-emerald-700 text-white font-semibold px-3 py-2">Log Clinic Visit</button>
                </form>
                <div className="space-y-2">
                  {clinicVisits.map((v) => (
                    <div key={v.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                      <div className="flex justify-between font-bold text-slate-900 dark:text-white">
                        <span className="flex items-center gap-1.5">
                          <HeartPulse className="w-3.5 h-3.5 text-red-600" aria-hidden="true" />
                          {v.studentName} ({v.className}) — {v.symptoms}
                        </span>
                        <span className="font-mono text-slate-500">{v.visitDate}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 mt-1">
                        Treatment: {v.treatmentGiven} · Allergy: <strong className="text-red-700 dark:text-red-400">{v.allergyAlert}</strong>
                        {v.vaccinationNote ? ` · Vaccination: ${v.vaccinationNote}` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        )}

        {/* Transport, Security & Maintenance */}
        {activeDesk === 'transport_security' && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
                <Bus className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Transport Routes, Gate Security & Maintenance Checklists
              </h3>
              <button type="button" onClick={() => onSwitchAdminTab('command')} className="text-blue-700 dark:text-blue-400 font-semibold hover:underline">
                Facility Work Orders →
              </button>
            </div>
            <form onSubmit={handleAddTransportLog} className="grid grid-cols-2 sm:grid-cols-6 gap-2">
              <select value={trType} onChange={(e) => setTrType(e.target.value as TransportGateLog['logType'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
                <option value="bus_route">School Bus Route</option>
                <option value="gate_security">Gate Security Log</option>
              </select>
              <input required value={trRoute} onChange={(e) => setTrRoute(e.target.value)} placeholder="Route / Gate Name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
              <input value={trBadge} onChange={(e) => setTrBadge(e.target.value)} placeholder="Bus Plate / Gate" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
              <input required value={trOfficer} onChange={(e) => setTrOfficer(e.target.value)} placeholder="Driver / Officer" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
              <input type="number" value={trCount} onChange={(e) => setTrCount(e.target.value)} placeholder="Students" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
              <button type="submit" className="rounded-lg bg-blue-700 text-white font-semibold px-3 py-2">Log Entry</button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {transportLogs.map((t) => (
                <div key={t.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      [{t.logType === 'bus_route' ? 'BUS' : 'GATE'}] {t.routeOrGateName} ({t.vehicleOrBadge})
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">Officer/Driver: {t.driverOrOfficer} · Learners: {t.studentsCount} · {t.notes}</div>
                  </div>
                  <span className="font-mono text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-400">{t.status.replace('_', ' ')}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
