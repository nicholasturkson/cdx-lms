import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Download,
  FileCheck2,
  Mail,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import type {
  AdminCommandOverview,
  ApprovalWorkflowItem,
  AuditLogEntry,
  DisciplineIncident,
  FacilityAsset,
  MaintenanceWorkOrder,
  School,
  SchoolBranch,
  Student,
  TimetableClash,
  UnifiedMessageRecord,
  UserRole,
} from '../../../shared/types';
import {apiJson} from '../../lib/api';
import {downloadBoardExecutiveReportPdf} from '../../lib/pdfReportCard';

interface CommandCentreProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
  branches: SchoolBranch[];
  onNavigate: (tab: string) => void;
}

type CommandSection = 'overview' | 'approvals' | 'inbox' | 'facilities' | 'discipline' | 'audit';

const INBOX_TEMPLATES: Record<string, {subject: string; body: string}> = {
  'Fee Reminder': {
    subject: 'Term Fee Settlement Reminder',
    body: 'Dear Parent/Guardian, kindly review your ward term fee balance on the Parent Hub and settle via Bank Transfer or MTN MoMo.',
  },
  'PTA Meeting': {
    subject: 'Notice of General PTA & Academic Briefing',
    body: 'All parents and guardians are invited to the termly PTA briefing at the Main Assembly Hall at 9:00 AM.',
  },
  'Exam Readiness': {
    subject: 'End-of-Term Examination Timetable Released',
    body: 'Learners should verify their subject slots and examination hall assignments via the Student Portal.',
  },
  'Staff Circular': {
    subject: 'Staff Briefing & Moderation Deadline',
    body: 'All Heads of Department and Teaching Staff are reminded to complete mark moderation before Friday 4:00 PM.',
  },
};

