import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Banknote,
  BookOpen,
  Building2,
  CheckCircle2,
  CreditCard,
  Download,
  FileSpreadsheet,
  FileText,
  Megaphone,
  Plus,
  Receipt,
  RefreshCw,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import {
  ALL_USER_ROLE_OPTIONS,
  EXPENSE_CATEGORIES,
  SCHOOL_LEVEL_OPTIONS,
  formatRoleLabel,
  formatSchoolLevel,
  isProprietorRole,
  type AuthUser,
  type BroadcastAudience,
  type BroadcastChannel,
  type BursaryCommunication,
  type ExpenseCategory,
  type ExpenseRequisition,
  type FeeStructure,
  type GesCompliancePacket,
  type OwnerBriefingSummary,
  type OwnerBroadcast,
  type PayrollRun,
  type School,
  type SchoolClass,
  type SchoolExpense,
  type SchoolLevel,
  type StaffPayrollProfile,
  type Student,
  type UserRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {downloadGesCompliancePdf} from '../lib/pdfReportCard';
import {SchoolLogo} from '../components/SchoolLogo';
import {PayrollWorkflowPanel} from '../components/PayrollWorkflowPanel';
import {RoleHierarchyWorkspace} from '../components/RoleHierarchyWorkspace';
import {
  ClassAcademicBarChart,
  EnrollmentTrendChart,
  RevenueCollectionChart,
} from '../components/OwnerCharts';

type ProprietorTab =
  | 'briefing'
  | 'revenue'
  | 'payroll_pnl'
  | 'academics'
  | 'ges'
  | 'users'
  | 'broadcasts';

const TAB_ITEMS: Array<{
  id: ProprietorTab;
  label: string;
  icon: React.ComponentType<{className?: string}>;
}> = [
  {id: 'briefing', label: 'Executive Briefing', icon: TrendingUp},
  {id: 'revenue', label: 'Revenue & Fees', icon: CreditCard},
  {id: 'payroll_pnl', label: 'Payroll & Expenses', icon: Wallet},
  {id: 'academics', label: 'Academics & Enrollment', icon: BookOpen},
  {id: 'ges', label: 'GES & Compliance', icon: ShieldCheck},
  {id: 'users', label: 'Users & Roles', icon: Users},
  {id: 'broadcasts', label: 'Broadcasts', icon: Megaphone},
];

function formatGhs(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-GHS ${abs}` : `GHS ${abs}`;
}

export const ProprietorHubView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  onNavigate?: (tab: string) => void;
  onSchoolUpdated?: (school: School) => void;
}> = ({user, school, classes, onNavigate, onSchoolUpdated}) => {
  const [activeSubTab, setActiveSubTab] = useState<ProprietorTab>('briefing');
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');
  const [toastMsg, setToastMsg] = useState('');

  // Core data states
  const [briefing, setBriefing] = useState<OwnerBriefingSummary | null>(null);
  const [feeStructures, setFeeStructures] = useState<FeeStructure[]>([]);
  const [payrollProfiles, setPayrollProfiles] = useState<StaffPayrollProfile[]>([]);
  const [payrollRuns, setPayrollRuns] = useState<PayrollRun[]>([]);
  const [expenses, setExpenses] = useState<SchoolExpense[]>([]);
  const [gesPacket, setGesPacket] = useState<GesCompliancePacket | null>(null);
  const [usersList, setUsersList] = useState<AuthUser[]>([]);
  const [studentsList, setStudentsList] = useState<Student[]>([]);
  const [broadcasts, setBroadcasts] = useState<OwnerBroadcast[]>([]);
  const [expenseReqs, setExpenseReqs] = useState<ExpenseRequisition[]>([]);
  const [bursaryComms, setBursaryComms] = useState<BursaryCommunication[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [busyBursaryId, setBusyBursaryId] = useState<string | null>(null);

  // Fee Structure editing state
  const [feeDrafts, setFeeDrafts] = useState<
    Record<string, {tuitionGhs: number; ptaGhs: number; feedingGhs: number; ictLabGhs: number}>
  >({});
  const [syncInvoicesOnSave, setSyncInvoicesOnSave] = useState(true);
  const [savingFeeLevel, setSavingFeeLevel] = useState<string | null>(null);

  // Expense form + filter
  const [expCategoryFilter, setExpCategoryFilter] = useState<string>('ALL');
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Utilities');
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmount, setExpAmount] = useState('');
  const [expMethod, setExpMethod] = useState<SchoolExpense['paymentMethod']>('MTN MoMo');
  const [expRef, setExpRef] = useState('');

  // User/Role Directory filter state
  const [userSearch, setUserSearch] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState<string>('ALL');

  // Broadcast form state
  const [bcAudience, setBcAudience] = useState<BroadcastAudience>('all_school');
  const [bcClassId, setBcClassId] = useState<string>(classes[0]?.id ?? '');
  const [bcChannels, setBcChannels] = useState<BroadcastChannel[]>(['Portal', 'SMS']);
  const [bcTitle, setBcTitle] = useState('');
  const [bcMessage, setBcMessage] = useState('');

  const isOwner = isProprietorRole(user.role);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const [
        briefRes,
        feeRes,
        payRes,
        expRes,
        gesRes,
        usrRes,
        stuRes,
        bcRes,
        reqRes,
        commRes,
      ] = await Promise.all([
        apiJson<OwnerBriefingSummary>('/api/owner/briefing', {schoolId: school.id}),
        apiJson<FeeStructure[]>('/api/fees/structures', {schoolId: school.id}),
        apiJson<{profiles: StaffPayrollProfile[]; runs: PayrollRun[]}>('/api/owner/payroll', {
          schoolId: school.id,
        }),
        apiJson<SchoolExpense[]>('/api/owner/expenses', {schoolId: school.id}),
        apiJson<GesCompliancePacket>('/api/owner/ges-report', {schoolId: school.id}),
        apiJson<AuthUser[]>('/api/users', {schoolId: school.id}),
        apiJson<Student[]>('/api/students', {schoolId: school.id}),
        apiJson<OwnerBroadcast[]>('/api/owner/broadcasts', {schoolId: school.id}),
        apiJson<ExpenseRequisition[]>('/api/bursary/requisitions', {schoolId: school.id}),
        apiJson<BursaryCommunication[]>('/api/bursary/communications', {schoolId: school.id}),
      ]);

      setBriefing(briefRes.data);
      setFeeStructures(feeRes.data);
      setPayrollProfiles(payRes.data.profiles);
      setPayrollRuns(payRes.data.runs);
      setExpenses(expRes.data);
      setGesPacket(gesRes.data);
      setUsersList(usrRes.data);
      setStudentsList(stuRes.data);
      setBroadcasts(bcRes.data);
      setExpenseReqs(reqRes.data);
      setBursaryComms(commRes.data);

      const drafts: Record<string, {tuitionGhs: number; ptaGhs: number; feedingGhs: number; ictLabGhs: number}> = {};
      for (const lvl of school.levels) {
        const match = feeRes.data.find((f) => f.level === lvl && f.term === school.activeTerm) ??
          feeRes.data.find((f) => f.level === lvl);
        drafts[lvl] = {
          tuitionGhs: match?.tuitionGhs ?? 1000,
          ptaGhs: match?.ptaGhs ?? 100,
          feedingGhs: match?.feedingGhs ?? 0,
          ictLabGhs: match?.ictLabGhs ?? 100,
        };
      }
      setFeeDrafts(drafts);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Proprietor Executive Briefing');
    } finally {
      setLoading(false);
    }
  }, [school.id, school.levels, school.activeTerm]);

  useEffect(() => {
    loadAll().catch(() => {});
  }, [loadAll]);

  const showSuccess = (msg: string) => {
    setErrorMsg('');
    setToastMsg(msg);
  };

  const handleSaveFeeLevel = async (level: SchoolLevel) => {
    const draft = feeDrafts[level];
    if (!draft) return;
    setSavingFeeLevel(level);
    setErrorMsg('');
    try {
      const {data} = await apiJson<{ok: boolean; totalGhs: number; updatedInvoicesCount?: number}>(
        '/api/fees/structures',
        {
          method: 'PUT',
          body: {
            level,
            term: school.activeTerm,
            tuitionGhs: Number(draft.tuitionGhs) || 0,
            ptaGhs: Number(draft.ptaGhs) || 0,
            feedingGhs: Number(draft.feedingGhs) || 0,
            ictLabGhs: Number(draft.ictLabGhs) || 0,
            syncInvoices: syncInvoicesOnSave,
          },
        },
      );
      showSuccess(
        `Updated ${formatSchoolLevel(level)} fee schedule to GHS ${data.totalGhs.toFixed(2)}${
          data.updatedInvoicesCount ? ` · Synced ${data.updatedInvoicesCount} active invoice(s).` : '.'
        }`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update fee structure');
    } finally {
      setSavingFeeLevel(null);
    }
  };

  const handleAddExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      const {data} = await apiJson<SchoolExpense>('/api/owner/expenses', {
        method: 'POST',
        body: {
          expenseDate: expDate,
          category: expCategory,
          vendor: expVendor,
          description: expDesc,
          amountGhs: Number(expAmount),
          paymentMethod: expMethod,
          referenceCode: expRef,
          status: 'paid',
        },
      });
      setExpVendor('');
      setExpDesc('');
      setExpAmount('');
      setExpRef('');
      showSuccess(`Recorded ${data.category} expense of GHS ${data.amountGhs.toFixed(2)} (${data.vendor}).`);
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to record expense');
    }
  };

  const handleDeleteExpense = async (expenseId: string) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/owner/expenses/${expenseId}`, {method: 'DELETE'});
      showSuccess('Removed expense entry and recalculated net surplus.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete expense');
    }
  };

  const handleProprietorReqAction = async (
    reqId: string,
    action: 'proprietor_approve' | 'reject',
  ) => {
    setBusyBursaryId(reqId);
    setErrorMsg('');
    try {
      await apiJson(`/api/bursary/requisitions/${reqId}/action`, {
        method: 'PATCH',
        body: {
          action,
          reason:
            action === 'proprietor_approve'
              ? 'Approved by Proprietor Executive Hub'
              : 'Declined at Proprietor Executive Review',
        },
      });
      showSuccess(
        action === 'proprietor_approve'
          ? 'Proprietor sign-off recorded — Bursary can now disburse funds.'
          : 'Requisition declined and returned to Accounts / Bursary.',
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to process requisition sign-off');
    } finally {
      setBusyBursaryId(null);
    }
  };

  const handleReplyBursaryComm = async (commId: string, resolve = true) => {
    const replyText = (replyDrafts[commId] ?? '').trim();
    if (!replyText) {
      setErrorMsg('Enter a short response note before sending back to Accounts / Bursary.');
      return;
    }
    setBusyBursaryId(commId);
    setErrorMsg('');
    try {
      await apiJson(`/api/bursary/communications/${commId}/reply`, {
        method: 'PATCH',
        body: {replyNote: replyText, status: resolve ? 'resolved' : 'acknowledged'},
      });
      setReplyDrafts((prev) => ({...prev, [commId]: ''}));
      showSuccess('Escalation response delivered directly to Accounts / Bursary Hub.');
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send reply to Bursary');
    } finally {
      setBusyBursaryId(null);
    }
  };

  const handleSendBroadcast = async (e: React.FormEvent) => {
    e.preventDefault();
    if (bcChannels.length === 0) {
      setErrorMsg('Select at least one delivery channel (Portal, SMS, WhatsApp, or Email).');
      return;
    }
    setErrorMsg('');
    try {
      const {data} = await apiJson<OwnerBroadcast>('/api/owner/broadcasts', {
        method: 'POST',
        body: {
          audience: bcAudience,
          classId: bcAudience === 'class' ? bcClassId : null,
          channels: bcChannels,
          title: bcTitle,
          message: bcMessage,
        },
      });
      setBcTitle('');
      setBcMessage('');
      showSuccess(
        `Dispatched "${data.title}" to ${data.recipientCount} recipient(s) via ${data.channels.join(', ')}.`,
      );
      await loadAll();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send broadcast');
    }
  };

  const handleExportGesCsv = () => {
    if (!gesPacket) return;
    const lines = [
      ['GES / EMIS Termly Return', gesPacket.reportRef],
      ['School', gesPacket.school.name],
      ['Region / District', `${gesPacket.school.region} / ${gesPacket.school.district}`],
      ['Term / Academic Year', `${gesPacket.school.activeTerm} (${gesPacket.school.academicYear})`],
      [],
      ['Level', 'Classes', 'Male', 'Female', 'Total Enrolled', 'Mean Score %'],
      ...gesPacket.levelMatrix.map((l) => [
        l.level,
        String(l.classesCount),
        String(l.maleCount),
        String(l.femaleCount),
        String(l.totalCount),
        l.avgScore.toFixed(1),
      ]),
    ];
    const csv = lines.map((row) => row.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], {type: 'text/csv;charset=utf-8;'});
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${gesPacket.reportRef}_EMIS_Return.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const filteredExpenses = useMemo(() => {
    if (expCategoryFilter === 'ALL') return expenses;
    return expenses.filter((e) => e.category === expCategoryFilter);
  }, [expenses, expCategoryFilter]);

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase();
    return usersList.filter((u) => {
      const roleMatch =
        userRoleFilter === 'ALL'
          ? true
          : userRoleFilter === 'proprietor'
            ? u.role === 'proprietor' || u.role === 'school_owner'
            : u.role === userRoleFilter;
      const searchMatch =
        !q ||
        u.fullName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q);
      return roleMatch && searchMatch;
    });
  }, [usersList, userRoleFilter, userSearch]);

  if (loading && !briefing) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-10 text-center text-sm text-slate-600 dark:text-slate-300">
        Loading Executive Briefing for {school.name}...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Executive Header */}
      <header className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <SchoolLogo
              logoUrl={school.logoUrl}
              schoolName={school.name}
              sizeClass="w-12 h-12"
              isTvet={school.levels.includes('TVET')}
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 dark:text-slate-500">
                <span>Proprietor Executive Hub</span>
                <span>·</span>
                <span>{school.activeTerm} ({school.academicYear})</span>
                <span>·</span>
                <span>{school.district}, {school.region}</span>
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-tight truncate mt-0.5">
                {school.name}
              </h1>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => loadAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Refresh Brief
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('payroll_pnl')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              Log Expense
            </button>
            <button
              type="button"
              onClick={() => setActiveSubTab('broadcasts')}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
            >
              <Megaphone className="w-3.5 h-3.5" aria-hidden="true" />
              Broadcast
            </button>
          </div>
        </div>

        {/* Clean Underline Sub-Navigation */}
        <nav
          aria-label="Proprietor Hub sections"
          className="mt-5 -mb-5 sm:-mb-6 border-t border-slate-200 dark:border-slate-800 flex items-center gap-1 overflow-x-auto"
        >
          {TAB_ITEMS.map((tab) => {
            const Icon = tab.icon;
            const active = activeSubTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                style={active ? {borderBottomColor: 'var(--ui-accent-link)', color: 'var(--ui-accent-link)'} : undefined}
                className={`inline-flex items-center gap-2 px-3.5 py-3 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap shrink-0 min-h-[44px] ${
                  active
                    ? 'border-slate-900 dark:border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>
      </header>

      {toastMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{toastMsg}</span>
          </div>
          <button type="button" onClick={() => setToastMsg('')} className="text-xs font-semibold underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-900 dark:text-red-200">
          {errorMsg}
        </div>
      )}

      {/* ==========================================================================
          TAB 1: COMBINED OWNER'S VIEW (FINANCIAL + ACADEMIC KPIS ON ONE SCREEN)
         ========================================================================== */}
      {activeSubTab === 'briefing' && briefing && (
        <div className="space-y-6">
          {(expenseReqs.some((r) => r.status === 'pending_proprietor') ||
            bursaryComms.some((c) => c.channelType === 'proprietor_escalation' && c.status !== 'resolved')) && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/30 px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="text-xs text-amber-950 dark:text-amber-100">
                <span className="font-bold">Bursary Cross-Hub Action Required:</span>{' '}
                {expenseReqs.filter((r) => r.status === 'pending_proprietor').length} high-value requisition(s) awaiting Proprietor sign-off ·{' '}
                {bursaryComms.filter((c) => c.channelType === 'proprietor_escalation' && c.status !== 'resolved').length} direct Bursar escalation(s) open.
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('payroll_pnl')}
                  className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  Review Sign-Offs
                </button>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('bursary_hub')}
                    className="rounded-lg border border-amber-400 dark:border-amber-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-amber-950 dark:text-amber-200 whitespace-nowrap shrink-0"
                  >
                    Open Accounts / Bursary Hub
                  </button>
                )}
              </div>
            </div>
          )}
          {/* 4 Unified Financial + Academic Executive KPIs */}
          <section aria-label="Combined financial and academic KPIs" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                <span>Tuition Collected ({school.activeTerm})</span>
                <Banknote className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {formatGhs(briefing.financial.totalCollectedGhs)}
              </div>
              <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {briefing.financial.collectionRate}% of {formatGhs(briefing.financial.totalBilledGhs)} · Arrears{' '}
                <span className="text-amber-800 dark:text-amber-300 font-semibold">{formatGhs(briefing.financial.totalOutstandingGhs)}</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                <span>Net Position (Rev − Outflows)</span>
                <Wallet className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              </div>
              <div
                className={`mt-2 text-2xl font-bold font-mono tabular-nums ${
                  briefing.financial.netSurplusGhs >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-400'
                }`}
              >
                {formatGhs(briefing.financial.netSurplusGhs)}
              </div>
              <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                OpEx {formatGhs(briefing.financial.totalExpensesGhs)} · Payroll {formatGhs(briefing.financial.totalPayrollPaidGhs)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                <span>School Academic Mean</span>
                <Award className="w-4 h-4 text-indigo-700 dark:text-blue-300" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {briefing.academics.schoolAverageScore.toFixed(1)}%
              </div>
              <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                Pass Rate {briefing.academics.overallPassRate}% · Attendance {briefing.academics.overallAttendanceRate}%
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                <span>Active Enrollment & Capacity</span>
                <Users className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              </div>
              <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
                {briefing.enrollment.activeStudents}{' '}
                <span className="text-sm font-normal text-slate-500 dark:text-slate-400 dark:text-slate-500">/ {briefing.enrollment.targetCapacity}</span>
              </div>
              <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                {briefing.enrollment.utilizationPct}% capacity · PTR {briefing.enrollment.pupilTeacherRatio}
              </div>
            </div>
          </section>

          {/* Dual-Lens Financial + Academic Side-by-Side Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Cashflow & Collection by Class</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Tuition collected vs. arrears across active cohorts</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('revenue')}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  Fee Matrix <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <RevenueCollectionChart rows={briefing.financial.revenueByClass} />
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Monthly Payroll Run</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatGhs(briefing.financial.monthlyPayrollCommitmentGhs)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">MoMo Suspense</div>
                  <div className="font-mono font-bold text-amber-800 dark:text-amber-300 tabular-nums mt-0.5">
                    {briefing.financial.suspenseCount} tx ({formatGhs(briefing.financial.suspenseAmountGhs)})
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Operating Expenses</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatGhs(briefing.financial.totalExpensesGhs)}
                  </div>
                </div>
              </div>
            </section>

            <section className="lg:col-span-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Academic Attainment by Class</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Mean term scores, pass rates & attendance pulse</p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('academics')}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0"
                >
                  Full Oversight <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
              <ClassAcademicBarChart rows={briefing.academics.classComparison} />
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 grid grid-cols-3 gap-3 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Tracks Active</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {briefing.enrollment.byCurriculum.map((c) => `${c.curriculum} (${c.count})`).join(' · ') || 'GES'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Act 843 SMS Consent</div>
                  <div className="font-mono font-bold text-emerald-800 dark:text-emerald-300 tabular-nums mt-0.5">
                    {briefing.compliance.dpaSmsConsentRate}%
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Audit Chain</div>
                  <div className="font-mono font-bold text-emerald-800 dark:text-emerald-300 mt-0.5">
                    {briefing.compliance.auditChainValid ? 'Verified' : 'Review'} ({briefing.compliance.auditEntriesCount})
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Enrollment Trajectory + Priority Briefing Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Term-over-Term Enrollment Trajectory</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Active headcount ({briefing.enrollment.maleCount}M / {briefing.enrollment.femaleCount}F) vs. campus seat capacity
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('ges')}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] whitespace-nowrap shrink-0"
                >
                  <FileText className="w-3.5 h-3.5" aria-hidden="true" />
                  GES Return
                </button>
              </div>
              <EnrollmentTrendChart points={briefing.enrollment.trend} />
            </section>

            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">Executive Attention Briefing</h2>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                  {briefing.alerts.length} item{briefing.alerts.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {briefing.alerts.length === 0 ? (
                  <div className="p-6 text-sm text-slate-600 dark:text-slate-300">
                    All financial, academic, and compliance benchmarks are on target.
                  </div>
                ) : (
                  briefing.alerts.map((al) => (
                    <div key={al.id} className="p-4 flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <AlertTriangle
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            al.severity === 'critical'
                              ? 'text-red-600 dark:text-red-400'
                              : al.severity === 'warning'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400 dark:text-slate-500'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white">{al.title}</div>
                          <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{al.detail}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setActiveSubTab(al.actionTab as ProprietorTab)}
                        className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:text-white underline shrink-0"
                      >
                        Review
                      </button>
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==========================================================================
          TAB 2: REVENUE DASHBOARD & FEE STRUCTURE MANAGEMENT
         ========================================================================== */}
      {activeSubTab === 'revenue' && briefing && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Total Billed ({school.activeTerm})</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatGhs(briefing.financial.totalBilledGhs)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Total Collected</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-emerald-800 dark:text-emerald-300">
                {formatGhs(briefing.financial.totalCollectedGhs)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">Outstanding Tuition Balance</div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-amber-800 dark:text-amber-300">
                {formatGhs(briefing.financial.totalOutstandingGhs)}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#161F33]">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Revenue Collection by Class ({school.activeTerm})</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">Real-time tuition billed, collected, and arrears per cohort</p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('fees')}
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:text-white underline whitespace-nowrap shrink-0"
                  >
                    Open MoMo Reconciliation Ledger
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Class</th>
                      <th className="px-4 py-3 font-semibold">Level / Track</th>
                      <th className="px-4 py-3 font-semibold text-right">Pupils</th>
                      <th className="px-4 py-3 font-semibold text-right">Billed</th>
                      <th className="px-4 py-3 font-semibold text-right">Collected</th>
                      <th className="px-4 py-3 font-semibold text-right">Arrears</th>
                      <th className="px-4 py-3 font-semibold text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {briefing.financial.revenueByClass.map((row) => (
                      <tr key={row.classId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#161F33]">
                        <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{row.className}</td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300">
                          {formatSchoolLevel(row.level)} · {row.curriculum}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{row.studentCount}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{row.billedGhs.toFixed(2)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-emerald-700 dark:text-emerald-400">
                          {row.collectedGhs.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold text-amber-800 dark:text-amber-300">
                          {row.outstandingGhs.toFixed(2)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                          {row.collectionRate}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Mobile Money Provider Split</h2>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {briefing.financial.byProvider.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 py-4">No mobile money transactions recorded yet.</p>
                ) : (
                  briefing.financial.byProvider.map((p) => (
                    <div key={p.provider} className="py-3 flex items-center justify-between text-xs">
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-white">{p.provider}</div>
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">{p.txCount} transaction{p.txCount === 1 ? '' : 's'}</div>
                      </div>
                      <div className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">
                        {formatGhs(p.amountGhs)}
                      </div>
                    </div>
                  ))
                )}
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3 space-y-1.5 text-xs text-slate-700 dark:text-slate-200">
                <div>
                  MoMo Merchant Code: <span className="font-mono font-bold">{school.momoMerchantCode}</span>
                </div>
                <div className="border-t border-slate-200 dark:border-slate-700 pt-1.5">
                  <span className="font-semibold text-slate-900 dark:text-white">Receiving Bank Account:</span>{' '}
                  {school.bankAccountNumber ? (
                    <span className="font-mono">
                      {school.bankName} · {school.bankAccountNumber}
                      {school.bankBranch ? ` (${school.bankBranch})` : ''}
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">Not configured yet (set in School Profile)</span>
                  )}
                </div>
                {briefing.financial.suspenseCount > 0 && (
                  <div className="mt-1 text-amber-800 dark:text-amber-300 font-medium">
                    {briefing.financial.suspenseCount} unmatched suspense tx ({formatGhs(briefing.financial.suspenseAmountGhs)})
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* Fee Structure Management Matrix */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Fee Structure Management ({school.activeTerm})</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Adjust tuition, PTA dues, feeding, and ICT/Lab levies by school level.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={syncInvoicesOnSave}
                  onChange={(e) => setSyncInvoicesOnSave(e.target.checked)}
                />
                Sync updated totals to existing {school.activeTerm} student invoices
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-3 py-2.5 font-semibold">School Level</th>
                    <th className="px-3 py-2.5 font-semibold">Tuition (GHS)</th>
                    <th className="px-3 py-2.5 font-semibold">PTA (GHS)</th>
                    <th className="px-3 py-2.5 font-semibold">Feeding (GHS)</th>
                    <th className="px-3 py-2.5 font-semibold">ICT / Lab (GHS)</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Term Total</th>
                    <th className="px-3 py-2.5 font-semibold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {school.levels.map((lvl) => {
                    const draft = feeDrafts[lvl] ?? {tuitionGhs: 0, ptaGhs: 0, feedingGhs: 0, ictLabGhs: 0};
                    const total = draft.tuitionGhs + draft.ptaGhs + draft.feedingGhs + draft.ictLabGhs;
                    return (
                      <tr key={lvl}>
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {formatSchoolLevel(lvl)}
                        </td>
                        {(['tuitionGhs', 'ptaGhs', 'feedingGhs', 'ictLabGhs'] as const).map((field) => (
                          <td key={field} className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              step="10"
                              value={draft[field]}
                              onChange={(e) =>
                                setFeeDrafts((prev) => ({
                                  ...prev,
                                  [lvl]: {...draft, [field]: Number(e.target.value) || 0},
                                }))
                              }
                              className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 font-mono text-xs tabular-nums min-h-[36px]"
                            />
                          </td>
                        ))}
                        <td className="px-3 py-2.5 text-right font-mono font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                          {formatGhs(total)}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <button
                            type="button"
                            disabled={savingFeeLevel === lvl}
                            onClick={() => handleSaveFeeLevel(lvl)}
                            style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                            className="rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0"
                          >
                            {savingFeeLevel === lvl ? 'Saving...' : 'Save Fee'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {feeStructures.length > 0 && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">
                Active stored schedules: {feeStructures.map((f) => `${f.level}: GHS ${f.totalGhs.toFixed(0)}`).join(' · ')}
              </div>
            )}
          </section>
        </div>
      )}

      {/* ==========================================================================
          TAB 3: PAYROLL PROCESSING & HISTORY + EXPENSE TRACKING + P&L
         ========================================================================== */}
      {activeSubTab === 'payroll_pnl' && briefing && (
        <div className="space-y-6">
          {/* Profit & Loss Statement Card */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Profit & Loss / Cash Position</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Tuition revenue collected paired against staff payroll disbursements and operating expenses
                </p>
              </div>
              <span className="font-mono text-xs font-bold text-slate-700 dark:text-slate-200 tabular-nums">
                Operating Margin: {briefing.financial.operatingMarginPct}%
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-4">
                <div className="text-xs text-slate-600 dark:text-slate-300">Revenue (Tuition Collected)</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  +{formatGhs(briefing.financial.totalCollectedGhs)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-4">
                <div className="text-xs text-slate-600 dark:text-slate-300">Staff Payroll Disbursed</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  -{formatGhs(briefing.financial.totalPayrollPaidGhs)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-4">
                <div className="text-xs text-slate-600 dark:text-slate-300">Operating Expenses</div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                  -{formatGhs(briefing.financial.totalExpensesGhs)}
                </div>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-4">
                <div className="text-xs text-slate-600 dark:text-slate-300">Net Operating Surplus / (Deficit)</div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    briefing.financial.netSurplusGhs >= 0 ? 'text-emerald-800 dark:text-emerald-300' : 'text-red-700 dark:text-red-400'
                  }`}
                >
                  {formatGhs(briefing.financial.netSurplusGhs)}
                </div>
              </div>
            </div>
          </section>

          {/* Bursary Multi-Level Requisition Sign-Offs & Direct Escalations */}
          {(expenseReqs.filter((r) => r.status === 'pending_proprietor').length > 0 ||
            bursaryComms.filter((c) => c.channelType === 'proprietor_escalation').length > 0) && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    Accounts / Bursary Sign-Offs &amp; Direct Escalations
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    High-value expenditure approvals (≥ GHS 2,500) and direct Bursar escalations
                  </p>
                </div>
                {onNavigate && (
                  <button
                    type="button"
                    onClick={() => onNavigate('bursary_hub')}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                  >
                    Open Full Accounts / Bursary Hub
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Pending Proprietor Requisition Sign-Off
                  </h3>
                  {expenseReqs.filter((r) => r.status === 'pending_proprietor').length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                      No expense requisitions awaiting Proprietor sign-off.
                    </p>
                  ) : (
                    expenseReqs
                      .filter((r) => r.status === 'pending_proprietor')
                      .map((req) => (
                        <div
                          key={req.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="text-xs font-bold text-slate-900 dark:text-white">
                                {req.vendor} — {req.description}
                              </div>
                              <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                                {req.department} · {req.category} · Bursar reviewed by {req.bursarReviewedBy ?? 'Bursar'}
                              </div>
                            </div>
                            <span className="font-mono text-xs font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
                              {formatGhs(req.amountGhs)}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              disabled={!isOwner || busyBursaryId === req.id}
                              onClick={() => handleProprietorReqAction(req.id, 'proprietor_approve')}
                              className="rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                            >
                              Approve Sign-Off
                            </button>
                            <button
                              type="button"
                              disabled={!isOwner || busyBursaryId === req.id}
                              onClick={() => handleProprietorReqAction(req.id, 'reject')}
                              className="rounded-lg border border-red-300 dark:border-red-800 px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-950/40 whitespace-nowrap shrink-0"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      ))
                  )}
                </div>

                <div className="space-y-2.5">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Direct Line from Accounts / Bursary
                  </h3>
                  {bursaryComms.filter((c) => c.channelType === 'proprietor_escalation').length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                      No escalations raised by the Bursar.
                    </p>
                  ) : (
                    bursaryComms
                      .filter((c) => c.channelType === 'proprietor_escalation')
                      .slice(0, 4)
                      .map((comm) => (
                        <div
                          key={comm.id}
                          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-2"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="text-xs font-bold text-slate-900 dark:text-white">{comm.subject}</div>
                            <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 uppercase whitespace-nowrap">
                              {comm.status}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-300">{comm.message}</p>
                          {comm.replyNote && (
                            <div className="rounded border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 px-2.5 py-1.5 text-[11px] text-emerald-900 dark:text-emerald-200">
                              <span className="font-semibold">Proprietor Reply:</span> {comm.replyNote}
                            </div>
                          )}
                          {comm.status !== 'resolved' && (
                            <div className="flex flex-col sm:flex-row gap-2 pt-1">
                              <input
                                type="text"
                                value={replyDrafts[comm.id] ?? ''}
                                onChange={(e) =>
                                  setReplyDrafts((prev) => ({...prev, [comm.id]: e.target.value}))
                                }
                                placeholder="Reply or authorization note..."
                                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs dark:text-white"
                              />
                              <button
                                type="button"
                                disabled={busyBursaryId === comm.id}
                                onClick={() => handleReplyBursaryComm(comm.id, true)}
                                className="rounded-lg bg-slate-900 dark:bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                              >
                                Reply &amp; Resolve
                              </button>
                            </div>
                          )}
                        </div>
                      ))
                  )}
                </div>
              </div>
            </section>
          )}

          {/* 3-Stage Statutory Payroll (Accounts Computes -> Principal + Admin/IT Validate -> Proprietor Releases Funds) */}
          <PayrollWorkflowPanel
            user={user}
            school={school}
            profiles={payrollProfiles}
            runs={payrollRuns}
            onChanged={loadAll}
          />

          {/* Operating Expense Tracker */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form onSubmit={handleAddExpense} className="lg:col-span-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
              <div className="flex items-center gap-2">
                <Receipt className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Record Operating Expense</h2>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Date</label>
                  <input
                    type="date"
                    required
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Category</label>
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Vendor / Payee</label>
                <input
                  type="text"
                  required
                  value={expVendor}
                  onChange={(e) => setExpVendor(e.target.value)}
                  placeholder="e.g. ECG Ghana, Ridge Suppliers"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[40px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Amount (GHS)</label>
                  <input
                    type="number"
                    required
                    min={1}
                    step="0.01"
                    value={expAmount}
                    onChange={(e) => setExpAmount(e.target.value)}
                    placeholder="450.00"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Method</label>
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as SchoolExpense['paymentMethod'])}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-2 text-xs min-h-[40px]"
                  >
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="Cashier Voucher">Cashier Voucher</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Description</label>
                <input
                  type="text"
                  required
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Brief expense description"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[40px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Voucher / Tx Ref</label>
                <input
                  type="text"
                  value={expRef}
                  onChange={(e) => setExpRef(e.target.value)}
                  placeholder="Optional reference code"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[42px]"
              >
                Save Operating Expense
              </button>
            </form>

            <section className="lg:col-span-8 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Operating Expense Ledger</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Showing {filteredExpenses.length} expense(s) · Total{' '}
                    <span className="font-mono font-bold">
                      {formatGhs(filteredExpenses.reduce((s, e) => s + e.amountGhs, 0))}
                    </span>
                  </p>
                </div>
                <select
                  value={expCategoryFilter}
                  onChange={(e) => setExpCategoryFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[36px]"
                >
                  <option value="ALL">All Categories</option>
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Date</th>
                      <th className="px-4 py-3 font-semibold">Category</th>
                      <th className="px-4 py-3 font-semibold">Vendor & Description</th>
                      <th className="px-4 py-3 font-semibold">Method</th>
                      <th className="px-4 py-3 font-semibold text-right">Amount</th>
                      <th className="px-4 py-3 font-semibold text-right">Remove</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#161F33]">
                        <td className="px-4 py-3 font-mono tabular-nums whitespace-nowrap">{exp.expenseDate}</td>
                        <td className="px-4 py-3 font-medium text-slate-800 dark:text-slate-100 whitespace-nowrap">{exp.category}</td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{exp.vendor}</div>
                          <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">{exp.description}</div>
                        </td>
                        <td className="px-4 py-3 text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {exp.paymentMethod}
                          {exp.referenceCode ? ` · ${exp.referenceCode}` : ''}
                        </td>
                        <td className="px-4 py-3 text-right font-mono font-bold tabular-nums text-slate-900 dark:text-white whitespace-nowrap">
                          {formatGhs(exp.amountGhs)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => handleDeleteExpense(exp.id)}
                            aria-label={`Delete ${exp.vendor} expense`}
                            className="inline-flex items-center justify-center rounded border border-slate-200 dark:border-slate-800 p-1.5 text-slate-500 dark:text-slate-400 dark:text-slate-500 hover:text-red-700 dark:text-red-400 hover:border-red-200 dark:border-red-800/80"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* ==========================================================================
          TAB 4: ENROLLMENT NUMBERS & TRENDS + AGGREGATE ACADEMIC PERFORMANCE
         ========================================================================== */}
      {activeSubTab === 'academics' && briefing && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Enrollment Growth & Seat Capacity</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Multi-term active student headcount vs. target enrollment capacity ({briefing.enrollment.utilizationPct}%)
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-slate-900 dark:text-white tabular-nums">
                  {briefing.enrollment.activeStudents} Active
                </span>
              </div>
              <EnrollmentTrendChart points={briefing.enrollment.trend} />
            </section>

            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Cohort Composition</h2>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Gender Balance</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {briefing.enrollment.femaleCount} Female · {briefing.enrollment.maleCount} Male
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3">
                  <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Pupil–Teacher Ratio</div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-1 tabular-nums">
                    {briefing.enrollment.pupilTeacherRatio}
                  </div>
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-700 dark:text-slate-200">By Curriculum Track</div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                  {briefing.enrollment.byCurriculum.map((c) => (
                    <div key={c.curriculum} className="px-3 py-2 flex items-center justify-between">
                      <span className="font-medium text-slate-800 dark:text-slate-100">{c.curriculum}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white tabular-nums">{c.count} learners</span>
                    </div>
                  ))}
                </div>
              </div>
              <div className="space-y-2 text-xs">
                <div className="font-semibold text-slate-700 dark:text-slate-200">By School Level</div>
                <div className="flex flex-wrap gap-2">
                  {briefing.enrollment.byLevel.map((l) => (
                    <span
                      key={l.level}
                      className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-1 font-mono font-semibold text-slate-800 dark:text-slate-100"
                    >
                      {formatSchoolLevel(l.level)}: {l.count}
                    </span>
                  ))}
                </div>
              </div>
            </section>
          </div>

          {/* Aggregate Academic Oversight across Classes */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Aggregate Academic Performance Across All Classes</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  School mean {briefing.academics.schoolAverageScore.toFixed(1)}% · Overall pass rate {briefing.academics.overallPassRate}% · Scale: {school.gradingConfig.label}
                </p>
              </div>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('grades')}
                  className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:text-white underline whitespace-nowrap shrink-0"
                >
                  Open Gradebook & Report Cards
                </button>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Class Cohort</th>
                    <th className="px-4 py-3 font-semibold">Track</th>
                    <th className="px-4 py-3 font-semibold">Homeroom Teacher</th>
                    <th className="px-4 py-3 font-semibold text-right">Pupils</th>
                    <th className="px-4 py-3 font-semibold text-right">Mean Score</th>
                    <th className="px-4 py-3 font-semibold text-right">Pass Rate</th>
                    <th className="px-4 py-3 font-semibold text-right">Attendance</th>
                    <th className="px-4 py-3 font-semibold">Oversight Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {briefing.academics.classComparison.map((c) => (
                    <tr key={c.classId} className="hover:bg-slate-50 dark:hover:bg-slate-800/60 dark:bg-[#161F33]">
                      <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{c.className}</td>
                      <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{c.curriculum}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{c.teacherName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{c.studentCount}</td>
                      <td className="px-4 py-3 text-right font-mono font-bold tabular-nums">
                        {c.gradedEntries > 0 ? `${c.averageScore.toFixed(1)}%` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">
                        {c.gradedEntries > 0 ? `${c.passRate}%` : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{c.attendanceRate}%</td>
                      <td className="px-4 py-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[11px] font-semibold ${
                            c.needsAttention
                              ? 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70'
                              : 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80'
                          }`}
                        >
                          {c.needsAttention ? 'Support Needed' : 'On Track'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* Subject Performance Ranking */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Subject Attainment Breakdown</h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {briefing.academics.subjectComparison.map((s) => (
                <div key={s.subject} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{s.subject}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono mt-0.5">
                      {s.entriesCount} grade(s) · {s.passRate}% pass
                    </div>
                  </div>
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-white tabular-nums shrink-0">
                    {s.averageScore.toFixed(1)}%
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}

      {/* ==========================================================================
          TAB 5: GES REPORTING & REGULATORY COMPLIANCE
         ========================================================================== */}
      {activeSubTab === 'ges' && gesPacket && (
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <div className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500 uppercase">
                Regulatory Dossier · {gesPacket.reportRef}
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">
                GES / NaCCA Termly Compliance & EMIS Return
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                {gesPacket.school.district}, {gesPacket.school.region} Region · {gesPacket.school.curriculumTrack}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExportGesCsv}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
                Export EMIS CSV
              </button>
              <button
                type="button"
                onClick={() => downloadGesCompliancePdf(school, gesPacket)}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Download className="w-4 h-4" aria-hidden="true" />
                Download GES PDF Dossier
              </button>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Regulatory Compliance Checklist</h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {gesPacket.checklist.map((item) => (
                  <div key={item.item} className="p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">{item.item}</div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 font-mono mt-0.5">
                        {item.authority} · {item.metric}
                      </div>
                    </div>
                    <span
                      className={`rounded px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                        item.status === 'Compliant'
                          ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/80'
                          : 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800/70'
                      }`}
                    >
                      {item.status}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden self-start">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33]">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Level & Gender Census Matrix</h3>
              </div>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Level</th>
                    <th className="px-4 py-2.5 font-semibold text-right">M</th>
                    <th className="px-4 py-2.5 font-semibold text-right">F</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Total</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Mean %</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {gesPacket.levelMatrix.map((row) => (
                    <tr key={row.level}>
                      <td className="px-4 py-2.5 font-semibold text-slate-900 dark:text-white">{formatSchoolLevel(row.level)}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.maleCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{row.femaleCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums">{row.totalCount}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                        {row.avgScore > 0 ? `${row.avgScore.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          </div>
        </div>
      )}

      {/* ==========================================================================
          TAB 6: USER & ROLE MANAGEMENT (HIERARCHICAL GOVERNANCE & DIRECTORY)
         ========================================================================== */}
      {activeSubTab === 'users' && (
        <div className="space-y-6">
          <RoleHierarchyWorkspace
            user={user}
            school={school}
            users={usersList}
            students={studentsList}
            classes={classes}
            onChanged={loadAll}
            onSchoolUpdated={onSchoolUpdated}
          />

          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Complete School Account Directory</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Active Teacher, Parent, Exam Proctor, School Admin / IT, Bursar, Principal &amp; Student accounts
                  </p>
                </div>
                <span className="font-mono text-xs text-slate-600 dark:text-slate-300 tabular-nums">
                  {filteredUsers.length} account(s)
                </span>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="search"
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder="Search name, email or phone..."
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                />
                <select
                  value={userRoleFilter}
                  onChange={(e) => setUserRoleFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                >
                  <option value="ALL">All Roles</option>
                  {ALL_USER_ROLE_OPTIONS.map((opt) => (
                    <option key={opt.role} value={opt.role}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredUsers.map((member) => {
                const isSuspended = member.status === 'suspended';
                return (
                  <div
                    key={member.id}
                    className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900 dark:text-white">{member.fullName}</span>
                        {isSuspended && (
                          <span className="rounded border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-1.5 py-0.5 text-[10px] font-mono font-bold text-red-800 dark:text-red-300">
                            SUSPENDED
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 font-mono truncate mt-0.5">
                        {member.email} · {member.phone}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <span className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                        {formatRoleLabel(member.role)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* ==========================================================================
          TAB 7: BROADCAST COMMUNICATION HUB
         ========================================================================== */}
      {activeSubTab === 'broadcasts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <form onSubmit={handleSendBroadcast} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 self-start">
            <div className="flex items-center gap-2">
              <Megaphone className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Unified School Broadcast</h2>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Target Audience</label>
              <select
                value={bcAudience}
                onChange={(e) => setBcAudience(e.target.value as BroadcastAudience)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[42px]"
              >
                <option value="all_school">All School (Staff, Parents & Students)</option>
                <option value="all_staff">All Staff (Teachers, Admin, Bursar, Proctor)</option>
                <option value="teachers">Teaching Staff Only</option>
                <option value="parents">Parents & Guardians</option>
                <option value="students">Students Only</option>
                <option value="class">Specific Class Cohort</option>
              </select>
            </div>

            {bcAudience === 'class' && classes.length > 0 && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Select Class</label>
                <select
                  value={bcClassId}
                  onChange={(e) => setBcClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[42px]"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.curriculum})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Delivery Channels</div>
              <div className="flex flex-wrap gap-2">
                {(['Portal', 'SMS', 'WhatsApp', 'Email'] as BroadcastChannel[]).map((ch) => {
                  const active = bcChannels.includes(ch);
                  return (
                    <button
                      key={ch}
                      type="button"
                      onClick={() =>
                        setBcChannels((prev) => (prev.includes(ch) ? prev.filter((x) => x !== ch) : [...prev, ch]))
                      }
                      className={`px-3 py-1.5 rounded-lg border text-xs font-semibold min-h-[36px] ${
                        active ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white' : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {ch}
                    </button>
                  );
                })}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                SMS & WhatsApp broadcasts automatically filter by Act 843 parent consent. Portal notices publish directly to Family & Student announcements.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Subject / Headline</label>
              <input
                type="text"
                required
                value={bcTitle}
                onChange={(e) => setBcTitle(e.target.value)}
                placeholder="e.g. End of Term Examination Timetable & Fee Notice"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[40px] dark:bg-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Broadcast Message</label>
              <textarea
                required
                rows={4}
                value={bcMessage}
                onChange={(e) => setBcMessage(e.target.value)}
                placeholder="Write a clear notice for your school community..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs dark:bg-slate-900 dark:text-white"
              />
            </div>

            <button
              type="submit"
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[44px]"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
              Dispatch Broadcast
            </button>
          </form>

          <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Broadcast Dispatch Log</h2>
                <p className="text-xs text-slate-600 dark:text-slate-300">Recent school-wide and targeted announcements</p>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{broadcasts.length} sent</span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {broadcasts.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No broadcasts dispatched yet.</div>
              ) : (
                broadcasts.map((b) => (
                  <div key={b.id} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-bold text-sm text-slate-900 dark:text-white">{b.title}</div>
                      <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                        {b.createdAt.slice(0, 10)} · {b.recipientCount} reached
                      </span>
                    </div>
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{b.message}</p>
                    <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                      <span className="inline-flex items-center gap-1 font-semibold text-slate-700 dark:text-slate-200">
                        <UserCheck className="w-3 h-3" aria-hidden="true" />
                        {b.audience.replace('_', ' ')}
                        {b.className ? ` (${b.className})` : ''}
                      </span>
                      <span>·</span>
                      <span>Channels: {b.channels.join(', ')}</span>
                      <span>·</span>
                      <span>By {b.sentBy}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
