import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  Banknote,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  type AuthUser,
  type PayrollRun,
  type School,
  type StaffPayrollProfile,
  isProprietorRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {downloadPayrollRunPdf} from '../lib/pdfReportCard';

function formatGhs(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return amount < 0 ? `-GHS ${abs}` : `GHS ${abs}`;
}

function statusBadge(status: PayrollRun['status']): {label: string; cls: string} {
  switch (status) {
    case 'paid':
      return {label: 'FUNDS RELEASED', cls: 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800/80'};
    case 'ready_for_proprietor':
      return {label: 'READY FOR PROPRIETOR RELEASE', cls: 'bg-indigo-50 dark:bg-blue-950/40 text-indigo-800 dark:text-blue-300 border-indigo-200 dark:border-blue-800/80'};
    case 'validated_partial':
      return {label: 'PARTIAL VALIDATION (1/2)', cls: 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800/70'};
    case 'returned_for_revision':
      return {label: 'RETURNED TO ACCOUNTS', cls: 'bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300 border-red-200 dark:border-red-800/80'};
    default:
      return {label: 'COMPUTED BY ACCOUNTS', cls: 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-300 dark:border-slate-700'};
  }
}

export const PayrollWorkflowPanel: React.FC<{
  user: AuthUser;
  school: School;
  profiles?: StaffPayrollProfile[];
  runs?: PayrollRun[];
  onChanged?: () => Promise<void> | void;
  standalone?: boolean;
}> = ({user, school, profiles: externalProfiles, runs: externalRuns, onChanged, standalone = false}) => {
  const [localProfiles, setLocalProfiles] = useState<StaffPayrollProfile[]>([]);
  const [localRuns, setLocalRuns] = useState<PayrollRun[]>([]);
  const [loading, setLoading] = useState(standalone);
  const [toastMsg, setToastMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Run Payroll Period State
  const [payPeriod, setPayPeriod] = useState('2026-11');
  const [monthLabel, setMonthLabel] = useState('November 2026');
  const [submittingRun, setSubmittingRun] = useState(false);

  // Add Statutory Staff Profile State (Accounts / Bursary)
  const [staffName, setStaffName] = useState('');
  const [roleTitle, setRoleTitle] = useState('');
  const [department, setDepartment] = useState('Teaching Staff');
  const [baseSalary, setBaseSalary] = useState('3000');
  const [allowances, setAllowances] = useState('350');
  const [ssnitEmp, setSsnitEmp] = useState('165');
  const [ssnitEr, setSsnitEr] = useState('390');
  const [tier3, setTier3] = useState('60');
  const [payeTax, setPayeTax] = useState('95');
  const [insurance, setInsurance] = useState('40');
  const [otherDeduct, setOtherDeduct] = useState('0');
  const [channel, setChannel] = useState<StaffPayrollProfile['paymentChannel']>('MTN MoMo');
  const [accountRef, setAccountRef] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  // Validation / Return / Expanded Item Inspection State
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [validationNotes, setValidationNotes] = useState<Record<string, string>>({});
  const [returningRunId, setReturningRunId] = useState<string | null>(null);
  const [returnReason, setReturnReason] = useState('');
  const [busyRunId, setBusyRunId] = useState<string | null>(null);

  const isProp = isProprietorRole(user.role);
  const isBursar = user.role === 'bursar';
  const isPrincipal = user.role === 'head_principal';
  const isAdminIt = user.role === 'school_admin';

  const canComputePayroll = isBursar || isProp;
  const canEditProfiles = isBursar || isProp || isAdminIt;
  const canValidate = isPrincipal || isAdminIt;
  const canReturn = isPrincipal || isAdminIt || isProp;
  const canReleaseFunds = isProp;

  const profiles = externalProfiles ?? localProfiles;
  const runs = externalRuns ?? localRuns;

  const loadStandalone = useCallback(async () => {
    setLoading(true);
    try {
      const {data} = await apiJson<{profiles: StaffPayrollProfile[]; runs: PayrollRun[]}>('/api/owner/payroll', {
        schoolId: school.id,
      });
      setLocalProfiles(data.profiles);
      setLocalRuns(data.runs);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load payroll & SSNIT ledger');
    } finally {
      setLoading(false);
    }
  }, [school.id]);

  useEffect(() => {
    if (!externalProfiles || !externalRuns) {
      loadStandalone().catch(() => {});
    } else {
      setLoading(false);
    }
  }, [externalProfiles, externalRuns, loadStandalone]);

  const refresh = async () => {
    if (onChanged) {
      await onChanged();
    }
    if (!externalProfiles || !externalRuns) {
      await loadStandalone();
    }
  };

  const applyGhanaStatutoryPreset = (baseValStr: string) => {
    const base = Math.max(0, Number(baseValStr) || 0);
    setSsnitEmp((base * 0.055).toFixed(2));
    setSsnitEr((base * 0.13).toFixed(2));
    // Simplified Ghana PAYE estimate on taxable monthly income above tax-free threshold
    const taxable = Math.max(0, base - base * 0.055 - 490);
    const estPaye = Number((taxable * 0.08).toFixed(2));
    setPayeTax(estPaye.toFixed(2));
  };

  const draftDeductions = useMemo(() => {
    return (
      (Number(ssnitEmp) || 0) +
      (Number(tier3) || 0) +
      (Number(payeTax) || 0) +
      (Number(insurance) || 0) +
      (Number(otherDeduct) || 0)
    );
  }, [ssnitEmp, tier3, payeTax, insurance, otherDeduct]);

  const draftNetPay = useMemo(() => {
    return Math.max(0, (Number(baseSalary) || 0) + (Number(allowances) || 0) - draftDeductions);
  }, [baseSalary, allowances, draftDeductions]);

  const activeRosterTotals = useMemo(() => {
    const active = profiles.filter((p) => p.isActive);
    return {
      count: active.length,
      net: active.reduce((s, p) => s + p.netSalaryGhs, 0),
      ssnitEe: active.reduce((s, p) => s + p.ssnitEmployeeGhs, 0),
      ssnitEr: active.reduce((s, p) => s + p.ssnitEmployerGhs, 0),
      tier3: active.reduce((s, p) => s + p.tier3PensionGhs, 0),
      insurance: active.reduce((s, p) => s + p.insuranceDeductionGhs, 0),
    };
  }, [profiles]);

  const handleComputeRun = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setToastMsg('');
    setSubmittingRun(true);
    try {
      const {data} = await apiJson<PayrollRun>('/api/owner/payroll/run', {
        method: 'POST',
        body: {payPeriod, monthLabel},
      });
      setToastMsg(
        `Accounts computed ${data.monthLabel} payroll (${data.staffCount} staff · Net ${formatGhs(data.totalNetGhs)} · SSNIT/Pension/Insurance included) and submitted for Head/Principal & Admin/IT validation.`,
      );
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to compute payroll batch');
    } finally {
      setSubmittingRun(false);
    }
  };

  const handleRecomputeReturnedRun = async (run: PayrollRun) => {
    setErrorMsg('');
    setToastMsg('');
    setBusyRunId(run.id);
    try {
      const {data} = await apiJson<PayrollRun>('/api/owner/payroll/run', {
        method: 'POST',
        body: {payPeriod: run.payPeriod, monthLabel: run.monthLabel},
      });
      setToastMsg(`Recomputed ${data.monthLabel} from current statutory roster and resubmitted for dual validation.`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to recompute returned batch');
    } finally {
      setBusyRunId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setToastMsg('');
    setSavingProfile(true);
    try {
      const {data} = await apiJson<StaffPayrollProfile>('/api/owner/payroll/profiles', {
        method: 'POST',
        body: {
          staffName,
          roleTitle,
          department,
          baseSalaryGhs: Number(baseSalary) || 0,
          allowancesGhs: Number(allowances) || 0,
          ssnitEmployeeGhs: Number(ssnitEmp) || 0,
          ssnitEmployerGhs: Number(ssnitEr) || 0,
          tier3PensionGhs: Number(tier3) || 0,
          payeTaxGhs: Number(payeTax) || 0,
          insuranceDeductionGhs: Number(insurance) || 0,
          otherDeductionsGhs: Number(otherDeduct) || 0,
          paymentChannel: channel,
          accountRef,
        },
      });
      setStaffName('');
      setRoleTitle('');
      setAccountRef('');
      setToastMsg(
        `Added ${data.staffName} · Net ${formatGhs(data.netSalaryGhs)} (SSNIT EE ${formatGhs(data.ssnitEmployeeGhs)}, ER ${formatGhs(data.ssnitEmployerGhs)}).`,
      );
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save staff statutory profile');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleValidateRun = async (run: PayrollRun) => {
    setErrorMsg('');
    setToastMsg('');
    setBusyRunId(run.id);
    try {
      const {data} = await apiJson<PayrollRun>(`/api/owner/payroll/runs/${run.id}/validate`, {
        method: 'PATCH',
        body: {note: validationNotes[run.id] ?? ''},
      });
      setToastMsg(
        data.status === 'ready_for_proprietor'
          ? `${data.monthLabel} has passed BOTH Head/Principal & Admin/IT validations and is now queued for Proprietor fund release.`
          : `Recorded your validation on ${data.monthLabel}. Awaiting co-validation from the partner office.`,
      );
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Validation failed');
    } finally {
      setBusyRunId(null);
    }
  };

  const handleReturnRun = async (runId: string) => {
    if (returnReason.trim().length < 3) {
      setErrorMsg('Enter a clear reason before returning this payroll batch to Accounts.');
      return;
    }
    setErrorMsg('');
    setToastMsg('');
    setBusyRunId(runId);
    try {
      const {data} = await apiJson<PayrollRun>(`/api/owner/payroll/runs/${runId}/return`, {
        method: 'PATCH',
        body: {reason: returnReason.trim()},
      });
      setReturningRunId(null);
      setReturnReason('');
      setToastMsg(`Returned ${data.monthLabel} to Accounts / Bursary for revision.`);
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to return payroll run');
    } finally {
      setBusyRunId(null);
    }
  };

  const handleApproveRelease = async (run: PayrollRun) => {
    setErrorMsg('');
    setToastMsg('');
    setBusyRunId(run.id);
    try {
      const {data} = await apiJson<PayrollRun>(`/api/owner/payroll/runs/${run.id}/approve-release`, {
        method: 'PATCH',
      });
      setToastMsg(
        `Proprietor approved fund release for ${data.monthLabel} · Net ${formatGhs(data.totalNetGhs)} + Statutory Remittances disbursed.`,
      );
      await refresh();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to release funds');
    } finally {
      setBusyRunId(null);
    }
  };

  if (loading && runs.length === 0 && profiles.length === 0) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        Loading statutory payroll, SSNIT, pension &amp; validation workflow...
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {standalone && (
        <header className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <div className="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400 dark:text-slate-500">
                Payroll, SSNIT, Tier 3 Pension &amp; Insurance Governance · {school.name}
              </div>
              <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
                3-Stage Statutory Payroll &amp; Fund Release Ledger
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
                1. Accounts / Bursary computes salaries, SSNIT (5.5% / 13%), Tier 3 pension, PAYE &amp; insurance · 2. Head / Principal &amp; Admin/IT Office co-validate · 3. Proprietor approves release of funds.
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-3.5 py-2 text-xs font-mono tabular-nums shrink-0">
              <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Active Role</div>
              <div className="font-bold text-slate-900 dark:text-white">{user.fullName}</div>
            </div>
          </div>
        </header>
      )}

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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* LEFT COLUMN: Payroll Batches + 3-Stage Governance Stepper */}
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Payroll Batches, SSNIT / Pension &amp; Sign-Off Queue
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums mt-0.5">
                Roster ({activeRosterTotals.count} staff): Net {formatGhs(activeRosterTotals.net)} · SSNIT EE{' '}
                {formatGhs(activeRosterTotals.ssnitEe)} · SSNIT ER {formatGhs(activeRosterTotals.ssnitEr)} · Tier 3{' '}
                {formatGhs(activeRosterTotals.tier3)} · Insurance {formatGhs(activeRosterTotals.insurance)}
              </p>
            </div>
          </div>

          {/* Stage 1 Action Bar: Compute Payroll Batch (Accounts / Bursary or Proprietor) */}
          {canComputePayroll ? (
            <form
              onSubmit={handleComputeRun}
              className="p-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-[#161F33] flex flex-wrap items-end gap-3"
            >
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Pay Period (YYYY-MM)</label>
                <input
                  type="month"
                  required
                  value={payPeriod}
                  onChange={(e) => {
                    const val = e.target.value;
                    setPayPeriod(val);
                    if (/^\d{4}-\d{2}$/.test(val)) {
                      const [y, m] = val.split('-');
                      const dt = new Date(Number(y), Number(m) - 1, 1);
                      setMonthLabel(dt.toLocaleDateString('en-US', {month: 'long', year: 'numeric'}));
                    }
                  }}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs font-mono min-h-[40px]"
                />
              </div>
              <div className="flex-1 min-w-[150px]">
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-200 mb-1">Schedule Label</label>
                <input
                  type="text"
                  required
                  value={monthLabel}
                  onChange={(e) => setMonthLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[40px]"
                />
              </div>
              <button
                type="submit"
                disabled={submittingRun}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap shrink-0"
              >
                <Calculator className="w-3.5 h-3.5" aria-hidden="true" />
                {submittingRun ? 'Computing...' : 'Compute & Submit Batch'}
              </button>
            </form>
          ) : (
            <div className="px-5 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-[#161F33] text-xs text-slate-600 dark:text-slate-300 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-slate-600 dark:text-slate-300 shrink-0" aria-hidden="true" />
              <span>
                Accounts / Bursary computes monthly salaries, SSNIT, Tier 3 pension &amp; insurance before sending batches to Head / Principal and Admin &amp; IT Office for validation.
              </span>
            </div>
          )}

          {/* Batches List */}
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {runs.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">No payroll runs computed yet.</div>
            ) : (
              runs.map((run) => {
                const badge = statusBadge(run.status);
                const expanded = expandedRunId === run.id;
                const principalDone = Boolean(run.principalValidatedAt);
                const adminItDone = Boolean(run.adminItValidatedAt);
                const proprietorDone = Boolean(run.proprietorApprovedAt) || run.status === 'paid';
                const canThisUserValidate =
                  canValidate &&
                  run.status !== 'paid' &&
                  run.status !== 'returned_for_revision' &&
                  ((isPrincipal && !principalDone) || (isAdminIt && !adminItDone));

                return (
                  <div key={run.id} className="p-5 space-y-4">
                    {/* Batch Header */}
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="text-base font-bold text-slate-900 dark:text-white">{run.monthLabel}</h3>
                          <span className={`rounded border px-2 py-0.5 text-[11px] font-mono font-semibold whitespace-nowrap ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          {run.staffCount} staff · Gross {formatGhs(run.totalGrossGhs)} · Employer Cost{' '}
                          <span className="font-semibold text-slate-900 dark:text-white">{formatGhs(run.totalEmployerCostGhs)}</span> · Net{' '}
                          <span className="font-bold text-slate-900 dark:text-white">{formatGhs(run.totalNetGhs)}</span>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedRunId(expanded ? null : run.id)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap"
                        >
                          {expanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                          Staff Breakdown
                        </button>
                        <button
                          type="button"
                          onClick={() => downloadPayrollRunPdf(school, run)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px] whitespace-nowrap"
                        >
                          <Download className="w-3.5 h-3.5" aria-hidden="true" />
                          PDF
                        </button>
                      </div>
                    </div>

                    {/* Statutory Breakdown Strip */}
                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px] font-mono tabular-nums">
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-2">
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">SSNIT EE (5.5%)</div>
                        <div className="font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(run.totalSsnitEmployeeGhs)}</div>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-2">
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">SSNIT ER (13%)</div>
                        <div className="font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(run.totalSsnitEmployerGhs)}</div>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-2">
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Tier 3 Pension</div>
                        <div className="font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(run.totalTier3PensionGhs)}</div>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-2">
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">GRA PAYE Tax</div>
                        <div className="font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(run.totalPayeTaxGhs)}</div>
                      </div>
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2.5 py-2">
                        <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Insurance</div>
                        <div className="font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(run.totalInsuranceGhs)}</div>
                      </div>
                    </div>

                    {/* Returned Notice */}
                    {run.status === 'returned_for_revision' && run.returnReason && (
                      <div className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-900 dark:text-red-200 flex items-start justify-between gap-3">
                        <div className="flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700 dark:text-red-400" aria-hidden="true" />
                          <div>
                            <div className="font-bold">Returned by {run.returnedBy ?? 'Validator'}</div>
                            <div className="mt-0.5">{run.returnReason}</div>
                          </div>
                        </div>
                        {canComputePayroll && (
                          <button
                            type="button"
                            disabled={busyRunId === run.id}
                            onClick={() => handleRecomputeReturnedRun(run)}
                            className="inline-flex items-center gap-1 rounded-lg bg-red-800 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Recompute &amp; Resubmit
                          </button>
                        )}
                      </div>
                    )}

                    {/* 4-Node Sign-Off & Authorization Stepper */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
                      <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/40 p-2.5">
                        <div className="flex items-center justify-between font-semibold text-emerald-900 dark:text-emerald-200">
                          <span>1. Accounts</span>
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                        </div>
                        <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-200 truncate">{run.processedBy}</div>
                        <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">{run.processedAt.slice(0, 10)}</div>
                      </div>

                      <div
                        className={`rounded-lg border p-2.5 ${
                          principalDone ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                          <span>2a. Principal</span>
                          {principalDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-200 truncate">
                          {run.principalValidatedBy ?? 'Awaiting sign-off'}
                        </div>
                        {run.principalValidatedAt && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {run.principalValidatedAt.slice(0, 10)}
                          </div>
                        )}
                      </div>

                      <div
                        className={`rounded-lg border p-2.5 ${
                          adminItDone ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                          <span>2b. Admin &amp; IT</span>
                          {adminItDone ? (
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-200 truncate">
                          {run.adminItValidatedBy ?? 'Awaiting sign-off'}
                        </div>
                        {run.adminItValidatedAt && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {run.adminItValidatedAt.slice(0, 10)}
                          </div>
                        )}
                      </div>

                      <div
                        className={`rounded-lg border p-2.5 ${
                          proprietorDone ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50/60 dark:bg-emerald-950/40' : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]'
                        }`}
                      >
                        <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                          <span>3. Proprietor</span>
                          {proprietorDone ? (
                            <Banknote className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                          ) : (
                            <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" aria-hidden="true" />
                          )}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-700 dark:text-slate-200 truncate">
                          {run.proprietorApprovedBy ?? (run.status === 'ready_for_proprietor' ? 'Ready to Release' : 'Locked until 2/2')}
                        </div>
                        {run.proprietorApprovedAt && (
                          <div className="text-[10px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                            {run.proprietorApprovedAt.slice(0, 10)}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Validation Notes Summary */}
                    {(run.principalValidationNote || run.adminItValidationNote) && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 space-y-0.5 bg-slate-50 dark:bg-[#161F33] rounded-lg border border-slate-200 dark:border-slate-800 px-3 py-2">
                        {run.principalValidationNote && (
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">Principal note:</span>{' '}
                            {run.principalValidationNote}
                          </div>
                        )}
                        {run.adminItValidationNote && (
                          <div>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">Admin &amp; IT note:</span>{' '}
                            {run.adminItValidationNote}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Role-Contextual Action Controls */}
                    {run.status !== 'paid' && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        {canThisUserValidate && (
                          <>
                            <input
                              type="text"
                              value={validationNotes[run.id] ?? ''}
                              onChange={(e) =>
                                setValidationNotes((prev) => ({...prev, [run.id]: e.target.value}))
                              }
                              placeholder="Optional validation note (SSNIT / staff verification)..."
                              className="flex-1 min-w-[200px] rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs min-h-[38px]"
                            />
                            <button
                              type="button"
                              disabled={busyRunId === run.id}
                              onClick={() => handleValidateRun(run)}
                              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                            >
                              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                              {isPrincipal ? 'Validate (Head / Principal)' : 'Validate (Admin & IT Office)'}
                            </button>
                          </>
                        )}

                        {canReleaseFunds && run.status === 'ready_for_proprietor' && (
                          <button
                            type="button"
                            disabled={busyRunId === run.id}
                            onClick={() => handleApproveRelease(run)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-4 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0"
                          >
                            <Banknote className="w-4 h-4" aria-hidden="true" />
                            Approve &amp; Release Funds ({formatGhs(run.totalNetGhs)})
                          </button>
                        )}

                        {canReleaseFunds &&
                          run.status !== 'ready_for_proprietor' &&
                          run.status !== 'returned_for_revision' && (
                            <span className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 italic">
                              Fund release unlocks after Head/Principal ({principalDone ? 'Done' : 'Pending'}) &amp; Admin/IT ({adminItDone ? 'Done' : 'Pending'}) validate.
                            </span>
                          )}

                        {canReturn && run.status !== 'returned_for_revision' && (
                          <button
                            type="button"
                            onClick={() => {
                              setReturningRunId(returningRunId === run.id ? null : run.id);
                              setReturnReason('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-3 py-1.5 text-xs font-semibold text-red-800 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50 min-h-[38px] whitespace-nowrap shrink-0 ml-auto"
                          >
                            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                            Return to Accounts
                          </button>
                        )}
                      </div>
                    )}

                    {/* Inline Return Reason Box */}
                    {returningRunId === run.id && (
                      <div className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50/70 dark:bg-red-950/40 p-3 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={returnReason}
                          onChange={(e) => setReturnReason(e.target.value)}
                          placeholder="State correction needed (e.g. Update Tier 3 or SSNIT figure for Basic 5 lead)"
                          className="flex-1 min-w-[200px] rounded-lg border border-red-300 dark:border-red-700/80 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs min-h-[36px]"
                        />
                        <button
                          type="button"
                          disabled={busyRunId === run.id}
                          onClick={() => handleReturnRun(run.id)}
                          className="rounded-lg bg-red-800 text-white px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap"
                        >
                          Confirm Return
                        </button>
                      </div>
                    )}

                    {/* Itemized Staff Statutory Breakdown */}
                    {expanded && (
                      <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-lg">
                        <table className="w-full text-left text-[11px]">
                          <thead className="bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                            <tr>
                              <th className="px-2.5 py-2 font-semibold">Staff</th>
                              <th className="px-2.5 py-2 font-semibold text-right">Base+Allow</th>
                              <th className="px-2.5 py-2 font-semibold text-right">SSNIT 5.5%</th>
                              <th className="px-2.5 py-2 font-semibold text-right">SSNIT 13%</th>
                              <th className="px-2.5 py-2 font-semibold text-right">Tier 3</th>
                              <th className="px-2.5 py-2 font-semibold text-right">PAYE</th>
                              <th className="px-2.5 py-2 font-semibold text-right">Insurance</th>
                              <th className="px-2.5 py-2 font-semibold text-right">Net Pay</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono tabular-nums">
                            {run.items.map((item) => (
                              <tr key={item.profileId}>
                                <td className="px-2.5 py-2 font-sans font-semibold text-slate-900 dark:text-white">
                                  {item.staffName}
                                  <div className="text-[10px] font-normal text-slate-500 dark:text-slate-400 dark:text-slate-500">{item.roleTitle}</div>
                                </td>
                                <td className="px-2.5 py-2 text-right">
                                  {(item.baseSalaryGhs + item.allowancesGhs).toFixed(2)}
                                </td>
                                <td className="px-2.5 py-2 text-right">{item.ssnitEmployeeGhs.toFixed(2)}</td>
                                <td className="px-2.5 py-2 text-right text-slate-600 dark:text-slate-300">
                                  {item.ssnitEmployerGhs.toFixed(2)}
                                </td>
                                <td className="px-2.5 py-2 text-right">{item.tier3PensionGhs.toFixed(2)}</td>
                                <td className="px-2.5 py-2 text-right">{item.payeTaxGhs.toFixed(2)}</td>
                                <td className="px-2.5 py-2 text-right">{item.insuranceDeductionGhs.toFixed(2)}</td>
                                <td className="px-2.5 py-2 text-right font-bold text-slate-900 dark:text-white">
                                  {item.netSalaryGhs.toFixed(2)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* RIGHT COLUMN: Staff Salary & Statutory Profile Roster (SSNIT / Pension / Insurance) */}
        <section className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 self-start">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Staff Statutory Salary Roster (SSNIT, Pension &amp; Insurance)
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
              Accounts / Bursary configures monthly base pay, SSNIT 5.5%/13%, Tier 3 pension, PAYE &amp; insurance deductions.
            </p>
          </div>

          <div className="max-h-72 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
            {profiles.map((p) => (
              <div key={p.id} className="p-3 space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 dark:text-white truncate">{p.staffName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500 truncate">
                      {p.roleTitle} · {p.paymentChannel} ({p.accountRef})
                    </div>
                  </div>
                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="font-bold text-slate-900 dark:text-white">{formatGhs(p.netSalaryGhs)}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400 dark:text-slate-500">Gross {(p.baseSalaryGhs + p.allowancesGhs).toFixed(0)}</div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  <span>SSNIT EE: {p.ssnitEmployeeGhs.toFixed(2)}</span>
                  <span>SSNIT ER: {p.ssnitEmployerGhs.toFixed(2)}</span>
                  <span>Tier 3: {p.tier3PensionGhs.toFixed(2)}</span>
                  <span>PAYE: {p.payeTaxGhs.toFixed(2)}</span>
                  <span>Ins: {p.insuranceDeductionGhs.toFixed(2)}</span>
                </div>
              </div>
            ))}
          </div>

          {canEditProfiles && (
            <form onSubmit={handleSaveProfile} className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-900 dark:text-white">Add Staff Statutory Profile</span>
                <button
                  type="button"
                  onClick={() => applyGhanaStatutoryPreset(baseSalary)}
                  className="text-[11px] font-semibold text-indigo-700 dark:text-blue-300 hover:underline whitespace-nowrap"
                >
                  Auto-Compute Ghana SSNIT 5.5%/13% &amp; PAYE
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="text"
                  required
                  value={staffName}
                  onChange={(e) => setStaffName(e.target.value)}
                  placeholder="Full Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  required
                  value={roleTitle}
                  onChange={(e) => setRoleTitle(e.target.value)}
                  placeholder="Role Title (e.g. ICT Coordinator)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px]"
                />
                <input
                  type="text"
                  required
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="Department"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px]"
                />
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as StaffPayrollProfile['paymentChannel'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[38px]"
                >
                  <option value="MTN MoMo">MTN MoMo</option>
                  <option value="Telecel Cash">Telecel Cash</option>
                  <option value="GCB Bank">GCB Bank</option>
                  <option value="Ecobank Ghana">Ecobank Ghana</option>
                  <option value="Stanbic Bank">Stanbic Bank</option>
                </select>

                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">Base Salary (GHS)</label>
                  <input
                    type="number"
                    required
                    min={0}
                    step="0.01"
                    value={baseSalary}
                    onChange={(e) => setBaseSalary(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">Allowances (GHS)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={allowances}
                    onChange={(e) => setAllowances(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">SSNIT Employee (5.5%)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={ssnitEmp}
                    onChange={(e) => setSsnitEmp(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">SSNIT Employer (13%)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={ssnitEr}
                    onChange={(e) => setSsnitEr(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">Tier 3 Pension (GHS)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={tier3}
                    onChange={(e) => setTier3(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">GRA PAYE Tax (GHS)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={payeTax}
                    onChange={(e) => setPayeTax(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">Insurance Deduction</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={insurance}
                    onChange={(e) => setInsurance(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-0.5">Other Deductions</label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={otherDeduct}
                    onChange={(e) => setOtherDeduct(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs font-mono min-h-[36px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <input
                  type="text"
                  required
                  value={accountRef}
                  onChange={(e) => setAccountRef(e.target.value)}
                  placeholder="MoMo Number / Bank Account Ref"
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono min-h-[38px]"
                />
              </div>

              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-3 py-2 flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-slate-600 dark:text-slate-300">Deduct: {formatGhs(draftDeductions)}</span>
                <span className="font-bold text-slate-900 dark:text-white">Projected Net: {formatGhs(draftNetPay)}</span>
              </div>

              <button
                type="submit"
                disabled={savingProfile}
                className="w-full rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-2 text-xs font-semibold min-h-[40px]"
              >
                {savingProfile ? 'Saving Profile...' : 'Save Statutory Staff Profile'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