export const AdminCommandCentrePanel: React.FC<CommandCentreProps> = ({user, school, branches, onNavigate}) => {
  const [section, setSection] = useState<CommandSection>('overview');
  const [branchFilter, setBranchFilter] = useState<string>('');
  const [overview, setOverview] = useState<AdminCommandOverview | null>(null);
  const [clashes, setClashes] = useState<TimetableClash[]>([]);
  const [approvals, setApprovals] = useState<ApprovalWorkflowItem[]>([]);
  const [messages, setMessages] = useState<UnifiedMessageRecord[]>([]);
  const [assets, setAssets] = useState<FacilityAsset[]>([]);
  const [workOrders, setWorkOrders] = useState<MaintenanceWorkOrder[]>([]);
  const [incidents, setIncidents] = useState<DisciplineIncident[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [auditValid, setAuditValid] = useState<boolean>(true);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Form states
  const [wfType, setWfType] = useState<ApprovalWorkflowItem['requestType']>('purchase');
  const [wfTitle, setWfTitle] = useState('');
  const [wfDept, setWfDept] = useState('Administration');
  const [wfAmount, setWfAmount] = useState('0');
  const [wfSummary, setWfSummary] = useState('');
  const [eSignName, setESignName] = useState(user.fullName);

  const [msgChannel, setMsgChannel] = useState<UnifiedMessageRecord['channel']>('WhatsApp');
  const [msgTemplate, setMsgTemplate] = useState('Fee Reminder');
  const [msgGroup, setMsgGroup] = useState('Parents');
  const [msgRecipient, setMsgRecipient] = useState('All Class Guardians');
  const [msgContact, setMsgContact] = useState('+233244000000');
  const [msgSubject, setMsgSubject] = useState(INBOX_TEMPLATES['Fee Reminder'].subject);
  const [msgBody, setMsgBody] = useState(INBOX_TEMPLATES['Fee Reminder'].body);

  const [assetCode, setAssetCode] = useState('');
  const [assetName, setAssetName] = useState('');
  const [assetType, setAssetType] = useState<FacilityAsset['assetType']>('Room');
  const [assetLoc, setAssetLoc] = useState('');
  const [assetCap, setAssetCap] = useState('40');

  const [woAssetId, setWoAssetId] = useState('');
  const [woTitle, setWoTitle] = useState('');
  const [woPriority, setWoPriority] = useState<MaintenanceWorkOrder['priority']>('medium');
  const [woCost, setWoCost] = useState('250');

  const [discStudentId, setDiscStudentId] = useState('');
  const [discCategory, setDiscCategory] = useState<DisciplineIncident['category']>('Conduct');
  const [discSeverity, setDiscSeverity] = useState<DisciplineIncident['severity']>('minor');
  const [discTitle, setDiscTitle] = useState('');
  const [discDesc, setDiscDesc] = useState('');
  const [discAction, setDiscAction] = useState('');
  const [discNotifyParent, setDiscNotifyParent] = useState(true);

  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);

  const loadAll = useCallback(async () => {
    try {
      const qs = branchFilter ? `?branchId=${encodeURIComponent(branchFilter)}` : '';
      const [ov, cl, wf, ms, fac, inc, stu, aud] = await Promise.all([
        apiJson<AdminCommandOverview>(`/api/admin/overview${qs}`, {schoolId: school.id}),
        apiJson<TimetableClash[]>('/api/admin/timetable-clashes', {schoolId: school.id}),
        apiJson<ApprovalWorkflowItem[]>('/api/admin/approvals', {schoolId: school.id}),
        apiJson<UnifiedMessageRecord[]>('/api/admin/messages', {schoolId: school.id}),
        apiJson<{assets: FacilityAsset[]; workOrders: MaintenanceWorkOrder[]}>('/api/admin/facilities', {schoolId: school.id}),
        apiJson<DisciplineIncident[]>('/api/admin/discipline', {schoolId: school.id}),
        apiJson<Student[]>('/api/students', {schoolId: school.id}),
        apiJson<{chainVerification: {valid: boolean}; entries: AuditLogEntry[]}>('/api/audit-logs', {schoolId: school.id}),
      ]);
      setOverview(ov.data);
      setClashes(cl.data);
      setApprovals(wf.data);
      setMessages(ms.data);
      setAssets(fac.data.assets);
      setWorkOrders(fac.data.workOrders);
      setIncidents(inc.data);
      setStudents(stu.data);
      if (stu.data.length > 0 && !discStudentId) setDiscStudentId(stu.data[0].id);
      if (fac.data.assets.length > 0 && !woAssetId) setWoAssetId(fac.data.assets[0].id);
      setAuditEntries(aud.data.entries);
      setAuditValid(aud.data.chainVerification.valid);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load command centre metrics');
    }
  }, [school.id, branchFilter, discStudentId, woAssetId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSubmitWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    try {
      await apiJson('/api/admin/approvals', {
        method: 'POST',
        body: {
          branchId: branchFilter || null,
          requestType: wfType,
          title: wfTitle,
          department: wfDept,
          amountGhs: Number(wfAmount) || 0,
          summary: wfSummary,
        },
      });
      setWfTitle('');
      setWfSummary('');
      setWfAmount('0');
      setFeedback('Approval request routed cleanly into the sign-off chain.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to submit approval request');
    }
  };

  const handleDecideWorkflow = async (id: string, decision: 'approved' | 'rejected') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/approvals/${id}/decision`, {
        method: 'PATCH',
        body: {
          decision,
          eSignatureName: eSignName.trim() || user.fullName,
          decisionNote: decision === 'approved' ? 'Verified and e-signed via Administration Hub' : 'Returned for revision',
        },
      });
      setFeedback(`Workflow marked ${decision} with e-signature "${eSignName.trim() || user.fullName}".`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to apply workflow decision');
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/messages', {
        method: 'POST',
        body: {
          branchId: branchFilter || null,
          channel: msgChannel,
          recipientGroup: msgGroup,
          recipientName: msgRecipient,
          recipientContact: msgContact,
          templateName: msgTemplate,
          subject: msgSubject,
          body: msgBody,
        },
      });
      setFeedback(`${msgChannel} dispatch logged to ${msgRecipient}.`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to dispatch message');
    }
  };

  const handleAddAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/facilities/assets', {
        method: 'POST',
        body: {
          branchId: branchFilter || null,
          assetCode,
          name: assetName,
          assetType,
          location: assetLoc,
          capacity: Number(assetCap) || 0,
        },
      });
      setAssetCode('');
      setAssetName('');
      setAssetLoc('');
      setFeedback('Facility/asset registered.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add asset');
    }
  };

  const handleCreateWorkOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    const matchedAsset = assets.find((a) => a.id === woAssetId);
    try {
      await apiJson('/api/admin/facilities/work-orders', {
        method: 'POST',
        body: {
          branchId: branchFilter || null,
          assetId: matchedAsset?.id || null,
          assetName: matchedAsset?.name || 'Campus Facility',
          title: woTitle,
          priority: woPriority,
          estimatedCostGhs: Number(woCost) || 0,
        },
      });
      setWoTitle('');
      setFeedback('Maintenance work order opened.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to open work order');
    }
  };

  const handleResolveWorkOrder = async (id: string, status: 'in_progress' | 'resolved') => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/facilities/work-orders/${id}`, {
        method: 'PATCH',
        body: {status, resolutionNote: status === 'resolved' ? 'Completed and inspected' : 'Technician dispatched'},
      });
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update work order');
    }
  };

  const handleLogIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/discipline', {
        method: 'POST',
        body: {
          studentId: discStudentId,
          category: discCategory,
          severity: discSeverity,
          title: discTitle,
          description: discDesc,
          actionTaken: discAction,
          notifyParent: discNotifyParent,
        },
      });
      setDiscTitle('');
      setDiscDesc('');
      setDiscAction('');
      setFeedback('Incident recorded in discipline register.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to log discipline incident');
    }
  };

  const handleExportCommandCsv = () => {
    if (!overview) return;
    const rows = [
      ['Metric', 'Value'],
      ['School', school.name],
      ['Branch Filter', branchFilter || 'All Campuses'],
      ['Enrolled Learners', String(overview.totalEnrolledStudents)],
      ['Daily Attendance %', `${overview.attendanceTodayPct}%`],
      ['Fees Collected (GHS)', overview.feesCollectedGhs.toFixed(2)],
      ['Fees Outstanding (GHS)', overview.feesOutstandingGhs.toFixed(2)],
      ['Staff On Duty', `${overview.staffOnDutyCount}/${overview.totalStaffCount}`],
      ['Open Tickets', String(overview.openTicketsCount)],
      ['Pending Approvals', String(overview.pendingApprovalsCount)],
      ['Timetable Clashes', String(overview.timetableClashCount)],
      ['Expiring Certifications', String(overview.expiringCertificationsCount)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `admin-command-summary-${school.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const subTabs: Array<{id: CommandSection; label: string}> = [
    {id: 'overview', label: 'Live KPIs & Clashes'},
    {id: 'approvals', label: `Approvals (${approvals.filter((a) => a.status === 'pending').length})`},
    {id: 'inbox', label: 'Unified Inbox & Broadcasts'},
    {id: 'facilities', label: 'Facilities & Maintenance'},
    {id: 'discipline', label: 'Discipline & Escalations'},
    {id: 'audit', label: 'Audit Trail & Exports'},
  ];

  return (
    <div className="space-y-5">
      {/* Top Filter & Export Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300">
            <Building2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span>Campus Scope</span>
          </div>
          <select
            aria-label="Filter Command Centre by campus branch"
            value={branchFilter}
            onChange={(e) => setBranchFilter(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
          >
            <option value="">All Campuses ({branches.length || 1})</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>
                {b.code} — {b.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onNavigate('academics')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
            Timetable Manager
          </button>
          <button
            type="button"
            onClick={handleExportCommandCsv}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            Export CSV
          </button>
          <button
            type="button"
            disabled={!overview}
            onClick={() => overview && downloadBoardExecutiveReportPdf(school, overview, branches)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <FileCheck2 className="w-3.5 h-3.5" aria-hidden="true" />
            Board Report PDF
          </button>
        </div>
      </div>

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

      {/* 6 Command KPI Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Attendance Today</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {overview ? `${overview.attendanceTodayPct}%` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {overview ? `${overview.presentTodayCount}/${overview.markedTodayCount} present` : 'Loading...'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Active Enrolment</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {overview ? overview.totalEnrolledStudents : '—'}
          </div>
          <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {overview ? `${overview.pendingApplicationsCount} pending · ${overview.waitlistCount} wait` : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Fees Collected</div>
          <div className="mt-1.5 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
            {overview ? `GHS ${overview.feesCollectedGhs.toLocaleString('en-GH', {maximumFractionDigits: 0})}` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {overview ? `${overview.collectionRatePct}% collection rate` : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Open Tickets</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {overview ? overview.openTicketsCount : '—'}
          </div>
          <div className="mt-1 text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {overview ? `${overview.openIncidentsCount} discipline open` : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Staff On Duty</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {overview ? `${overview.staffOnDutyCount}/${overview.totalStaffCount}` : '—'}
          </div>
          <div className="mt-1 text-[11px] text-amber-700 dark:text-amber-400 font-mono tabular-nums">
            {overview ? `${overview.expiringCertificationsCount} expiring certs` : '—'}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4">
          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Approvals & Clashes</div>
          <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-950 dark:text-white">
            {overview ? overview.pendingApprovalsCount : '—'}
          </div>
          <div className={`mt-1 text-[11px] font-semibold font-mono tabular-nums ${clashes.length > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
            {clashes.length} timetable clashes
          </div>
        </div>
      </div>

      {/* Sub-Section Tab Strip */}
      <div className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2">
        {subTabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSection(t.id)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
              section === t.id
                ? 'bg-slate-900 text-white dark:bg-blue-600'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. Overview & Timetable Clashes */}
      {section === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Timetable Room, Teacher & Class Clash Detector
              </h3>
              <span className={`text-xs font-mono font-bold ${clashes.length > 0 ? 'text-red-700 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'}`}>
                {clashes.length === 0 ? '0 Clashes' : `${clashes.length} Detected`}
              </span>
            </div>
            {clashes.length === 0 ? (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-4 text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                <span>All rooms, teachers, and class periods across active schedules are conflict-free.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {clashes.map((c) => (
                  <div key={c.id} className="rounded-lg border border-red-200 dark:border-red-900/60 bg-red-50/70 dark:bg-red-950/30 p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-bold text-red-800 dark:text-red-300">
                      <span className="uppercase">{c.clashType} Clash · {c.resourceName}</span>
                      <span className="font-mono">{c.dayOfWeek} · {c.timeWindow}</span>
                    </div>
                    {c.slotDescriptions.map((desc, i) => (
                      <div key={i} className="text-slate-700 dark:text-slate-300 font-mono text-[11px]">• {desc}</div>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ClipboardCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Cross-Hub Operational Shortcuts
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('bursary_hub')}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]"
              >
                <div className="font-bold text-slate-900 dark:text-white">Accounts & Procurement</div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">Invoices, bank reconciliation & stock</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('proprietor_hub')}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]"
              >
                <div className="font-bold text-slate-900 dark:text-white">Proprietor Executive Hub</div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">Broadcasts, GES compliance & payroll release</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('students')}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]"
              >
                <div className="font-bold text-slate-900 dark:text-white">Bulk Import & Export</div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">CSV learner migration & Act 843 flags</div>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('library')}
                className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 text-left hover:bg-slate-50 dark:hover:bg-[#161F33]"
              >
                <div className="font-bold text-slate-900 dark:text-white">School Library Catalogue</div>
                <div className="text-slate-500 dark:text-slate-400 mt-0.5">Book loans, overdue alerts & resources</div>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Task & Approval Workflows with Routing & E-Signatures */}
      {section === 'approvals' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={handleSubmitWorkflow} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Submit Workflow Request</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Request Type</label>
              <select
                value={wfType}
                onChange={(e) => setWfType(e.target.value as ApprovalWorkflowItem['requestType'])}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="purchase">Purchase Request</option>
                <option value="leave">Leave Request</option>
                <option value="certificate">Certificate / Transcript Release</option>
                <option value="transfer">Student Transfer / Withdrawal</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Title</label>
              <input
                required
                value={wfTitle}
                onChange={(e) => setWfTitle(e.target.value)}
                placeholder="e.g. Science Lab Microscope Servicing"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Department</label>
                <input
                  value={wfDept}
                  onChange={(e) => setWfDept(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Value (GHS)</label>
                <input
                  type="number"
                  min={0}
                  value={wfAmount}
                  onChange={(e) => setWfAmount(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Details</label>
              <textarea
                required
                rows={3}
                value={wfSummary}
                onChange={(e) => setWfSummary(e.target.value)}
                placeholder="Justification and routing notes..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 text-white font-semibold py-2 text-xs whitespace-nowrap"
            >
              Route for Approval
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Routing Queue & Digital E-Signatures</h3>
              <div className="flex items-center gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">E-Signature Name:</span>
                <input
                  value={eSignName}
                  onChange={(e) => setESignName(e.target.value)}
                  className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="space-y-2.5">
              {approvals.map((wf) => (
                <div key={wf.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 text-xs space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-bold text-slate-900 dark:text-white">
                      {wf.title} <span className="font-mono text-slate-500 dark:text-slate-400">· {wf.requestType.toUpperCase()}</span>
                    </div>
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        wf.status === 'approved'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : wf.status === 'rejected'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {wf.status} · {wf.currentStep}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{wf.summary}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    <span>
                      By {wf.requesterName} ({wf.department}) · Route: {wf.routeChain.join(' -> ')}
                      {wf.amountGhs > 0 ? ` · GHS ${wf.amountGhs.toFixed(2)}` : ''}
                    </span>
                    {wf.eSignatureName ? (
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        Signed: {wf.eSignatureName} ({wf.eSignedAt?.slice(0, 10)})
                      </span>
                    ) : isLeadership ? (
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleDecideWorkflow(wf.id, 'approved')}
                          className="rounded bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                        >
                          Approve & E-Sign
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecideWorkflow(wf.id, 'rejected')}
                          className="rounded border border-red-300 dark:border-red-800 px-2.5 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300 whitespace-nowrap shrink-0"
                        >
                          Reject
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 3. Unified Inbox & Broadcasts */}
      {section === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={handleSendMessage} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Mail className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                Unified Multi-Channel Dispatch
              </h3>
              <button
                type="button"
                onClick={() => onNavigate('proprietor_hub')}
                className="text-[11px] font-semibold text-blue-700 dark:text-blue-400 hover:underline"
              >
                Notice Broadcasts →
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Channel</label>
                <select
                  value={msgChannel}
                  onChange={(e) => setMsgChannel(e.target.value as UnifiedMessageRecord['channel'])}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS</option>
                  <option value="Email">Email</option>
                  <option value="In-App">In-App</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-600 dark:text-slate-300 mb-1">Template</label>
                <select
                  value={msgTemplate}
                  onChange={(e) => {
                    const tpl = e.target.value;
                    setMsgTemplate(tpl);
                    if (INBOX_TEMPLATES[tpl]) {
                      setMsgSubject(INBOX_TEMPLATES[tpl].subject);
                      setMsgBody(INBOX_TEMPLATES[tpl].body);
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
                >
                  {Object.keys(INBOX_TEMPLATES).map((k) => (
                    <option key={k} value={k}>{k}</option>
                  ))}
                  <option value="Custom">Custom</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <input
                required
                value={msgGroup}
                onChange={(e) => setMsgGroup(e.target.value)}
                placeholder="Audience Group"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
              <input
                required
                value={msgRecipient}
                onChange={(e) => setMsgRecipient(e.target.value)}
                placeholder="Recipient Name"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              />
            </div>
            <input
              value={msgContact}
              onChange={(e) => setMsgContact(e.target.value)}
              placeholder="Phone or Email"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
            />
            <input
              required
              value={msgSubject}
              onChange={(e) => setMsgSubject(e.target.value)}
              placeholder="Subject"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <textarea
              required
              rows={3}
              value={msgBody}
              onChange={(e) => setMsgBody(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 text-white font-semibold py-2 text-xs whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5" aria-hidden="true" />
              Send via {msgChannel}
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Communication Log (Email / SMS / WhatsApp / In-App)</h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {messages.map((m) => (
                <div key={m.id} className="py-2.5 text-xs space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      [{m.channel}] {m.subject}
                    </span>
                    <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {m.recipientName} ({m.recipientGroup}) · {m.createdAt.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{m.body}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 4. Facilities & Maintenance */}
      {section === 'facilities' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Facilities, Labs & Device Assets</h3>
            {isLeadership && (
              <form onSubmit={handleAddAsset} className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <input
                  required
                  value={assetCode}
                  onChange={(e) => setAssetCode(e.target.value)}
                  placeholder="Code (LAB-02)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                />
                <input
                  required
                  value={assetName}
                  onChange={(e) => setAssetName(e.target.value)}
                  placeholder="Room / Device Name"
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <select
                  value={assetType}
                  onChange={(e) => setAssetType(e.target.value as FacilityAsset['assetType'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="Room">Room</option>
                  <option value="Lab">Lab</option>
                  <option value="Device">Device</option>
                  <option value="Vehicle">Vehicle</option>
                  <option value="Equipment">Equipment</option>
                </select>
                <button type="submit" className="rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold px-3 py-1.5 whitespace-nowrap">
                  Add Asset
                </button>
                <input
                  required
                  value={assetLoc}
                  onChange={(e) => setAssetLoc(e.target.value)}
                  placeholder="Campus Location"
                  className="col-span-2 sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="number"
                  value={assetCap}
                  onChange={(e) => setAssetCap(e.target.value)}
                  placeholder="Capacity"
                  className="col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                />
              </form>
            )}
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {assets.map((a) => (
                <div key={a.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">
                      <span className="font-mono text-blue-700 dark:text-blue-400">{a.assetCode}</span> · {a.name}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {a.assetType} · {a.location} ({a.branchName}) · Cap: {a.capacity}
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[11px] font-bold uppercase ${
                      a.conditionStatus === 'operational'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : a.conditionStatus === 'maintenance_due'
                          ? 'text-amber-700 dark:text-amber-400'
                          : 'text-red-700 dark:text-red-400'
                    }`}
                  >
                    {a.conditionStatus.replace('_', ' ')}
                  </span>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Wrench className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
              Maintenance Work Orders
            </h3>
            <form onSubmit={handleCreateWorkOrder} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
              <select
                value={woAssetId}
                onChange={(e) => setWoAssetId(e.target.value)}
                className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="">General Facility</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>{a.assetCode} — {a.name}</option>
                ))}
              </select>
              <select
                value={woPriority}
                onChange={(e) => setWoPriority(e.target.value as MaintenanceWorkOrder['priority'])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
              <input
                type="number"
                value={woCost}
                onChange={(e) => setWoCost(e.target.value)}
                placeholder="Est. GHS"
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
              />
              <input
                required
                value={woTitle}
                onChange={(e) => setWoTitle(e.target.value)}
                placeholder="Describe repair or maintenance task..."
                className="sm:col-span-3 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
              />
              <button type="submit" className="rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold px-3 py-1.5 whitespace-nowrap">
                Log Work Order
              </button>
            </form>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {workOrders.map((w) => (
                <div key={w.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900 dark:text-white">{w.title}</div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {w.assetName} · Priority: {w.priority.toUpperCase()} · Est: GHS {w.estimatedCostGhs.toFixed(0)}
                    </div>
                  </div>
                  {w.status !== 'resolved' && isLeadership ? (
                    <button
                      type="button"
                      onClick={() => handleResolveWorkOrder(w.id, 'resolved')}
                      className="rounded bg-emerald-700 hover:bg-emerald-800 px-2.5 py-1 text-[11px] font-semibold text-white whitespace-nowrap shrink-0"
                    >
                      Mark Resolved
                    </button>
                  ) : (
                    <span className="font-mono text-[11px] font-bold uppercase text-emerald-700 dark:text-emerald-400">{w.status}</span>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 5. Incident & Discipline Log */}
      {section === 'discipline' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <form onSubmit={handleLogIncident} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-red-600 dark:text-red-400" aria-hidden="true" />
              Record Incident & Escalation
            </h3>
            <select
              required
              value={discStudentId}
              onChange={(e) => setDiscStudentId(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>{s.firstName} {s.lastName} ({s.className})</option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={discCategory}
                onChange={(e) => setDiscCategory(e.target.value as DisciplineIncident['category'])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="Conduct">Conduct</option>
                <option value="Bullying">Bullying</option>
                <option value="Safety">Safety</option>
                <option value="Attendance">Attendance</option>
                <option value="Academic Integrity">Academic Integrity</option>
              </select>
              <select
                value={discSeverity}
                onChange={(e) => setDiscSeverity(e.target.value as DisciplineIncident['severity'])}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="minor">Minor</option>
                <option value="moderate">Moderate</option>
                <option value="major">Major</option>
                <option value="critical">Critical</option>
              </select>
            </div>
            <input
              required
              value={discTitle}
              onChange={(e) => setDiscTitle(e.target.value)}
              placeholder="Incident summary title"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <textarea
              required
              rows={2}
              value={discDesc}
              onChange={(e) => setDiscDesc(e.target.value)}
              placeholder="Objective account of incident..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <input
              value={discAction}
              onChange={(e) => setDiscAction(e.target.value)}
              placeholder="Immediate action taken"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
              <input type="checkbox" checked={discNotifyParent} onChange={(e) => setDiscNotifyParent(e.target.checked)} />
              <span>Notify Parent Hub immediately & attach conduct record</span>
            </label>
            <button type="submit" className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white text-xs font-semibold py-2">
              Log Incident
            </button>
          </form>

          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">School Incident & Conduct Log</h3>
            <div className="space-y-2.5 text-xs">
              {incidents.map((inc) => (
                <div key={inc.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      {inc.studentName} ({inc.className}) — {inc.title}
                    </span>
                    <span className={`font-mono text-[11px] font-bold uppercase ${inc.severity === 'critical' || inc.severity === 'major' ? 'text-red-700 dark:text-red-400' : 'text-amber-700 dark:text-amber-400'}`}>
                      {inc.category} · {inc.severity} · {inc.status}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300">{inc.description}</p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap justify-between gap-2">
                    <span>Action: {inc.actionTaken || 'Pending review'} · Escalated: {inc.escalatedTo}</span>
                    <span>{inc.parentNotified ? 'Parent Notified' : 'Internal Only'} · {inc.incidentDate}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 6. Device-Aware Immutable Audit Trail */}
      {section === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              <span>Immutable SHA-256 Action & Device Log</span>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                ({auditValid ? 'Chain Verified' : 'Chain Mismatch'})
              </span>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('governance')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
            >
              Open Full Act 843 Governance →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-4 py-2.5">Timestamp</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Device / Client</th>
                  <th className="px-4 py-2.5">Hash</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditEntries.slice(0, 25).map((e) => (
                  <tr key={e.id}>
                    <td className="px-4 py-2.5 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {new Date(e.createdAt).toLocaleString()}
                    </td>
                    <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{e.actorName}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-800 dark:text-slate-200">{e.action}</td>
                    <td className="px-4 py-2.5 text-slate-500 dark:text-slate-400 max-w-[220px] truncate">{e.deviceInfo || 'Web Client'}</td>
                    <td className="px-4 py-2.5 font-mono text-slate-500 dark:text-slate-400">{e.entryHash.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
