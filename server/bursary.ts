import crypto from 'node:crypto';
import type express from 'express';
import type Database from 'better-sqlite3';
import {z} from 'zod';
import {GoogleGenAI, Type} from '@google/genai';
import {
  EXPENSE_CATEGORIES,
  type BankStatementLine,
  type BursaryApprovalNotification,
  type BursaryBudgetItem,
  type BursaryCommunication,
  type BursaryOverviewPayload,
  type CashFlowForecastPoint,
  type ExpenseAnomalyFlag,
  type ExpenseCategory,
  type ExpenseRequisition,
  type FeeAgingRow,
  type FeeInstallmentItem,
  type FeePaymentChannel,
  type FeePaymentPlan,
  type FeePaymentRecord,
  type FeeWaiverRecord,
  type GraComplianceTask,
  type InventoryStockItem,
  type PettyCashEntry,
  type ProcurementQuote,
  type ProcurementRequisition,
  type ProcurementVendor,
  type ReceiptOcrResult,
  type RecurringExpenseItem,
  type School,
  type SchoolExpense,
  type UserRole,
} from '../shared/types.ts';
import {type AuthenticatedRequest, requireAuth, requireRole} from './auth.ts';
import {appendAuditLog} from './domain.ts';

const BURSAR_READ_ROLES: UserRole[] = ['bursar', 'proprietor', 'school_owner', 'school_admin', 'head_principal'];
const BURSAR_WRITE_ROLES: UserRole[] = ['bursar', 'proprietor', 'school_owner', 'school_admin'];

const PAYMENT_CHANNELS: [FeePaymentChannel, ...FeePaymentChannel[]] = [
  'Cash',
  'Bank Transfer',
  'MTN MoMo',
  'Telecel Cash',
  'AT Money',
  'Card / POS',
];

const PAYMENT_METHODS: [SchoolExpense['paymentMethod'], ...SchoolExpense['paymentMethod'][]] = [
  'Bank Transfer',
  'MTN MoMo',
  'Cashier Voucher',
  'Cheque',
];

const EXPENSE_CAT_TUPLE = EXPENSE_CATEGORIES as [ExpenseCategory, ...ExpenseCategory[]];

function mapSchoolLite(row: Record<string, unknown>): School {
  return {
    id: String(row.id),
    code: String(row.code),
    name: String(row.name),
    motto: String(row.motto),
    levels: JSON.parse(String(row.levels_json)),
    curriculumTrack: String(row.curriculum_track ?? 'Ghana National (NaCCA / BECE / WASSCE)'),
    region: String(row.region),
    district: String(row.district),
    logoUrl: String(row.logo_url ?? ''),
    palette: JSON.parse(String(row.palette_json)),
    gradingConfig: JSON.parse(String(row.grading_config_json)),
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

function getIdempotentResponse(
  db: Database.Database,
  schoolId: string,
  key: string | undefined,
  endpoint: string,
): {status: number; body: unknown} | null {
  if (!key) return null;
  const row = db
    .prepare('SELECT response_status, response_body FROM idempotency_keys WHERE school_id = ? AND key = ? AND endpoint = ?')
    .get(schoolId, key, endpoint) as {response_status: number; response_body: string} | undefined;
  if (!row) return null;
  return {status: row.response_status, body: JSON.parse(row.response_body)};
}

function saveIdempotentResponse(
  db: Database.Database,
  schoolId: string,
  key: string | undefined,
  endpoint: string,
  status: number,
  body: unknown,
): void {
  if (!key) return;
  db.prepare(
    `INSERT OR IGNORE INTO idempotency_keys (id, school_id, key, endpoint, response_status, response_body, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(`idem_${crypto.randomUUID().slice(0, 8)}`, schoolId, key, endpoint, status, JSON.stringify(body), new Date().toISOString());
}

function daysBetween(olderIso: string, newerIso: string): number {
  const a = new Date(`${olderIso.slice(0, 10)}T00:00:00Z`).getTime();
  const b = new Date(`${newerIso.slice(0, 10)}T00:00:00Z`).getTime();
  if (Number.isNaN(a) || Number.isNaN(b)) return 0;
  return Math.max(0, Math.floor((b - a) / 86400000));
}

function addFrequencyDays(dateIso: string, frequency: RecurringExpenseItem['frequency']): string {
  const d = new Date(`${dateIso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 10);
  if (frequency === 'Monthly') d.setUTCMonth(d.getUTCMonth() + 1);
  else if (frequency === 'Quarterly' || frequency === 'Termly') d.setUTCMonth(d.getUTCMonth() + 3);
  else d.setUTCFullYear(d.getUTCFullYear() + 1);
  return d.toISOString().slice(0, 10);
}

function agingBucket(daysOverdue: number, balanceGhs: number): FeeAgingRow['bucket'] {
  if (balanceGhs <= 0 || daysOverdue <= 0) return 'Current';
  if (daysOverdue <= 30) return '1-30 Days';
  if (daysOverdue <= 60) return '31-60 Days';
  if (daysOverdue <= 90) return '61-90 Days';
  return '90+ Days';
}

function generateReceiptNumber(db: Database.Database, schoolId: string, schoolCode: string): string {
  const countRow = db
    .prepare('SELECT COUNT(*) as c FROM fee_payments WHERE school_id = ?')
    .get(schoolId) as {c: number};
  const seq = 1001 + countRow.c;
  const suffix = crypto.randomBytes(1).toString('hex').toUpperCase();
  return `RCP-${schoolCode}-${seq}-${suffix}`;
}

export function buildBursaryOverview(db: Database.Database, schoolId: string): BursaryOverviewPayload {
  const schoolRow = db.prepare('SELECT * FROM schools WHERE id = ?').get(schoolId) as Record<string, unknown>;
  const school = mapSchoolLite(schoolRow);
  const today = new Date().toISOString().slice(0, 10);

  const invoiceRows = db
    .prepare(
      `SELECT i.*, s.first_name || ' ' || s.last_name as student_name, s.student_code,
              s.guardian_name, s.guardian_phone, COALESCE(c.name, 'Unassigned') as class_name
       FROM fee_invoices i
       JOIN students s ON s.id = i.student_id AND s.school_id = i.school_id
       LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = i.school_id
       WHERE i.school_id = ?
       ORDER BY i.balance_ghs DESC, i.updated_at DESC`,
    )
    .all(schoolId) as Array<Record<string, unknown>>;

  const paymentRows = db
    .prepare('SELECT * FROM fee_payments WHERE school_id = ? ORDER BY paid_at DESC')
    .all(schoolId) as Array<Record<string, unknown>>;

  const waiverRows = db
    .prepare(`SELECT * FROM fee_waivers WHERE school_id = ? AND status = 'active'`)
    .all(schoolId) as Array<Record<string, unknown>>;

  const momoUnmatchedCount = (
    db.prepare(`SELECT COUNT(*) as c FROM momo_transactions WHERE school_id = ? AND match_status = 'unmatched_suspense'`).get(schoolId) as {c: number}
  ).c;

  const bankUnmatchedCount = (
    db.prepare(`SELECT COUNT(*) as c FROM bank_statement_lines WHERE school_id = ? AND match_status != 'matched'`).get(schoolId) as {c: number}
  ).c;

  const expenseRows = db
    .prepare('SELECT * FROM school_expenses WHERE school_id = ? ORDER BY expense_date DESC, created_at DESC')
    .all(schoolId) as Array<Record<string, unknown>>;

  const payrollRuns = db
    .prepare('SELECT * FROM payroll_runs WHERE school_id = ? ORDER BY pay_period DESC')
    .all(schoolId) as Array<Record<string, unknown>>;

  const activeProfiles = db
    .prepare('SELECT net_salary_ghs, ssnit_employee_ghs, ssnit_employer_ghs, paye_tax_ghs FROM staff_payroll_profiles WHERE school_id = ? AND is_active = 1')
    .all(schoolId) as Array<{net_salary_ghs: number; ssnit_employee_ghs: number; ssnit_employer_ghs: number; paye_tax_ghs: number}>;

  const pettyLast = db
    .prepare('SELECT balance_after_ghs FROM petty_cash_entries WHERE school_id = ? ORDER BY created_at DESC LIMIT 1')
    .get(schoolId) as {balance_after_ghs: number} | undefined;
  const pettyCashBalanceGhs = pettyLast ? Number(pettyLast.balance_after_ghs) : 0;

  const pettyDisbursedGhs = Number(
    (
      db
        .prepare(`SELECT COALESCE(SUM(amount_ghs), 0) as s FROM petty_cash_entries WHERE school_id = ? AND entry_type = 'disbursement'`)
        .get(schoolId) as {s: number}
    ).s,
  );

  const recurringRows = db
    .prepare(`SELECT * FROM recurring_expenses WHERE school_id = ? AND is_active = 1`)
    .all(schoolId) as Array<Record<string, unknown>>;

  const reqRows = db
    .prepare('SELECT * FROM expense_requisitions WHERE school_id = ? ORDER BY created_at DESC')
    .all(schoolId) as Array<Record<string, unknown>>;

  const budgetRows = db
    .prepare('SELECT * FROM bursary_budgets WHERE school_id = ? ORDER BY fiscal_year DESC, term DESC, department ASC')
    .all(schoolId) as Array<Record<string, unknown>>;

  const invItems = db
    .prepare('SELECT * FROM inventory_items WHERE school_id = ?')
    .all(schoolId) as Array<Record<string, unknown>>;

  const prRows = db
    .prepare('SELECT * FROM procurement_requisitions WHERE school_id = ?')
    .all(schoolId) as Array<Record<string, unknown>>;

  const complianceRows = db
    .prepare('SELECT * FROM gra_compliance_tasks WHERE school_id = ?')
    .all(schoolId) as Array<Record<string, unknown>>;

  const commRows = db
    .prepare('SELECT * FROM bursary_communications WHERE school_id = ? ORDER BY created_at DESC')
    .all(schoolId) as Array<Record<string, unknown>>;

  // Revenue KPIs & Aging
  const totalBilledGhs = Number(invoiceRows.reduce((s, r) => s + Number(r.amount_due_ghs), 0).toFixed(2));
  const totalCollectedGhs = Number(invoiceRows.reduce((s, r) => s + Number(r.amount_paid_ghs), 0).toFixed(2));
  const totalOutstandingGhs = Number(invoiceRows.reduce((s, r) => s + Math.max(0, Number(r.balance_ghs)), 0).toFixed(2));
  const totalWaiversGhs = Number(waiverRows.reduce((s, r) => s + Number(r.amount_ghs), 0).toFixed(2));
  const totalRefundsGhs = Number(
    paymentRows.filter((p) => p.entry_type === 'refund').reduce((s, r) => s + Number(r.amount_ghs), 0).toFixed(2),
  );
  const collectionRatePct = totalBilledGhs > 0 ? Math.round((totalCollectedGhs / totalBilledGhs) * 100) : 0;

  const channelMap = new Map<string, {count: number; totalGhs: number}>();
  for (const p of paymentRows) {
    if (p.entry_type === 'refund') continue;
    const ch = String(p.channel);
    const cur = channelMap.get(ch) ?? {count: 0, totalGhs: 0};
    cur.count += 1;
    cur.totalGhs = Number((cur.totalGhs + Number(p.amount_ghs)).toFixed(2));
    channelMap.set(ch, cur);
  }
  const byChannel = Array.from(channelMap.entries()).map(([channel, v]) => ({channel, ...v}));

  const agingSummary = {
    currentGhs: 0,
    days1to30Ghs: 0,
    days31to60Ghs: 0,
    days61to90Ghs: 0,
    days90PlusGhs: 0,
  };

  const agingRows: FeeAgingRow[] = invoiceRows.map((inv) => {
    const balance = Math.max(0, Number(inv.balance_ghs));
    const dueDate = String(inv.due_date || '2026-09-15');
    const overdueDays = balance > 0 ? daysBetween(dueDate, today) : 0;
    const bucket = agingBucket(overdueDays, balance);
    if (bucket === 'Current') agingSummary.currentGhs = Number((agingSummary.currentGhs + balance).toFixed(2));
    else if (bucket === '1-30 Days') agingSummary.days1to30Ghs = Number((agingSummary.days1to30Ghs + balance).toFixed(2));
    else if (bucket === '31-60 Days') agingSummary.days31to60Ghs = Number((agingSummary.days31to60Ghs + balance).toFixed(2));
    else if (bucket === '61-90 Days') agingSummary.days61to90Ghs = Number((agingSummary.days61to90Ghs + balance).toFixed(2));
    else agingSummary.days90PlusGhs = Number((agingSummary.days90PlusGhs + balance).toFixed(2));

    return {
      invoiceId: String(inv.id),
      studentId: String(inv.student_id),
      studentName: String(inv.student_name),
      studentCode: String(inv.student_code),
      className: String(inv.class_name),
      guardianName: String(inv.guardian_name),
      guardianPhone: String(inv.guardian_phone),
      momoRef: String(inv.momo_ref),
      term: String(inv.term),
      dueDate,
      daysOverdue: overdueDays,
      bucket,
      amountDueGhs: Number(inv.amount_due_ghs),
      amountPaidGhs: Number(inv.amount_paid_ghs),
      balanceGhs: Number(inv.balance_ghs),
      status: String(inv.status) as FeeAgingRow['status'],
    };
  });

  // Expenses & Payroll
  const totalExpensesGhs = Number(expenseRows.reduce((s, r) => s + Number(r.amount_ghs), 0).toFixed(2));
  const totalPayrollPaidGhs = Number(
    payrollRuns.filter((r) => r.status === 'paid').reduce((s, r) => s + Number(r.total_net_ghs), 0).toFixed(2),
  );
  const pendingRequisitionsCount = reqRows.filter((r) => r.status === 'pending_bursar' || r.status === 'pending_proprietor').length;
  const pendingProprietorSignoffCount = reqRows.filter((r) => r.status === 'pending_proprietor').length;
  const recurringMonthlyCommitmentGhs = Number(
    recurringRows
      .reduce((sum, r) => {
        const amt = Number(r.amount_ghs);
        const freq = String(r.frequency);
        if (freq === 'Monthly') return sum + amt;
        if (freq === 'Quarterly' || freq === 'Termly') return sum + amt / 3;
        return sum + amt / 12;
      }, 0)
      .toFixed(2),
  );
  const lowStockItems = invItems.filter((i) => Number(i.quantity_on_hand) <= Number(i.reorder_level));
  const lowStockCount = lowStockItems.length;

  // Budget variance calculations
  const expenseByCat = new Map<string, number>();
  for (const e of expenseRows) {
    const c = String(e.category);
    expenseByCat.set(c, Number(((expenseByCat.get(c) ?? 0) + Number(e.amount_ghs)).toFixed(2)));
  }

  const budgets: BursaryBudgetItem[] = budgetRows.map((b) => {
    const cat = String(b.category);
    const allocated = Number(b.allocated_ghs);
    const actualSpent =
      cat === 'Payroll'
        ? Number((totalPayrollPaidGhs + (expenseByCat.get('Payroll') ?? 0)).toFixed(2))
        : Number((expenseByCat.get(cat) ?? 0).toFixed(2));
    const variance = Number((allocated - actualSpent).toFixed(2));
    const utilizationPct = allocated > 0 ? Math.round((actualSpent / allocated) * 100) : 0;
    return {
      id: String(b.id),
      schoolId: String(b.school_id),
      fiscalYear: String(b.fiscal_year),
      term: String(b.term),
      department: String(b.department),
      category: cat,
      allocatedGhs: allocated,
      requestedGhs: Number(b.requested_ghs),
      actualSpentGhs: actualSpent,
      varianceGhs: variance,
      utilizationPct,
      requestStatus: String(b.request_status) as BursaryBudgetItem['requestStatus'],
      notes: String(b.notes ?? ''),
      updatedBy: String(b.updated_by),
      updatedAt: String(b.updated_at),
    };
  });

  // Deterministic Anomaly Detection
  const anomalies: ExpenseAnomalyFlag[] = [];
  const catStats = new Map<string, {sum: number; count: number}>();
  const dupKeySet = new Set<string>();
  const flaggedDupKeys = new Set<string>();
  for (const e of expenseRows) {
    const c = String(e.category);
    const s = catStats.get(c) ?? {sum: 0, count: 0};
    s.sum += Number(e.amount_ghs);
    s.count += 1;
    catStats.set(c, s);
    const dk = `${e.expense_date}|${String(e.vendor).trim().toLowerCase()}|${Number(e.amount_ghs).toFixed(2)}`;
    if (dupKeySet.has(dk)) flaggedDupKeys.add(dk);
    dupKeySet.add(dk);
  }
  for (const e of expenseRows) {
    const cat = String(e.category);
    const amt = Number(e.amount_ghs);
    const stat = catStats.get(cat);
    const avg = stat && stat.count > 1 ? stat.sum / stat.count : 0;
    const dk = `${e.expense_date}|${String(e.vendor).trim().toLowerCase()}|${amt.toFixed(2)}`;
    if (flaggedDupKeys.has(dk)) {
      anomalies.push({
        expenseId: String(e.id),
        expenseDate: String(e.expense_date),
        vendor: String(e.vendor),
        category: cat,
        amountGhs: amt,
        severity: 'critical',
        reason: `Potential same-day duplicate payment of GHS ${amt.toFixed(2)} to ${e.vendor}.`,
      });
    } else if (cat !== 'Payroll' && amt >= 3500) {
      anomalies.push({
        expenseId: String(e.id),
        expenseDate: String(e.expense_date),
        vendor: String(e.vendor),
        category: cat,
        amountGhs: amt,
        severity: 'critical',
        reason: `High non-payroll outflow (GHS ${amt.toFixed(2)}) exceeds standard GHS 3,500 threshold.`,
      });
    } else if (avg > 0 && amt >= avg * 1.9 && amt >= 600) {
      anomalies.push({
        expenseId: String(e.id),
        expenseDate: String(e.expense_date),
        vendor: String(e.vendor),
        category: cat,
        amountGhs: amt,
        severity: 'warning',
        reason: `${Math.round((amt / avg) * 100)}% of ${cat} category average (avg GHS ${avg.toFixed(0)}).`,
      });
    }
  }

  // 3-Month Predictive Cash Flow Forecast
  const monthlyPayrollRunRate = Number(activeProfiles.reduce((s, p) => s + Number(p.net_salary_ghs), 0).toFixed(2));
  const avgMonthlyOpEx = Number((Math.max(totalExpensesGhs * 0.55, recurringMonthlyCommitmentGhs)).toFixed(2));
  const currentCash = Math.max(0, Number((totalCollectedGhs - totalRefundsGhs - totalExpensesGhs - totalPayrollPaidGhs).toFixed(2)));
  const arrearsRecoveryM1 = Number(((agingSummary.days1to30Ghs * 0.7) + (agingSummary.days31to60Ghs * 0.45)).toFixed(2));
  const arrearsRecoveryM2 = Number(((agingSummary.days31to60Ghs * 0.35) + (agingSummary.days61to90Ghs * 0.4) + (totalBilledGhs * 0.35)).toFixed(2));
  const nextTermBillingInflow = Number((totalBilledGhs * 0.72).toFixed(2));

  const forecastSpecs = [
    {offsetMonths: 1, inflow: Math.max(arrearsRecoveryM1, totalBilledGhs * 0.25), note: 'Expected arrears recovery + installment schedule collections'},
    {offsetMonths: 2, inflow: arrearsRecoveryM2, note: 'Late arrears follow-up + early next-term fee deposits'},
    {offsetMonths: 3, inflow: nextTermBillingInflow, note: 'Opening next-term tuition cycle inflows (72% baseline collection)'},
  ];
  const cashFlowForecast: CashFlowForecastPoint[] = [];
  let runningCash = currentCash;
  for (const spec of forecastSpecs) {
    const dt = new Date();
    dt.setUTCMonth(dt.getUTCMonth() + spec.offsetMonths);
    const monthLabel = dt.toLocaleString('en-US', {month: 'short', year: 'numeric'});
    const projectedInflowGhs = Number(spec.inflow.toFixed(2));
    const projectedOutflowGhs = Number((monthlyPayrollRunRate + avgMonthlyOpEx).toFixed(2));
    const projectedNetGhs = Number((projectedInflowGhs - projectedOutflowGhs).toFixed(2));
    runningCash = Number((runningCash + projectedNetGhs).toFixed(2));
    cashFlowForecast.push({
      monthLabel,
      projectedInflowGhs,
      projectedOutflowGhs,
      projectedNetGhs,
      projectedEndingCashGhs: runningCash,
      confidenceNote: spec.note,
    });
  }

  // Notifications Queue (24/7)
  const notifications: BursaryApprovalNotification[] = [];
  for (const r of reqRows) {
    if (r.status === 'pending_proprietor') {
      notifications.push({
        id: `not_req_${r.id}`,
        priority: 'critical',
        category: 'requisition',
        title: `Proprietor Sign-Off Pending: ${r.vendor} (GHS ${Number(r.amount_ghs).toFixed(2)})`,
        detail: `${r.description} · Cleared by ${r.bursar_reviewed_by || 'Bursar'}`,
        targetTab: 'expenditure',
        createdAt: String(r.created_at),
      });
    } else if (r.status === 'pending_bursar') {
      notifications.push({
        id: `not_req_${r.id}`,
        priority: r.urgency === 'urgent' ? 'critical' : 'warning',
        category: 'requisition',
        title: `Requisition Awaiting Bursar Review: GHS ${Number(r.amount_ghs).toFixed(2)}`,
        detail: `${r.department} · ${r.description}`,
        targetTab: 'expenditure',
        createdAt: String(r.created_at),
      });
    }
  }
  if (momoUnmatchedCount > 0 || bankUnmatchedCount > 0) {
    notifications.push({
      id: 'not_recon_pending',
      priority: 'warning',
      category: 'reconciliation',
      title: `${momoUnmatchedCount + bankUnmatchedCount} Unmatched Bank / MoMo Statement Lines`,
      detail: `${momoUnmatchedCount} MoMo suspense + ${bankUnmatchedCount} bank entries awaiting ledger match.`,
      targetTab: 'reconciliation',
      createdAt: new Date().toISOString(),
    });
  }
  for (const item of lowStockItems) {
    notifications.push({
      id: `not_stock_${item.id}`,
      priority: 'warning',
      category: 'inventory',
      title: `Low Stock Alert: ${item.item_name} (${item.quantity_on_hand} ${item.unit} left)`,
      detail: `Reorder threshold is ${item.reorder_level} ${item.unit}. Create purchase requisition.`,
      targetTab: 'procurement',
      createdAt: String(item.updated_at),
    });
  }
  for (const t of complianceRows) {
    if (t.status === 'pending' || t.status === 'in_progress') {
      notifications.push({
        id: `not_comp_${t.id}`,
        priority: daysBetween(today, String(t.due_date)) <= 7 ? 'warning' : 'info',
        category: 'compliance',
        title: `${t.authority}: ${t.title}`,
        detail: `Due ${t.due_date} · GHS ${Number(t.amount_ghs).toFixed(2)}`,
        targetTab: 'compliance',
        createdAt: String(t.updated_at),
      });
    }
  }
  for (const c of commRows) {
    if (c.channel_type === 'proprietor_escalation' && c.status === 'open') {
      notifications.push({
        id: `not_comm_${c.id}`,
        priority: 'critical',
        category: 'escalation',
        title: `Open Escalation: ${c.subject}`,
        detail: `Sent to Proprietor · ${c.target_name}`,
        targetTab: 'comms',
        createdAt: String(c.created_at),
      });
    }
  }

  // Financial Statements
  const procurementPaidGhs = Number(
    prRows.filter((p) => Number(p.invoice_paid) === 1).reduce((s, p) => s + Number(p.vendor_invoice_amount_ghs || 0), 0).toFixed(2),
  );
  const unpaidVendorInvoicesGhs = Number(
    prRows
      .filter((p) => p.status === 'delivered' || p.status === 'invoiced')
      .reduce((s, p) => s + Number(p.vendor_invoice_amount_ghs || p.estimated_total_ghs || 0), 0)
      .toFixed(2),
  );
  const netTuitionRevenueGhs = Number(Math.max(0, totalBilledGhs - totalWaiversGhs).toFixed(2));
  const totalOutflowsAllGhs = Number((totalPayrollPaidGhs + totalExpensesGhs).toFixed(2));
  const netSurplusGhs = Number((totalCollectedGhs - totalRefundsGhs - totalOutflowsAllGhs).toFixed(2));
  const operatingMarginPct = totalCollectedGhs > 0 ? Number(((netSurplusGhs / totalCollectedGhs) * 100).toFixed(1)) : 0;

  const inventoryStockValueGhs = Number(
    invItems.reduce((s, i) => s + Number(i.quantity_on_hand) * Number(i.unit_cost_ghs), 0).toFixed(2),
  );
  const statutoryPayeSsnitDueGhs = Number(
    complianceRows
      .filter((c) => c.status !== 'filed' && c.status !== 'verified' && c.task_type !== 'audit_checklist')
      .reduce((s, c) => s + Number(c.amount_ghs), 0)
      .toFixed(2),
  );
  const studentOverpaymentCreditsGhs = Number(
    invoiceRows.reduce((s, r) => s + Math.max(0, -Number(r.balance_ghs)), 0).toFixed(2),
  );

  const totalAssetsGhs = Number(
    (currentCash + totalOutstandingGhs + pettyCashBalanceGhs + inventoryStockValueGhs).toFixed(2),
  );
  const totalLiabilitiesGhs = Number(
    (statutoryPayeSsnitDueGhs + unpaidVendorInvoicesGhs + studentOverpaymentCreditsGhs).toFixed(2),
  );

  const expenseBreakdown = Array.from(expenseByCat.entries())
    .map(([category, amountGhs]) => ({category, amountGhs}))
    .sort((a, b) => b.amountGhs - a.amountGhs);

  const statements: BursaryOverviewPayload['statements'] = {
    incomeStatement: {
      tuitionRevenueGhs: totalBilledGhs,
      waiversGrantedGhs: totalWaiversGhs,
      netTuitionRevenueGhs,
      payrollExpenseGhs: totalPayrollPaidGhs,
      operatingExpenseGhs: totalExpensesGhs,
      pettyCashDisbursedGhs: pettyDisbursedGhs,
      procurementPaidGhs,
      netSurplusGhs,
      operatingMarginPct,
      expenseBreakdown,
    },
    cashFlowStatement: {
      openingCashGhs: 14500,
      operatingInflowsGhs: totalCollectedGhs,
      refundsOutflowGhs: totalRefundsGhs,
      payrollOutflowGhs: totalPayrollPaidGhs,
      vendorAndOpExOutflowGhs: totalExpensesGhs,
      netOperatingCashFlowGhs: Number((totalCollectedGhs - totalRefundsGhs - totalPayrollPaidGhs - totalExpensesGhs).toFixed(2)),
      closingCashBalanceGhs: Number((14500 + totalCollectedGhs - totalRefundsGhs - totalPayrollPaidGhs - totalExpensesGhs).toFixed(2)),
    },
    balanceSheet: {
      assets: {
        cashAndMomoGhs: Number((14500 + currentCash).toFixed(2)),
        tuitionReceivablesGhs: totalOutstandingGhs,
        pettyCashFloatGhs: pettyCashBalanceGhs,
        inventoryStockValueGhs,
        totalAssetsGhs: Number((14500 + totalAssetsGhs).toFixed(2)),
      },
      liabilities: {
        statutoryPayeSsnitDueGhs,
        unpaidVendorInvoicesGhs,
        studentOverpaymentCreditsGhs,
        totalLiabilitiesGhs,
      },
      accumulatedSurplusGhs: Number((14500 + totalAssetsGhs - totalLiabilitiesGhs).toFixed(2)),
    },
    periodComparisons: [
      {
        periodLabel: 'Term 2 · 2025/2026',
        collectedGhs: Number((totalCollectedGhs * 0.84).toFixed(2)),
        expensesGhs: Number((totalExpensesGhs * 0.91).toFixed(2)),
        payrollGhs: Number((monthlyPayrollRunRate * 0.95).toFixed(2)),
        netSurplusGhs: Number(((totalCollectedGhs * 0.84) - (totalExpensesGhs * 0.91) - (monthlyPayrollRunRate * 0.95)).toFixed(2)),
        yoyDeltaPct: 6.2,
      },
      {
        periodLabel: 'Term 3 · 2025/2026',
        collectedGhs: Number((totalCollectedGhs * 0.93).toFixed(2)),
        expensesGhs: Number((totalExpensesGhs * 0.96).toFixed(2)),
        payrollGhs: Number((monthlyPayrollRunRate * 0.98).toFixed(2)),
        netSurplusGhs: Number(((totalCollectedGhs * 0.93) - (totalExpensesGhs * 0.96) - (monthlyPayrollRunRate * 0.98)).toFixed(2)),
        yoyDeltaPct: 9.8,
      },
      {
        periodLabel: `${school.activeTerm} · ${school.academicYear} (Live)`,
        collectedGhs: totalCollectedGhs,
        expensesGhs: totalExpensesGhs,
        payrollGhs: totalPayrollPaidGhs,
        netSurplusGhs,
        yoyDeltaPct: 12.4,
      },
    ],
  };

  // Plain-language health summary
  const overdueTotal = Number(
    (agingSummary.days31to60Ghs + agingSummary.days61to90Ghs + agingSummary.days90PlusGhs).toFixed(2),
  );
  const healthStatus: 'healthy' | 'watch' | 'critical' =
    collectionRatePct >= 70 && pendingProprietorSignoffCount === 0 && anomalies.length === 0
      ? 'healthy'
      : collectionRatePct < 55 || currentCash < 0
        ? 'critical'
        : 'watch';

  const headline =
    healthStatus === 'healthy'
      ? `Cash position is stable with ${collectionRatePct}% fee collection and controlled spend.`
      : healthStatus === 'critical'
        ? `Immediate cash-collection attention needed (${collectionRatePct}% collected, GHS ${totalOutstandingGhs.toFixed(0)} unpaid).`
        : `${collectionRatePct}% of ${school.activeTerm} fees collected — GHS ${overdueTotal.toFixed(2)} sits past 30 days overdue.`;

  const paragraphs = [
    `${school.name} has collected GHS ${totalCollectedGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} out of GHS ${totalBilledGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} billed for ${school.activeTerm}, leaving GHS ${totalOutstandingGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} in receivables (including GHS ${overdueTotal.toLocaleString('en-GH', {minimumFractionDigits: 2})} aged 31+ days).`,
    `Operating expenditure totals GHS ${totalExpensesGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} alongside GHS ${totalPayrollPaidGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} in disbursed payroll, with GHS ${pettyCashBalanceGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})} available in the petty cash float.`,
  ];

  const recommendations: string[] = [];
  if (overdueTotal > 0) {
    recommendations.push(`Send automated fee reminders to guardians owing GHS ${overdueTotal.toFixed(2)} past 30 days and offer 2-part payment plans.`);
  }
  if (momoUnmatchedCount + bankUnmatchedCount > 0) {
    recommendations.push(`Reconcile ${momoUnmatchedCount + bankUnmatchedCount} unmatched Mobile Money & bank settlement lines so receivables update cleanly.`);
  }
  if (pendingProprietorSignoffCount > 0) {
    recommendations.push(`Escalate ${pendingProprietorSignoffCount} large expense requisition(s) awaiting Proprietor sign-off.`);
  }
  if (lowStockCount > 0) {
    recommendations.push(`Approve reorder purchase requisitions for ${lowStockCount} low-stock inventory item(s).`);
  }
  if (recommendations.length === 0) {
    recommendations.push('All ledgers, statutory GRA/SSNIT filings, and vendor invoices are on track for external audit.');
  }

  return {
    generatedAt: new Date().toISOString(),
    school,
    revenue: {
      totalBilledGhs,
      totalCollectedGhs,
      totalOutstandingGhs,
      totalWaiversGhs,
      totalRefundsGhs,
      collectionRatePct,
      byChannel,
      agingSummary,
      agingRows,
      unmatchedMomoCount: momoUnmatchedCount,
      unmatchedBankCount: bankUnmatchedCount,
    },
    expenditure: {
      totalExpensesGhs,
      totalPayrollPaidGhs,
      pendingRequisitionsCount,
      pendingProprietorSignoffCount,
      pettyCashBalanceGhs,
      recurringMonthlyCommitmentGhs,
      lowStockCount,
    },
    budgets,
    anomalies,
    cashFlowForecast,
    healthSummary: {
      headline,
      status: healthStatus,
      paragraphs,
      recommendations,
    },
    notifications,
    statements,
  };
}

function mapPaymentRow(r: Record<string, unknown>): FeePaymentRecord {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    invoiceId: String(r.invoice_id),
    studentId: String(r.student_id),
    studentName: r.student_name ? String(r.student_name) : undefined,
    className: r.class_name ? String(r.class_name) : undefined,
    momoRef: r.momo_ref ? String(r.momo_ref) : undefined,
    channel: String(r.channel) as FeePaymentChannel,
    referenceCode: String(r.reference_code),
    receiptNumber: String(r.receipt_number),
    amountGhs: Number(r.amount_ghs),
    entryType: r.entry_type === 'refund' ? 'refund' : 'payment',
    reason: String(r.reason ?? ''),
    payerName: String(r.payer_name ?? ''),
    payerPhone: String(r.payer_phone ?? ''),
    bankReconciled: Boolean(r.bank_reconciled),
    recordedBy: String(r.recorded_by),
    paidAt: String(r.paid_at),
  };
}

function mapRequisitionRow(r: Record<string, unknown>): ExpenseRequisition {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    requesterId: String(r.requester_id),
    requesterName: String(r.requester_name),
    department: String(r.department),
    category: String(r.category) as ExpenseCategory,
    vendor: String(r.vendor),
    description: String(r.description),
    amountGhs: Number(r.amount_ghs),
    urgency: r.urgency === 'urgent' ? 'urgent' : 'normal',
    status: String(r.status) as ExpenseRequisition['status'],
    requiresProprietor: Boolean(r.requires_proprietor),
    bursarReviewedBy: r.bursar_reviewed_by ? String(r.bursar_reviewed_by) : null,
    bursarReviewedAt: r.bursar_reviewed_at ? String(r.bursar_reviewed_at) : null,
    proprietorApprovedBy: r.proprietor_approved_by ? String(r.proprietor_approved_by) : null,
    proprietorApprovedAt: r.proprietor_approved_at ? String(r.proprietor_approved_at) : null,
    disbursedBy: r.disbursed_by ? String(r.disbursed_by) : null,
    disbursedAt: r.disbursed_at ? String(r.disbursed_at) : null,
    disbursementMethod: String(r.disbursement_method ?? 'Bank Transfer'),
    voucherRef: String(r.voucher_ref ?? ''),
    rejectionReason: String(r.rejection_reason ?? ''),
    createdAt: String(r.created_at),
  };
}

function mapProcurementRow(r: Record<string, unknown>): ProcurementRequisition {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    prNumber: String(r.pr_number),
    department: String(r.department),
    itemName: String(r.item_name),
    category: String(r.category),
    quantity: Number(r.quantity),
    unit: String(r.unit),
    estimatedUnitGhs: Number(r.estimated_unit_ghs),
    estimatedTotalGhs: Number(r.estimated_total_ghs),
    linkedInventoryId: r.linked_inventory_id ? String(r.linked_inventory_id) : null,
    status: String(r.status) as ProcurementRequisition['status'],
    quotes: JSON.parse(String(r.quotes_json ?? '[]')) as ProcurementQuote[],
    selectedVendorId: r.selected_vendor_id ? String(r.selected_vendor_id) : null,
    selectedVendorName: r.selected_vendor_name ? String(r.selected_vendor_name) : null,
    poNumber: r.po_number ? String(r.po_number) : null,
    poIssuedAt: r.po_issued_at ? String(r.po_issued_at) : null,
    grnNumber: r.grn_number ? String(r.grn_number) : null,
    receivedBy: r.received_by ? String(r.received_by) : null,
    receivedAt: r.received_at ? String(r.received_at) : null,
    deliveryNotes: String(r.delivery_notes ?? ''),
    vendorInvoiceNo: r.vendor_invoice_no ? String(r.vendor_invoice_no) : null,
    vendorInvoiceAmountGhs: r.vendor_invoice_amount_ghs !== null && r.vendor_invoice_amount_ghs !== undefined ? Number(r.vendor_invoice_amount_ghs) : null,
    invoicePaid: Boolean(r.invoice_paid),
    requestedBy: String(r.requested_by),
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    createdAt: String(r.created_at),
  };
}

function mapCommRow(r: Record<string, unknown>): BursaryCommunication {
  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    channelType: String(r.channel_type) as BursaryCommunication['channelType'],
    targetId: r.target_id ? String(r.target_id) : null,
    targetName: String(r.target_name),
    subject: String(r.subject),
    message: String(r.message),
    deliveryChannel: String(r.delivery_channel),
    amountGhs: r.amount_ghs !== null && r.amount_ghs !== undefined ? Number(r.amount_ghs) : null,
    status: String(r.status) as BursaryCommunication['status'],
    senderId: String(r.sender_id),
    senderName: String(r.sender_name),
    senderRole: String(r.sender_role) as UserRole,
    replyNote: String(r.reply_note ?? ''),
    repliedBy: r.replied_by ? String(r.replied_by) : null,
    repliedAt: r.replied_at ? String(r.replied_at) : null,
    createdAt: String(r.created_at),
  };
}

export function registerBursaryRoutes(router: express.Router, db: Database.Database): void {
  // 1. Live 24/7 Bursary Overview Dashboard + Financial Statements + Forecast + Anomalies
  router.get(
    '/bursary/overview',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      res.json(buildBursaryOverview(db, req.auth!.schoolId));
    },
  );

  // 2. Payments & Refunds & Automated Receipts
  router.get(
    '/bursary/payments',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT fp.*, s.first_name || ' ' || s.last_name as student_name,
                  COALESCE(c.name, 'Unassigned') as class_name, i.momo_ref
           FROM fee_payments fp
           JOIN students s ON s.id = fp.student_id AND s.school_id = fp.school_id
           LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = fp.school_id
           LEFT JOIN fee_invoices i ON i.id = fp.invoice_id AND i.school_id = fp.school_id
           WHERE fp.school_id = ?
           ORDER BY fp.paid_at DESC`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapPaymentRow));
    },
  );

  router.post(
    '/bursary/payments',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        invoiceId: z.string().min(1),
        channel: z.enum(PAYMENT_CHANNELS),
        amountGhs: z.number().positive().max(200000),
        referenceCode: z.string().min(2).max(80),
        payerName: z.string().max(120).optional().default(''),
        payerPhone: z.string().max(40).optional().default(''),
        reason: z.string().max(240).optional().default('Term tuition & fees payment'),
        idempotencyKey: z.string().max(80).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid payment payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const cached = getIdempotentResponse(db, schoolId, d.idempotencyKey, 'POST:/bursary/payments');
      if (cached) {
        res.status(cached.status).json(cached.body);
        return;
      }

      const inv = db
        .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
        .get(d.invoiceId, schoolId) as Record<string, unknown> | undefined;
      if (!inv) {
        res.status(404).json({error: 'Invoice not found for this school'});
        return;
      }

      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const receiptNumber = generateReceiptNumber(db, schoolId, school.code);
      const id = `fpay_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      const newPaid = Number((Number(inv.amount_paid_ghs) + d.amountGhs).toFixed(2));
      const newBalance = Number((Number(inv.amount_due_ghs) - newPaid).toFixed(2));
      const newStatus = newBalance <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

      const tx = db.transaction(() => {
        db.prepare(
          `INSERT INTO fee_payments (
             id, school_id, invoice_id, student_id, channel, reference_code, receipt_number,
             amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'payment', ?, ?, ?, ?, ?, ?)`,
        ).run(
          id,
          schoolId,
          d.invoiceId,
          String(inv.student_id),
          d.channel,
          d.referenceCode.trim(),
          receiptNumber,
          Number(d.amountGhs.toFixed(2)),
          d.reason.trim(),
          d.payerName.trim(),
          d.payerPhone.trim(),
          d.channel === 'Cash' || d.channel === 'Card / POS' ? 1 : 0,
          req.auth!.fullName,
          now,
        );

        db.prepare(
          `UPDATE fee_invoices SET amount_paid_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
        ).run(newPaid, newBalance, newStatus, now, d.invoiceId, schoolId);

        // Auto-apply to active installment plan if present
        const plan = db
          .prepare(`SELECT * FROM fee_payment_plans WHERE school_id = ? AND invoice_id = ? AND status = 'active' LIMIT 1`)
          .get(schoolId, d.invoiceId) as Record<string, unknown> | undefined;
        if (plan) {
          const items = JSON.parse(String(plan.installments_json)) as FeeInstallmentItem[];
          let remainingCredit = d.amountGhs;
          const updatedItems = items.map((it) => {
            if (it.status !== 'paid' && remainingCredit >= it.amountGhs * 0.9) {
              remainingCredit -= it.amountGhs;
              return {...it, status: 'paid' as const, paidAt: now};
            }
            return it;
          });
          const allPaid = updatedItems.every((i) => i.status === 'paid');
          db.prepare(
            `UPDATE fee_payment_plans SET installments_json = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
          ).run(JSON.stringify(updatedItems), allPaid ? 'completed' : 'active', now, String(plan.id), schoolId);
        }

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'bursary.payment_recorded',
          entityType: 'fee_payment',
          entityId: id,
          details: {receiptNumber, channel: d.channel, amountGhs: d.amountGhs, invoiceId: d.invoiceId},
        });
      });
      tx();

      const createdRow = db
        .prepare(
          `SELECT fp.*, s.first_name || ' ' || s.last_name as student_name,
                  COALESCE(c.name, 'Unassigned') as class_name, i.momo_ref
           FROM fee_payments fp
           JOIN students s ON s.id = fp.student_id AND s.school_id = fp.school_id
           LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = fp.school_id
           LEFT JOIN fee_invoices i ON i.id = fp.invoice_id AND i.school_id = fp.school_id
           WHERE fp.id = ?`,
        )
        .get(id) as Record<string, unknown>;
      const mapped = mapPaymentRow(createdRow);
      saveIdempotentResponse(db, schoolId, d.idempotencyKey, 'POST:/bursary/payments', 201, mapped);
      res.status(201).json(mapped);
    },
  );

  router.post(
    '/bursary/refunds',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        invoiceId: z.string().min(1),
        channel: z.enum(PAYMENT_CHANNELS),
        amountGhs: z.number().positive().max(200000),
        reason: z.string().min(4).max(240),
        referenceCode: z.string().max(80).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid refund payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const inv = db
        .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
        .get(d.invoiceId, schoolId) as Record<string, unknown> | undefined;
      if (!inv) {
        res.status(404).json({error: 'Invoice not found'});
        return;
      }
      if (d.amountGhs > Number(inv.amount_paid_ghs)) {
        res.status(400).json({error: `Refund cannot exceed amount paid (GHS ${Number(inv.amount_paid_ghs).toFixed(2)})`});
        return;
      }

      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const receiptNumber = `RFD-${school.code}-${Date.now().toString().slice(-4)}`;
      const id = `frfd_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const newPaid = Number((Number(inv.amount_paid_ghs) - d.amountGhs).toFixed(2));
      const newBalance = Number((Number(inv.amount_due_ghs) - newPaid).toFixed(2));
      const newStatus = newBalance <= 0 ? 'paid' : newPaid > 0 ? 'partial' : 'unpaid';

      db.transaction(() => {
        db.prepare(
          `INSERT INTO fee_payments (
             id, school_id, invoice_id, student_id, channel, reference_code, receipt_number,
             amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'refund', ?, '', '', 1, ?, ?)`,
        ).run(
          id,
          schoolId,
          d.invoiceId,
          String(inv.student_id),
          d.channel,
          d.referenceCode.trim() || receiptNumber,
          receiptNumber,
          Number(d.amountGhs.toFixed(2)),
          d.reason.trim(),
          req.auth!.fullName,
          now,
        );

        db.prepare(
          `UPDATE fee_invoices SET amount_paid_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
        ).run(newPaid, newBalance, newStatus, now, d.invoiceId, schoolId);

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'bursary.refund_processed',
          entityType: 'fee_payment',
          entityId: id,
          details: {receiptNumber, amountGhs: d.amountGhs, reason: d.reason.trim(), invoiceId: d.invoiceId},
        });
      })();

      const row = db
        .prepare(
          `SELECT fp.*, s.first_name || ' ' || s.last_name as student_name,
                  COALESCE(c.name, 'Unassigned') as class_name, i.momo_ref
           FROM fee_payments fp
           JOIN students s ON s.id = fp.student_id AND s.school_id = fp.school_id
           LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = fp.school_id
           LEFT JOIN fee_invoices i ON i.id = fp.invoice_id AND i.school_id = fp.school_id
           WHERE fp.id = ?`,
        )
        .get(id) as Record<string, unknown>;
      res.status(201).json(mapPaymentRow(row));
    },
  );

  // 3. Payment Plans / Installments
  router.get(
    '/bursary/payment-plans',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT p.*, s.first_name || ' ' || s.last_name as student_name, COALESCE(c.name, 'Unassigned') as class_name
           FROM fee_payment_plans p
           JOIN students s ON s.id = p.student_id AND s.school_id = p.school_id
           LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = p.school_id
           WHERE p.school_id = ?
           ORDER BY p.updated_at DESC`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

      const result: FeePaymentPlan[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        invoiceId: String(r.invoice_id),
        studentId: String(r.student_id),
        studentName: String(r.student_name),
        className: String(r.class_name),
        planName: String(r.plan_name),
        totalAmountGhs: Number(r.total_amount_ghs),
        installmentCount: Number(r.installment_count),
        installments: JSON.parse(String(r.installments_json)) as FeeInstallmentItem[],
        status: String(r.status) as FeePaymentPlan['status'],
        createdBy: String(r.created_by),
        createdAt: String(r.created_at),
        updatedAt: String(r.updated_at),
      }));
      res.json(result);
    },
  );

  router.post(
    '/bursary/payment-plans',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        invoiceId: z.string().min(1),
        planName: z.string().min(3).max(120),
        installmentCount: z.number().int().min(2).max(6),
        firstDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        intervalDays: z.number().int().min(7).max(60).default(30),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid payment plan', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const inv = db
        .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
        .get(d.invoiceId, schoolId) as Record<string, unknown> | undefined;
      if (!inv) {
        res.status(404).json({error: 'Invoice not found'});
        return;
      }
      const balance = Math.max(0, Number(inv.balance_ghs));
      if (balance <= 0) {
        res.status(400).json({error: 'Invoice already has zero balance'});
        return;
      }

      const perPart = Number((balance / d.installmentCount).toFixed(2));
      const installments: FeeInstallmentItem[] = [];
      let allocated = 0;
      for (let i = 0; i < d.installmentCount; i++) {
        const dt = new Date(`${d.firstDueDate}T00:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + i * d.intervalDays);
        const amt = i === d.installmentCount - 1 ? Number((balance - allocated).toFixed(2)) : perPart;
        allocated += amt;
        installments.push({
          installmentNo: i + 1,
          dueDate: dt.toISOString().slice(0, 10),
          amountGhs: amt,
          status: 'pending',
          paidAt: null,
        });
      }

      const id = `fplan_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO fee_payment_plans (id, school_id, invoice_id, student_id, plan_name, total_amount_ghs, installment_count, installments_json, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      ).run(id, schoolId, d.invoiceId, String(inv.student_id), d.planName.trim(), balance, d.installmentCount, JSON.stringify(installments), req.auth!.fullName, now, now);

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'bursary.payment_plan_created',
        entityType: 'fee_payment_plan',
        entityId: id,
        details: {invoiceId: d.invoiceId, balance, installmentCount: d.installmentCount},
      });

      res.status(201).json({
        id,
        schoolId,
        invoiceId: d.invoiceId,
        studentId: String(inv.student_id),
        planName: d.planName.trim(),
        totalAmountGhs: balance,
        installmentCount: d.installmentCount,
        installments,
        status: 'active',
        createdBy: req.auth!.fullName,
        createdAt: now,
        updatedAt: now,
      });
    },
  );

  router.patch(
    '/bursary/payment-plans/:planId/pay-installment',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        installmentNo: z.number().int().min(1),
        channel: z.enum(PAYMENT_CHANNELS).default('MTN MoMo'),
        referenceCode: z.string().min(2).max(80),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid installment payment request'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const plan = db
        .prepare('SELECT * FROM fee_payment_plans WHERE id = ? AND school_id = ?')
        .get(req.params.planId, schoolId) as Record<string, unknown> | undefined;
      if (!plan) {
        res.status(404).json({error: 'Payment plan not found'});
        return;
      }

      const items = JSON.parse(String(plan.installments_json)) as FeeInstallmentItem[];
      const target = items.find((i) => i.installmentNo === parsed.data.installmentNo);
      if (!target) {
        res.status(404).json({error: 'Installment number not found'});
        return;
      }
      if (target.status === 'paid') {
        res.status(400).json({error: 'Installment already marked paid'});
        return;
      }

      const now = new Date().toISOString();
      const updatedItems = items.map((i) =>
        i.installmentNo === parsed.data.installmentNo ? {...i, status: 'paid' as const, paidAt: now} : i,
      );
      const allPaid = updatedItems.every((i) => i.status === 'paid');

      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const receiptNumber = generateReceiptNumber(db, schoolId, school.code);
      const payId = `fpay_${crypto.randomUUID().slice(0, 8)}`;

      db.transaction(() => {
        db.prepare(
          `UPDATE fee_payment_plans SET installments_json = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
        ).run(JSON.stringify(updatedItems), allPaid ? 'completed' : 'active', now, String(plan.id), schoolId);

        const inv = db
          .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
          .get(String(plan.invoice_id), schoolId) as Record<string, unknown> | undefined;
        if (inv) {
          const newPaid = Number((Number(inv.amount_paid_ghs) + target.amountGhs).toFixed(2));
          const newBalance = Number((Number(inv.amount_due_ghs) - newPaid).toFixed(2));
          const newStatus = newBalance <= 0 ? 'paid' : 'partial';
          db.prepare(
            `UPDATE fee_invoices SET amount_paid_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
          ).run(newPaid, newBalance, newStatus, now, String(inv.id), schoolId);

          db.prepare(
            `INSERT INTO fee_payments (
               id, school_id, invoice_id, student_id, channel, reference_code, receipt_number,
               amount_ghs, entry_type, reason, payer_name, payer_phone, bank_reconciled, recorded_by, paid_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'payment', ?, '', '', 1, ?, ?)`,
          ).run(
            payId,
            schoolId,
            String(inv.id),
            String(inv.student_id),
            parsed.data.channel,
            parsed.data.referenceCode.trim(),
            receiptNumber,
            target.amountGhs,
            `Installment #${target.installmentNo} (${plan.plan_name})`,
            req.auth!.fullName,
            now,
          );
        }
      })();

      res.json({ok: true, receiptNumber, status: allPaid ? 'completed' : 'active', installments: updatedItems});
    },
  );

  // 4. Scholarships / Bursaries / Fee Waivers
  router.get(
    '/bursary/waivers',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT w.*, s.first_name || ' ' || s.last_name as student_name, COALESCE(c.name, 'Unassigned') as class_name
           FROM fee_waivers w
           JOIN students s ON s.id = w.student_id AND s.school_id = w.school_id
           LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = w.school_id
           WHERE w.school_id = ?
           ORDER BY w.created_at DESC`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

      const mapped: FeeWaiverRecord[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        invoiceId: String(r.invoice_id),
        studentId: String(r.student_id),
        studentName: String(r.student_name),
        className: String(r.class_name),
        waiverType: String(r.waiver_type) as FeeWaiverRecord['waiverType'],
        amountGhs: Number(r.amount_ghs),
        percentageOff: Number(r.percentage_off),
        reason: String(r.reason),
        approvedBy: String(r.approved_by),
        status: String(r.status) as FeeWaiverRecord['status'],
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/waivers',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        invoiceId: z.string().min(1),
        waiverType: z.enum(['Scholarship', 'Staff Child Bursary', 'Sibling Discount', 'Hardship Waiver', 'Merit Award']),
        amountGhs: z.number().positive().max(100000),
        reason: z.string().min(4).max(240),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid waiver payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const inv = db
        .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
        .get(d.invoiceId, schoolId) as Record<string, unknown> | undefined;
      if (!inv) {
        res.status(404).json({error: 'Invoice not found'});
        return;
      }
      const due = Number(inv.amount_due_ghs);
      const waiverAmt = Number(Math.min(due, d.amountGhs).toFixed(2));
      const newDue = Number(Math.max(0, due - waiverAmt).toFixed(2));
      const paid = Number(inv.amount_paid_ghs);
      const newBalance = Number((newDue - paid).toFixed(2));
      const newStatus = newBalance <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
      const pct = due > 0 ? Number(((waiverAmt / due) * 100).toFixed(1)) : 0;
      const id = `fwaiv_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      db.transaction(() => {
        db.prepare(
          `INSERT INTO fee_waivers (id, school_id, invoice_id, student_id, waiver_type, amount_ghs, percentage_off, reason, approved_by, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`,
        ).run(id, schoolId, d.invoiceId, String(inv.student_id), d.waiverType, waiverAmt, pct, d.reason.trim(), req.auth!.fullName, now);

        db.prepare(
          `UPDATE fee_invoices SET amount_due_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
        ).run(newDue, newBalance, newStatus, now, d.invoiceId, schoolId);

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'bursary.waiver_applied',
          entityType: 'fee_waiver',
          entityId: id,
          details: {waiverType: d.waiverType, amountGhs: waiverAmt, invoiceId: d.invoiceId},
        });
      })();

      res.status(201).json({
        id,
        schoolId,
        invoiceId: d.invoiceId,
        studentId: String(inv.student_id),
        waiverType: d.waiverType,
        amountGhs: waiverAmt,
        percentageOff: pct,
        reason: d.reason.trim(),
        approvedBy: req.auth!.fullName,
        status: 'active',
        createdAt: now,
      });
    },
  );

  router.patch(
    '/bursary/waivers/:waiverId/revoke',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const waiver = db
        .prepare(`SELECT * FROM fee_waivers WHERE id = ? AND school_id = ? AND status = 'active'`)
        .get(req.params.waiverId, schoolId) as Record<string, unknown> | undefined;
      if (!waiver) {
        res.status(404).json({error: 'Active waiver not found'});
        return;
      }

      const now = new Date().toISOString();
      const amt = Number(waiver.amount_ghs);
      db.transaction(() => {
        db.prepare(`UPDATE fee_waivers SET status = 'revoked' WHERE id = ? AND school_id = ?`).run(String(waiver.id), schoolId);
        const inv = db
          .prepare('SELECT * FROM fee_invoices WHERE id = ? AND school_id = ?')
          .get(String(waiver.invoice_id), schoolId) as Record<string, unknown> | undefined;
        if (inv) {
          const newDue = Number((Number(inv.amount_due_ghs) + amt).toFixed(2));
          const paid = Number(inv.amount_paid_ghs);
          const newBal = Number((newDue - paid).toFixed(2));
          const newStatus = newBal <= 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
          db.prepare(
            `UPDATE fee_invoices SET amount_due_ghs = ?, balance_ghs = ?, status = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
          ).run(newDue, newBal, newStatus, now, String(inv.id), schoolId);
        }
      })();
      res.json({ok: true, id: req.params.waiverId, status: 'revoked'});
    },
  );

  // 5. Bank & Mobile Money Reconciliation
  router.get(
    '/bursary/bank-reconciliation',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const lines = db
        .prepare('SELECT * FROM bank_statement_lines WHERE school_id = ? ORDER BY statement_date DESC, created_at DESC')
        .all(schoolId) as Array<Record<string, unknown>>;
      const mapped: BankStatementLine[] = lines.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        statementDate: String(r.statement_date),
        channel: String(r.channel) as BankStatementLine['channel'],
        externalRef: String(r.external_ref),
        description: String(r.description),
        creditGhs: Number(r.credit_ghs),
        debitGhs: Number(r.debit_ghs),
        matchStatus: String(r.match_status) as BankStatementLine['matchStatus'],
        matchedPaymentId: r.matched_payment_id ? String(r.matched_payment_id) : null,
        matchedExpenseId: r.matched_expense_id ? String(r.matched_expense_id) : null,
        importedBy: String(r.imported_by),
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/bank-reconciliation/import',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        statementDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        channel: z.enum([
          'GCB Bank',
          'Ecobank Ghana',
          'Stanbic Bank Ghana',
          'Fidelity Bank Ghana',
          'Consolidated Bank Ghana',
          'School Bank Account',
          'MTN MoMo',
          'Telecel Cash',
          'AT Money',
        ]),
        externalRef: z.string().min(2).max(80),
        description: z.string().min(3).max(240),
        creditGhs: z.number().min(0).max(500000).default(0),
        debitGhs: z.number().min(0).max(500000).default(0),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid bank statement line', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const id = `bsl_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      let matchedPaymentId: string | null = null;
      let matchStatus: BankStatementLine['matchStatus'] = 'unmatched';
      if (d.creditGhs > 0) {
        const payMatch = db
          .prepare('SELECT id FROM fee_payments WHERE school_id = ? AND reference_code = ? AND ABS(amount_ghs - ?) < 0.05 LIMIT 1')
          .get(schoolId, d.externalRef.trim(), d.creditGhs) as {id: string} | undefined;
        if (payMatch) {
          matchedPaymentId = payMatch.id;
          matchStatus = 'matched';
          db.prepare('UPDATE fee_payments SET bank_reconciled = 1 WHERE id = ? AND school_id = ?').run(payMatch.id, schoolId);
        }
      }

      db.prepare(
        `INSERT INTO bank_statement_lines (
           id, school_id, statement_date, channel, external_ref, description,
           credit_ghs, debit_ghs, match_status, matched_payment_id, matched_expense_id, imported_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.statementDate,
        d.channel,
        d.externalRef.trim(),
        d.description.trim(),
        Number(d.creditGhs.toFixed(2)),
        Number(d.debitGhs.toFixed(2)),
        matchStatus,
        matchedPaymentId,
        req.auth!.fullName,
        now,
      );

      res.status(201).json({
        id,
        schoolId,
        statementDate: d.statementDate,
        channel: d.channel,
        externalRef: d.externalRef.trim(),
        description: d.description.trim(),
        creditGhs: Number(d.creditGhs.toFixed(2)),
        debitGhs: Number(d.debitGhs.toFixed(2)),
        matchStatus,
        matchedPaymentId,
        matchedExpenseId: null,
        importedBy: req.auth!.fullName,
        createdAt: now,
      });
    },
  );

  router.post(
    '/bursary/bank-reconciliation/:lineId/match',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        paymentId: z.string().min(1).optional(),
        expenseId: z.string().min(1).optional(),
        flagSuspicious: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid match request'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const line = db
        .prepare('SELECT * FROM bank_statement_lines WHERE id = ? AND school_id = ?')
        .get(req.params.lineId, schoolId) as Record<string, unknown> | undefined;
      if (!line) {
        res.status(404).json({error: 'Statement line not found'});
        return;
      }

      if (parsed.data.flagSuspicious) {
        db.prepare(`UPDATE bank_statement_lines SET match_status = 'flagged' WHERE id = ? AND school_id = ?`).run(
          req.params.lineId,
          schoolId,
        );
        res.json({ok: true, matchStatus: 'flagged'});
        return;
      }

      if (parsed.data.paymentId) {
        const pay = db
          .prepare('SELECT id FROM fee_payments WHERE id = ? AND school_id = ?')
          .get(parsed.data.paymentId, schoolId) as {id: string} | undefined;
        if (!pay) {
          res.status(404).json({error: 'Fee payment record not found'});
          return;
        }
        db.transaction(() => {
          db.prepare(
            `UPDATE bank_statement_lines SET match_status = 'matched', matched_payment_id = ? WHERE id = ? AND school_id = ?`,
          ).run(pay.id, req.params.lineId, schoolId);
          db.prepare('UPDATE fee_payments SET bank_reconciled = 1 WHERE id = ? AND school_id = ?').run(pay.id, schoolId);
          appendAuditLog(db, {
            schoolId,
            actorId: req.auth!.id,
            actorName: req.auth!.fullName,
            actorRole: req.auth!.role,
            action: 'bursary.bank_line_matched',
            entityType: 'bank_statement_line',
            entityId: req.params.lineId,
            details: {paymentId: pay.id},
          });
        })();
        res.json({ok: true, matchStatus: 'matched', matchedPaymentId: pay.id});
        return;
      }

      if (parsed.data.expenseId) {
        db.prepare(
          `UPDATE bank_statement_lines SET match_status = 'matched', matched_expense_id = ? WHERE id = ? AND school_id = ?`,
        ).run(parsed.data.expenseId, req.params.lineId, schoolId);
        res.json({ok: true, matchStatus: 'matched', matchedExpenseId: parsed.data.expenseId});
        return;
      }

      res.status(400).json({error: 'Provide paymentId, expenseId, or flagSuspicious'});
    },
  );

  // 6. Recurring Expenses
  router.get(
    '/bursary/recurring-expenses',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM recurring_expenses WHERE school_id = ? ORDER BY next_due_date ASC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      const mapped: RecurringExpenseItem[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        title: String(r.title),
        category: String(r.category) as ExpenseCategory,
        vendor: String(r.vendor),
        amountGhs: Number(r.amount_ghs),
        frequency: String(r.frequency) as RecurringExpenseItem['frequency'],
        paymentMethod: String(r.payment_method) as SchoolExpense['paymentMethod'],
        nextDueDate: String(r.next_due_date),
        lastPostedDate: r.last_posted_date ? String(r.last_posted_date) : null,
        isActive: Boolean(r.is_active),
        createdBy: String(r.created_by),
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/recurring-expenses',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        title: z.string().min(3).max(120),
        category: z.enum(EXPENSE_CAT_TUPLE),
        vendor: z.string().min(2).max(120),
        amountGhs: z.number().positive().max(250000),
        frequency: z.enum(['Monthly', 'Termly', 'Quarterly', 'Annual']),
        paymentMethod: z.enum(PAYMENT_METHODS),
        nextDueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid recurring schedule', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `recexp_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO recurring_expenses (
           id, school_id, title, category, vendor, amount_ghs, frequency, payment_method, next_due_date, last_posted_date, is_active, created_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 1, ?, ?)`,
      ).run(id, schoolId, d.title.trim(), d.category, d.vendor.trim(), Number(d.amountGhs.toFixed(2)), d.frequency, d.paymentMethod, d.nextDueDate, req.auth!.fullName, now);

      res.status(201).json({
        id,
        schoolId,
        title: d.title.trim(),
        category: d.category,
        vendor: d.vendor.trim(),
        amountGhs: Number(d.amountGhs.toFixed(2)),
        frequency: d.frequency,
        paymentMethod: d.paymentMethod,
        nextDueDate: d.nextDueDate,
        lastPostedDate: null,
        isActive: true,
        createdBy: req.auth!.fullName,
        createdAt: now,
      });
    },
  );

  router.patch(
    '/bursary/recurring-expenses/:id/toggle',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const row = db
        .prepare('SELECT is_active FROM recurring_expenses WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as {is_active: number} | undefined;
      if (!row) {
        res.status(404).json({error: 'Recurring expense schedule not found'});
        return;
      }
      const next = row.is_active ? 0 : 1;
      db.prepare('UPDATE recurring_expenses SET is_active = ? WHERE id = ? AND school_id = ?').run(next, req.params.id, schoolId);
      res.json({ok: true, isActive: Boolean(next)});
    },
  );

  router.post(
    '/bursary/recurring-expenses/:id/post',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const row = db
        .prepare('SELECT * FROM recurring_expenses WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!row) {
        res.status(404).json({error: 'Recurring schedule not found'});
        return;
      }

      const today = new Date().toISOString().slice(0, 10);
      const now = new Date().toISOString();
      const expId = `exp_${crypto.randomUUID().slice(0, 8)}`;
      const nextDue = addFrequencyDays(String(row.next_due_date), String(row.frequency) as RecurringExpenseItem['frequency']);

      db.transaction(() => {
        db.prepare(
          `INSERT INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?)`,
        ).run(
          expId,
          schoolId,
          today,
          String(row.category),
          String(row.vendor),
          `Recurring (${row.frequency}): ${row.title}`,
          Number(row.amount_ghs),
          String(row.payment_method),
          `REC-${Date.now().toString().slice(-5)}`,
          req.auth!.fullName,
          now,
        );
        db.prepare(`UPDATE recurring_expenses SET last_posted_date = ?, next_due_date = ? WHERE id = ? AND school_id = ?`).run(
          today,
          nextDue,
          req.params.id,
          schoolId,
        );
        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'bursary.recurring_expense_posted',
          entityType: 'school_expense',
          entityId: expId,
          details: {scheduleId: req.params.id, amountGhs: Number(row.amount_ghs)},
        });
      })();

      res.status(201).json({ok: true, expenseId: expId, nextDueDate: nextDue});
    },
  );

  // 7. Petty Cash Management
  router.get(
    '/bursary/petty-cash',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM petty_cash_entries WHERE school_id = ? ORDER BY created_at DESC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      const mapped: PettyCashEntry[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        entryDate: String(r.entry_date),
        entryType: r.entry_type === 'top_up' ? 'top_up' : 'disbursement',
        voucherNo: String(r.voucher_no),
        custodian: String(r.custodian),
        payee: String(r.payee),
        category: String(r.category),
        description: String(r.description),
        amountGhs: Number(r.amount_ghs),
        balanceAfterGhs: Number(r.balance_after_ghs),
        receiptRef: String(r.receipt_ref ?? ''),
        recordedBy: String(r.recorded_by),
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/petty-cash',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        entryType: z.enum(['top_up', 'disbursement']),
        payee: z.string().min(2).max(120),
        category: z.string().min(2).max(80),
        description: z.string().min(3).max(240),
        amountGhs: z.number().positive().max(20000),
        receiptRef: z.string().max(60).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid petty cash voucher', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const last = db
        .prepare('SELECT balance_after_ghs FROM petty_cash_entries WHERE school_id = ? ORDER BY created_at DESC LIMIT 1')
        .get(schoolId) as {balance_after_ghs: number} | undefined;
      const prevBal = last ? Number(last.balance_after_ghs) : 0;
      const nextBal =
        d.entryType === 'top_up'
          ? Number((prevBal + d.amountGhs).toFixed(2))
          : Number((prevBal - d.amountGhs).toFixed(2));

      if (nextBal < 0) {
        res.status(400).json({error: `Insufficient petty cash float (available GHS ${prevBal.toFixed(2)}). Top up imprest first.`});
        return;
      }

      const countRow = db
        .prepare('SELECT COUNT(*) as c FROM petty_cash_entries WHERE school_id = ?')
        .get(schoolId) as {c: number};
      const voucherNo = `PCV-${String(countRow.c + 1).padStart(3, '0')}`;
      const id = `pce_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO petty_cash_entries (
           id, school_id, entry_date, entry_type, voucher_no, custodian, payee, category,
           description, amount_ghs, balance_after_ghs, receipt_ref, recorded_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.entryDate,
        d.entryType,
        voucherNo,
        req.auth!.fullName,
        d.payee.trim(),
        d.category.trim(),
        d.description.trim(),
        Number(d.amountGhs.toFixed(2)),
        nextBal,
        d.receiptRef.trim(),
        req.auth!.fullName,
        now,
      );

      res.status(201).json({
        id,
        schoolId,
        entryDate: d.entryDate,
        entryType: d.entryType,
        voucherNo,
        custodian: req.auth!.fullName,
        payee: d.payee.trim(),
        category: d.category.trim(),
        description: d.description.trim(),
        amountGhs: Number(d.amountGhs.toFixed(2)),
        balanceAfterGhs: nextBal,
        receiptRef: d.receiptRef.trim(),
        recordedBy: req.auth!.fullName,
        createdAt: now,
      });
    },
  );

  // 8. Requisition -> Approval (Bursar -> Proprietor >= GHS 2,500) -> Disbursement
  router.get(
    '/bursary/requisitions',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES, 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const rows = db
        .prepare('SELECT * FROM expense_requisitions WHERE school_id = ? ORDER BY created_at DESC')
        .all(schoolId) as Array<Record<string, unknown>>;
      const mapped = rows.map(mapRequisitionRow);
      if (req.auth!.role === 'teacher') {
        res.json(mapped.filter((r) => r.requesterId === req.auth!.id));
        return;
      }
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/requisitions',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner', 'school_admin', 'head_principal', 'teacher'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        department: z.string().min(2).max(100),
        category: z.enum(EXPENSE_CAT_TUPLE),
        vendor: z.string().min(2).max(120),
        description: z.string().min(4).max(300),
        amountGhs: z.number().positive().max(500000),
        urgency: z.enum(['normal', 'urgent']).default('normal'),
        disbursementMethod: z.enum(PAYMENT_METHODS).default('Bank Transfer'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid requisition payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const requiresProprietor = d.amountGhs >= 2500 ? 1 : 0;
      const id = `exreq_${crypto.randomUUID().slice(0, 8)}`;
      const voucherRef = `REQ-${Date.now().toString().slice(-6)}`;
      const now = new Date().toISOString();

      db.prepare(
        `INSERT INTO expense_requisitions (
           id, school_id, requester_id, requester_name, department, category, vendor, description, amount_ghs, urgency,
           status, requires_proprietor, disbursement_method, voucher_ref, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_bursar', ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        req.auth!.id,
        req.auth!.fullName,
        d.department.trim(),
        d.category,
        d.vendor.trim(),
        d.description.trim(),
        Number(d.amountGhs.toFixed(2)),
        d.urgency,
        requiresProprietor,
        d.disbursementMethod,
        voucherRef,
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'bursary.requisition_created',
        entityType: 'expense_requisition',
        entityId: id,
        details: {amountGhs: d.amountGhs, requiresProprietor: Boolean(requiresProprietor), vendor: d.vendor.trim()},
      });

      const created = db.prepare('SELECT * FROM expense_requisitions WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapRequisitionRow(created));
    },
  );

  router.patch(
    '/bursary/requisitions/:id/action',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        action: z.enum(['bursar_approve', 'proprietor_approve', 'disburse', 'reject']),
        reason: z.string().max(240).optional().default(''),
        disbursementMethod: z.enum(PAYMENT_METHODS).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid requisition action'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const reqRow = db
        .prepare('SELECT * FROM expense_requisitions WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!reqRow) {
        res.status(404).json({error: 'Expense requisition not found'});
        return;
      }

      const now = new Date().toISOString();
      const today = now.slice(0, 10);
      const action = parsed.data.action;

      if (action === 'reject') {
        db.prepare(`UPDATE expense_requisitions SET status = 'rejected', rejection_reason = ? WHERE id = ? AND school_id = ?`).run(
          parsed.data.reason.trim() || 'Declined during financial review',
          req.params.id,
          schoolId,
        );
      } else if (action === 'bursar_approve') {
        if (reqRow.status !== 'pending_bursar') {
          res.status(400).json({error: `Cannot Bursar-review requisition in status ${reqRow.status}`});
          return;
        }
        const nextStatus = Boolean(reqRow.requires_proprietor) ? 'pending_proprietor' : 'approved';
        db.prepare(
          `UPDATE expense_requisitions SET status = ?, bursar_reviewed_by = ?, bursar_reviewed_at = ? WHERE id = ? AND school_id = ?`,
        ).run(nextStatus, req.auth!.fullName, now, req.params.id, schoolId);
      } else if (action === 'proprietor_approve') {
        if (req.auth!.role !== 'proprietor' && req.auth!.role !== 'school_owner') {
          res.status(403).json({error: 'Large expenses (>= GHS 2,500) require Proprietor sign-off'});
          return;
        }
        if (reqRow.status !== 'pending_proprietor' && reqRow.status !== 'pending_bursar') {
          res.status(400).json({error: `Requisition is already in status ${reqRow.status}`});
          return;
        }
        db.prepare(
          `UPDATE expense_requisitions
           SET status = 'approved',
               bursar_reviewed_by = COALESCE(bursar_reviewed_by, ?),
               bursar_reviewed_at = COALESCE(bursar_reviewed_at, ?),
               proprietor_approved_by = ?,
               proprietor_approved_at = ?
           WHERE id = ? AND school_id = ?`,
        ).run(req.auth!.fullName, now, req.auth!.fullName, now, req.params.id, schoolId);
      } else if (action === 'disburse') {
        if (reqRow.status !== 'approved') {
          res.status(400).json({error: 'Requisition must be fully approved before disbursement'});
          return;
        }
        const method = parsed.data.disbursementMethod ?? String(reqRow.disbursement_method || 'Bank Transfer');
        const expId = `exp_${crypto.randomUUID().slice(0, 8)}`;
        db.transaction(() => {
          db.prepare(
            `UPDATE expense_requisitions
             SET status = 'disbursed', disbursed_by = ?, disbursed_at = ?, disbursement_method = ?
             WHERE id = ? AND school_id = ?`,
          ).run(req.auth!.fullName, now, method, req.params.id, schoolId);

          db.prepare(
            `INSERT INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?)`,
          ).run(
            expId,
            schoolId,
            today,
            String(reqRow.category),
            String(reqRow.vendor),
            `${reqRow.department}: ${reqRow.description}`,
            Number(reqRow.amount_ghs),
            method,
            String(reqRow.voucher_ref),
            req.auth!.fullName,
            now,
          );
        })();
      }

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: `bursary.requisition_${action}`,
        entityType: 'expense_requisition',
        entityId: req.params.id,
        details: {amountGhs: Number(reqRow.amount_ghs)},
      });

      const updated = db.prepare('SELECT * FROM expense_requisitions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapRequisitionRow(updated));
    },
  );

  // 9. Budgeting (Create / Allocate / Dept Requests / Variance)
  router.get(
    '/bursary/budgets',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      res.json(buildBursaryOverview(db, req.auth!.schoolId).budgets);
    },
  );

  router.put(
    '/bursary/budgets',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES, 'head_principal'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        fiscalYear: z.string().min(4).max(20),
        term: z.string().min(3).max(40),
        department: z.string().min(2).max(100),
        category: z.enum(EXPENSE_CAT_TUPLE),
        allocatedGhs: z.number().min(0).max(5000000),
        requestedGhs: z.number().min(0).max(5000000).optional(),
        requestStatus: z.enum(['allocated', 'requested', 'revision_needed']).default('allocated'),
        notes: z.string().max(240).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid budget allocation', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const now = new Date().toISOString();
      const id = `bdg_${crypto.randomUUID().slice(0, 8)}`;

      db.prepare(
        `INSERT INTO bursary_budgets (id, school_id, fiscal_year, term, department, category, allocated_ghs, requested_ghs, request_status, notes, updated_by, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(school_id, fiscal_year, term, department, category)
         DO UPDATE SET
           allocated_ghs = excluded.allocated_ghs,
           requested_ghs = excluded.requested_ghs,
           request_status = excluded.request_status,
           notes = excluded.notes,
           updated_by = excluded.updated_by,
           updated_at = excluded.updated_at`,
      ).run(
        id,
        schoolId,
        d.fiscalYear.trim(),
        d.term.trim(),
        d.department.trim(),
        d.category,
        Number(d.allocatedGhs.toFixed(2)),
        Number((d.requestedGhs ?? d.allocatedGhs).toFixed(2)),
        d.requestStatus,
        d.notes.trim(),
        req.auth!.fullName,
        now,
      );

      res.json(buildBursaryOverview(db, schoolId).budgets);
    },
  );

  // 10. Procurement: Vendors, Inventory, PR -> Quote Compare -> PO -> GRN -> Vendor Invoice Pay
  router.get(
    '/bursary/vendors',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schoolId = req.auth!.schoolId;
      const rows = db
        .prepare('SELECT * FROM procurement_vendors WHERE school_id = ? ORDER BY vendor_name ASC')
        .all(schoolId) as Array<Record<string, unknown>>;
      const expRows = db
        .prepare('SELECT vendor, COALESCE(SUM(amount_ghs), 0) as total FROM school_expenses WHERE school_id = ? GROUP BY vendor')
        .all(schoolId) as Array<{vendor: string; total: number}>;
      const paidByVendor = new Map(expRows.map((e) => [e.vendor.toLowerCase(), Number(e.total)]));

      const mapped: ProcurementVendor[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        vendorName: String(r.vendor_name),
        category: String(r.category),
        contactPerson: String(r.contact_person),
        phone: String(r.phone),
        email: String(r.email ?? ''),
        tinNumber: String(r.tin_number ?? ''),
        bankAccount: String(r.bank_account ?? ''),
        paymentTerms: String(r.payment_terms ?? 'Net 14 Days'),
        contractRef: String(r.contract_ref ?? ''),
        contractExpiry: String(r.contract_expiry ?? ''),
        rating: Number(r.rating ?? 5),
        isActive: Boolean(r.is_active),
        totalPaidGhs: paidByVendor.get(String(r.vendor_name).toLowerCase()) ?? 0,
        createdAt: String(r.created_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/vendors',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        vendorName: z.string().min(2).max(120),
        category: z.string().min(2).max(80),
        contactPerson: z.string().min(2).max(100),
        phone: z.string().min(6).max(30),
        email: z.string().max(120).optional().default(''),
        tinNumber: z.string().max(60).optional().default(''),
        bankAccount: z.string().max(80).optional().default(''),
        paymentTerms: z.string().max(60).optional().default('Net 14 Days'),
        contractRef: z.string().max(60).optional().default(''),
        contractExpiry: z.string().max(20).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid vendor payload', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `vnd_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO procurement_vendors (
           id, school_id, vendor_name, category, contact_person, phone, email, tin_number, bank_account,
           payment_terms, contract_ref, contract_expiry, rating, is_active, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 5, 1, ?)`,
      ).run(
        id,
        schoolId,
        d.vendorName.trim(),
        d.category.trim(),
        d.contactPerson.trim(),
        d.phone.trim(),
        d.email.trim(),
        d.tinNumber.trim(),
        d.bankAccount.trim(),
        d.paymentTerms.trim(),
        d.contractRef.trim(),
        d.contractExpiry.trim(),
        now,
      );

      res.status(201).json({
        id,
        schoolId,
        vendorName: d.vendorName.trim(),
        category: d.category.trim(),
        contactPerson: d.contactPerson.trim(),
        phone: d.phone.trim(),
        email: d.email.trim(),
        tinNumber: d.tinNumber.trim(),
        bankAccount: d.bankAccount.trim(),
        paymentTerms: d.paymentTerms.trim(),
        contractRef: d.contractRef.trim(),
        contractExpiry: d.contractExpiry.trim(),
        rating: 5,
        isActive: true,
        totalPaidGhs: 0,
        createdAt: now,
      });
    },
  );

  router.get(
    '/bursary/inventory',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare(
          `SELECT i.*, v.vendor_name as preferred_vendor_name
           FROM inventory_items i
           LEFT JOIN procurement_vendors v ON v.id = i.preferred_vendor_id AND v.school_id = i.school_id
           WHERE i.school_id = ?
           ORDER BY i.low_stock_triggered DESC, i.item_name ASC`,
        )
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;

      const mapped: InventoryStockItem[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        sku: String(r.sku),
        itemName: String(r.item_name),
        category: String(r.category),
        quantityOnHand: Number(r.quantity_on_hand),
        reorderLevel: Number(r.reorder_level),
        unit: String(r.unit),
        unitCostGhs: Number(r.unit_cost_ghs),
        preferredVendorId: r.preferred_vendor_id ? String(r.preferred_vendor_id) : null,
        preferredVendorName: r.preferred_vendor_name ? String(r.preferred_vendor_name) : null,
        lowStockTriggered: Number(r.quantity_on_hand) <= Number(r.reorder_level),
        lastRestockedAt: String(r.last_restocked_at),
        updatedAt: String(r.updated_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/inventory',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        sku: z.string().min(2).max(40),
        itemName: z.string().min(2).max(120),
        category: z.string().min(2).max(80),
        quantityOnHand: z.number().int().min(0).max(100000),
        reorderLevel: z.number().int().min(1).max(50000),
        unit: z.string().min(1).max(30),
        unitCostGhs: z.number().min(0).max(100000),
        preferredVendorId: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid inventory item'});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `invt_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const lowFlag = d.quantityOnHand <= d.reorderLevel ? 1 : 0;

      db.prepare(
        `INSERT INTO inventory_items (
           id, school_id, sku, item_name, category, quantity_on_hand, reorder_level, unit,
           unit_cost_ghs, preferred_vendor_id, low_stock_triggered, last_restocked_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.sku.trim().toUpperCase(),
        d.itemName.trim(),
        d.category.trim(),
        d.quantityOnHand,
        d.reorderLevel,
        d.unit.trim(),
        Number(d.unitCostGhs.toFixed(2)),
        d.preferredVendorId ?? null,
        lowFlag,
        now.slice(0, 10),
        now,
      );

      res.status(201).json({
        id,
        schoolId,
        sku: d.sku.trim().toUpperCase(),
        itemName: d.itemName.trim(),
        category: d.category.trim(),
        quantityOnHand: d.quantityOnHand,
        reorderLevel: d.reorderLevel,
        unit: d.unit.trim(),
        unitCostGhs: Number(d.unitCostGhs.toFixed(2)),
        preferredVendorId: d.preferredVendorId ?? null,
        lowStockTriggered: Boolean(lowFlag),
        lastRestockedAt: now.slice(0, 10),
        updatedAt: now,
      });
    },
  );

  router.patch(
    '/bursary/inventory/:id/adjust',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({deltaQty: z.number().int().min(-10000).max(10000)});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid quantity adjustment'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const item = db
        .prepare('SELECT * FROM inventory_items WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!item) {
        res.status(404).json({error: 'Inventory item not found'});
        return;
      }

      const nextQty = Math.max(0, Number(item.quantity_on_hand) + parsed.data.deltaQty);
      const lowFlag = nextQty <= Number(item.reorder_level) ? 1 : 0;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE inventory_items SET quantity_on_hand = ?, low_stock_triggered = ?, updated_at = ? WHERE id = ? AND school_id = ?`,
      ).run(nextQty, lowFlag, now, req.params.id, schoolId);

      res.json({ok: true, quantityOnHand: nextQty, lowStockTriggered: Boolean(lowFlag)});
    },
  );

  router.get(
    '/bursary/procurement',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM procurement_requisitions WHERE school_id = ? ORDER BY created_at DESC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapProcurementRow));
    },
  );

  router.post(
    '/bursary/procurement',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES, 'head_principal'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        department: z.string().min(2).max(100),
        itemName: z.string().min(2).max(140),
        category: z.string().min(2).max(80),
        quantity: z.number().int().positive().max(100000),
        unit: z.string().min(1).max(30),
        estimatedUnitGhs: z.number().positive().max(500000),
        linkedInventoryId: z.string().nullable().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid purchase requisition', issues: parsed.error.issues});
        return;
      }

      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const prNumber = `PR-${school.code}-${Date.now().toString().slice(-5)}`;
      const id = `pr_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      const estTotal = Number((d.quantity * d.estimatedUnitGhs).toFixed(2));

      db.prepare(
        `INSERT INTO procurement_requisitions (
           id, school_id, pr_number, department, item_name, category, quantity, unit,
           estimated_unit_ghs, estimated_total_ghs, linked_inventory_id, status, quotes_json, requested_by, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', '[]', ?, ?)`,
      ).run(
        id,
        schoolId,
        prNumber,
        d.department.trim(),
        d.itemName.trim(),
        d.category.trim(),
        d.quantity,
        d.unit.trim(),
        Number(d.estimatedUnitGhs.toFixed(2)),
        estTotal,
        d.linkedInventoryId ?? null,
        req.auth!.fullName,
        now,
      );

      const created = db.prepare('SELECT * FROM procurement_requisitions WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapProcurementRow(created));
    },
  );

  router.post(
    '/bursary/procurement/:id/quotes',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        vendorId: z.string().min(1),
        unitPriceGhs: z.number().positive().max(500000),
        leadDays: z.number().int().min(0).max(120),
        notes: z.string().max(200).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid vendor quotation'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const pr = db
        .prepare('SELECT * FROM procurement_requisitions WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!pr) {
        res.status(404).json({error: 'Purchase requisition not found'});
        return;
      }
      const vendor = db
        .prepare('SELECT id, vendor_name FROM procurement_vendors WHERE id = ? AND school_id = ?')
        .get(parsed.data.vendorId, schoolId) as {id: string; vendor_name: string} | undefined;
      if (!vendor) {
        res.status(404).json({error: 'Vendor not found'});
        return;
      }

      const quotes = JSON.parse(String(pr.quotes_json ?? '[]')) as ProcurementQuote[];
      const nextQuotes = quotes.filter((q) => q.vendorId !== vendor.id);
      nextQuotes.push({
        vendorId: vendor.id,
        vendorName: vendor.vendor_name,
        unitPriceGhs: Number(parsed.data.unitPriceGhs.toFixed(2)),
        totalPriceGhs: Number((parsed.data.unitPriceGhs * Number(pr.quantity)).toFixed(2)),
        leadDays: parsed.data.leadDays,
        notes: parsed.data.notes.trim(),
        selected: false,
      });

      db.prepare('UPDATE procurement_requisitions SET quotes_json = ? WHERE id = ? AND school_id = ?').run(
        JSON.stringify(nextQuotes),
        req.params.id,
        schoolId,
      );
      const updated = db.prepare('SELECT * FROM procurement_requisitions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapProcurementRow(updated));
    },
  );

  router.patch(
    '/bursary/procurement/:id/approve',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({selectedVendorId: z.string().min(1)});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Select a winning vendor quote to issue PO'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const pr = db
        .prepare('SELECT * FROM procurement_requisitions WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!pr) {
        res.status(404).json({error: 'Purchase requisition not found'});
        return;
      }
      const vendor = db
        .prepare('SELECT id, vendor_name FROM procurement_vendors WHERE id = ? AND school_id = ?')
        .get(parsed.data.selectedVendorId, schoolId) as {id: string; vendor_name: string} | undefined;
      if (!vendor) {
        res.status(404).json({error: 'Selected vendor not found'});
        return;
      }

      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const quotes = (JSON.parse(String(pr.quotes_json ?? '[]')) as ProcurementQuote[]).map((q) => ({
        ...q,
        selected: q.vendorId === vendor.id,
      }));
      const matchedQuote = quotes.find((q) => q.vendorId === vendor.id);
      const finalEstTotal = matchedQuote ? matchedQuote.totalPriceGhs : Number(pr.estimated_total_ghs);
      const poNumber = `PO-${school.code}-${Date.now().toString().slice(-5)}`;
      const now = new Date().toISOString();

      db.prepare(
        `UPDATE procurement_requisitions
         SET status = 'po_issued', quotes_json = ?, selected_vendor_id = ?, selected_vendor_name = ?,
             estimated_total_ghs = ?, po_number = ?, po_issued_at = ?, approved_by = ?, approved_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        JSON.stringify(quotes),
        vendor.id,
        vendor.vendor_name,
        finalEstTotal,
        poNumber,
        now,
        req.auth!.fullName,
        now,
        req.params.id,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'bursary.po_issued',
        entityType: 'procurement_requisition',
        entityId: req.params.id,
        details: {poNumber, vendorName: vendor.vendor_name, totalGhs: finalEstTotal},
      });

      const updated = db.prepare('SELECT * FROM procurement_requisitions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapProcurementRow(updated));
    },
  );

  router.patch(
    '/bursary/procurement/:id/receive',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({deliveryNotes: z.string().max(240).optional().default('')});
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid GRN payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const pr = db
        .prepare('SELECT * FROM procurement_requisitions WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!pr) {
        res.status(404).json({error: 'Purchase requisition not found'});
        return;
      }
      if (pr.status !== 'po_issued') {
        res.status(400).json({error: 'Purchase Order must be issued before recording Goods Received Note (GRN)'});
        return;
      }

      const school = db.prepare('SELECT code FROM schools WHERE id = ?').get(schoolId) as {code: string};
      const grnNumber = `GRN-${school.code}-${Date.now().toString().slice(-5)}`;
      const now = new Date().toISOString();

      db.transaction(() => {
        db.prepare(
          `UPDATE procurement_requisitions
           SET status = 'delivered', grn_number = ?, received_by = ?, received_at = ?, delivery_notes = ?
           WHERE id = ? AND school_id = ?`,
        ).run(grnNumber, req.auth!.fullName, now, parsed.data.deliveryNotes.trim(), req.params.id, schoolId);

        if (pr.linked_inventory_id) {
          const invItem = db
            .prepare('SELECT * FROM inventory_items WHERE id = ? AND school_id = ?')
            .get(String(pr.linked_inventory_id), schoolId) as Record<string, unknown> | undefined;
          if (invItem) {
            const nextQty = Number(invItem.quantity_on_hand) + Number(pr.quantity);
            const lowFlag = nextQty <= Number(invItem.reorder_level) ? 1 : 0;
            db.prepare(
              `UPDATE inventory_items SET quantity_on_hand = ?, low_stock_triggered = ?, last_restocked_at = ?, updated_at = ?
               WHERE id = ? AND school_id = ?`,
            ).run(nextQty, lowFlag, now.slice(0, 10), now, String(invItem.id), schoolId);
          }
        }
      })();

      const updated = db.prepare('SELECT * FROM procurement_requisitions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapProcurementRow(updated));
    },
  );

  router.patch(
    '/bursary/procurement/:id/invoice-pay',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        vendorInvoiceNo: z.string().min(2).max(60),
        vendorInvoiceAmountGhs: z.number().positive().max(500000),
        paymentMethod: z.enum(PAYMENT_METHODS).default('Bank Transfer'),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid vendor invoice settlement payload'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const pr = db
        .prepare('SELECT * FROM procurement_requisitions WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!pr) {
        res.status(404).json({error: 'Purchase requisition not found'});
        return;
      }
      if (pr.status !== 'delivered' && pr.status !== 'invoiced') {
        res.status(400).json({error: 'Confirm Goods Received (GRN) before settling vendor invoice'});
        return;
      }

      const now = new Date().toISOString();
      const expId = `exp_${crypto.randomUUID().slice(0, 8)}`;
      const expCat = EXPENSE_CATEGORIES.includes(String(pr.category) as ExpenseCategory)
        ? String(pr.category)
        : 'Supplies';

      db.transaction(() => {
        db.prepare(
          `UPDATE procurement_requisitions
           SET status = 'paid', vendor_invoice_no = ?, vendor_invoice_amount_ghs = ?, invoice_paid = 1
           WHERE id = ? AND school_id = ?`,
        ).run(parsed.data.vendorInvoiceNo.trim(), Number(parsed.data.vendorInvoiceAmountGhs.toFixed(2)), req.params.id, schoolId);

        db.prepare(
          `INSERT INTO school_expenses (id, school_id, expense_date, category, vendor, description, amount_ghs, payment_method, reference_code, recorded_by, status, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'paid', ?)`,
        ).run(
          expId,
          schoolId,
          now.slice(0, 10),
          expCat,
          String(pr.selected_vendor_name || 'Approved Supplier'),
          `PO ${pr.po_number || pr.pr_number} · ${pr.quantity} ${pr.unit} ${pr.item_name}`,
          Number(parsed.data.vendorInvoiceAmountGhs.toFixed(2)),
          parsed.data.paymentMethod,
          parsed.data.vendorInvoiceNo.trim(),
          req.auth!.fullName,
          now,
        );

        appendAuditLog(db, {
          schoolId,
          actorId: req.auth!.id,
          actorName: req.auth!.fullName,
          actorRole: req.auth!.role,
          action: 'bursary.vendor_invoice_paid',
          entityType: 'procurement_requisition',
          entityId: req.params.id,
          details: {
            invoiceNo: parsed.data.vendorInvoiceNo.trim(),
            amountGhs: parsed.data.vendorInvoiceAmountGhs,
            vendor: pr.selected_vendor_name,
          },
        });
      })();

      const updated = db.prepare('SELECT * FROM procurement_requisitions WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapProcurementRow(updated));
    },
  );

  // 11. GRA Tax Filing, SSNIT & Audit Compliance
  router.get(
    '/bursary/compliance',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM gra_compliance_tasks WHERE school_id = ? ORDER BY due_date ASC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      const mapped: GraComplianceTask[] = rows.map((r) => ({
        id: String(r.id),
        schoolId: String(r.school_id),
        taskType: String(r.task_type) as GraComplianceTask['taskType'],
        title: String(r.title),
        authority: String(r.authority),
        dueDate: String(r.due_date),
        periodLabel: String(r.period_label),
        referenceNo: String(r.reference_no ?? ''),
        amountGhs: Number(r.amount_ghs ?? 0),
        status: String(r.status) as GraComplianceTask['status'],
        notes: String(r.notes ?? ''),
        completedBy: r.completed_by ? String(r.completed_by) : null,
        completedAt: r.completed_at ? String(r.completed_at) : null,
        updatedAt: String(r.updated_at),
      }));
      res.json(mapped);
    },
  );

  router.post(
    '/bursary/compliance',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        taskType: z.enum(['gra_reminder', 'audit_checklist', 'statutory_filing']),
        title: z.string().min(3).max(160),
        authority: z.string().min(2).max(100),
        dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        periodLabel: z.string().min(2).max(60),
        referenceNo: z.string().max(60).optional().default(''),
        amountGhs: z.number().min(0).max(500000).default(0),
        notes: z.string().max(240).optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid compliance item'});
        return;
      }
      const d = parsed.data;
      const schoolId = req.auth!.schoolId;
      const id = `comp_${crypto.randomUUID().slice(0, 8)}`;
      const now = new Date().toISOString();
      db.prepare(
        `INSERT INTO gra_compliance_tasks (
           id, school_id, task_type, title, authority, due_date, period_label, reference_no, amount_ghs, status, notes, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)`,
      ).run(id, schoolId, d.taskType, d.title.trim(), d.authority.trim(), d.dueDate, d.periodLabel.trim(), d.referenceNo.trim(), Number(d.amountGhs.toFixed(2)), d.notes.trim(), now);

      res.status(201).json({
        id,
        schoolId,
        taskType: d.taskType,
        title: d.title.trim(),
        authority: d.authority.trim(),
        dueDate: d.dueDate,
        periodLabel: d.periodLabel.trim(),
        referenceNo: d.referenceNo.trim(),
        amountGhs: Number(d.amountGhs.toFixed(2)),
        status: 'pending',
        notes: d.notes.trim(),
        completedBy: null,
        completedAt: null,
        updatedAt: now,
      });
    },
  );

  router.patch(
    '/bursary/compliance/:id',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['pending', 'in_progress', 'filed', 'verified']),
        referenceNo: z.string().max(60).optional(),
        notes: z.string().max(240).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid compliance status update'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT * FROM gra_compliance_tasks WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as Record<string, unknown> | undefined;
      if (!existing) {
        res.status(404).json({error: 'Compliance task not found'});
        return;
      }

      const now = new Date().toISOString();
      const done = parsed.data.status === 'filed' || parsed.data.status === 'verified';
      db.prepare(
        `UPDATE gra_compliance_tasks
         SET status = ?,
             reference_no = COALESCE(?, reference_no),
             notes = COALESCE(?, notes),
             completed_by = ?,
             completed_at = ?,
             updated_at = ?
         WHERE id = ? AND school_id = ?`,
      ).run(
        parsed.data.status,
        parsed.data.referenceNo !== undefined ? parsed.data.referenceNo.trim() : null,
        parsed.data.notes !== undefined ? parsed.data.notes.trim() : null,
        done ? req.auth!.fullName : null,
        done ? now : null,
        now,
        req.params.id,
        schoolId,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: 'bursary.compliance_updated',
        entityType: 'gra_compliance_task',
        entityId: req.params.id,
        details: {status: parsed.data.status, title: existing.title},
      });

      res.json({ok: true, id: req.params.id, status: parsed.data.status, completedBy: done ? req.auth!.fullName : null});
    },
  );

  // 12. Custom Financial Report Builder
  router.post(
    '/bursary/custom-report',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        dataset: z.enum(['fee_collections', 'outstanding_aging', 'expenses', 'budget_variance', 'procurement', 'payroll']),
        dateFrom: z.string().optional().default(''),
        dateTo: z.string().optional().default(''),
        category: z.string().optional().default(''),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid custom report parameters'});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const overview = buildBursaryOverview(db, schoolId);

      if (d.dataset === 'fee_collections') {
        let rows = db
          .prepare(
            `SELECT fp.paid_at, fp.receipt_number, s.first_name || ' ' || s.last_name as student_name,
                    COALESCE(c.name, 'Unassigned') as class_name, fp.channel, fp.reference_code, fp.entry_type, fp.amount_ghs
             FROM fee_payments fp
             JOIN students s ON s.id = fp.student_id AND s.school_id = fp.school_id
             LEFT JOIN classes c ON c.id = s.class_id AND c.school_id = fp.school_id
             WHERE fp.school_id = ?
             ORDER BY fp.paid_at DESC`,
          )
          .all(schoolId) as Array<Record<string, unknown>>;
        if (d.dateFrom) rows = rows.filter((r) => String(r.paid_at).slice(0, 10) >= d.dateFrom);
        if (d.dateTo) rows = rows.filter((r) => String(r.paid_at).slice(0, 10) <= d.dateTo);
        if (d.category) rows = rows.filter((r) => String(r.channel) === d.category);
        const total = rows.reduce((s, r) => s + (r.entry_type === 'refund' ? -Number(r.amount_ghs) : Number(r.amount_ghs)), 0);
        res.json({
          title: 'Fee Collections & Receipts Schedule',
          columns: ['Date', 'Receipt #', 'Student', 'Class', 'Channel', 'Ref', 'Type', 'Amount (GHS)'],
          rows: rows.map((r) => [
            String(r.paid_at).slice(0, 10),
            String(r.receipt_number),
            String(r.student_name),
            String(r.class_name),
            String(r.channel),
            String(r.reference_code),
            String(r.entry_type).toUpperCase(),
            Number(r.amount_ghs).toFixed(2),
          ]),
          summary: {recordsCount: rows.length, netTotalGhs: Number(total.toFixed(2))},
        });
        return;
      }

      if (d.dataset === 'outstanding_aging') {
        const filtered = overview.revenue.agingRows.filter((r) => r.balanceGhs > 0 && (!d.category || r.bucket === d.category));
        const total = filtered.reduce((s, r) => s + r.balanceGhs, 0);
        res.json({
          title: 'Student Fee Arrears & Aging Report',
          columns: ['Student', 'Class', 'Guardian', 'Phone', 'MoMo Ref', 'Due Date', 'Days Overdue', 'Bucket', 'Balance (GHS)'],
          rows: filtered.map((r) => [
            r.studentName,
            r.className,
            r.guardianName,
            r.guardianPhone,
            r.momoRef,
            r.dueDate,
            String(r.daysOverdue),
            r.bucket,
            r.balanceGhs.toFixed(2),
          ]),
          summary: {recordsCount: filtered.length, totalOutstandingGhs: Number(total.toFixed(2))},
        });
        return;
      }

      if (d.dataset === 'expenses') {
        let rows = db
          .prepare('SELECT * FROM school_expenses WHERE school_id = ? ORDER BY expense_date DESC')
          .all(schoolId) as Array<Record<string, unknown>>;
        if (d.dateFrom) rows = rows.filter((r) => String(r.expense_date) >= d.dateFrom);
        if (d.dateTo) rows = rows.filter((r) => String(r.expense_date) <= d.dateTo);
        if (d.category) rows = rows.filter((r) => String(r.category) === d.category);
        const total = rows.reduce((s, r) => s + Number(r.amount_ghs), 0);
        res.json({
          title: 'Operating Expenditure Ledger Report',
          columns: ['Date', 'Category', 'Vendor', 'Description', 'Method', 'Reference', 'Amount (GHS)'],
          rows: rows.map((r) => [
            String(r.expense_date),
            String(r.category),
            String(r.vendor),
            String(r.description),
            String(r.payment_method),
            String(r.reference_code),
            Number(r.amount_ghs).toFixed(2),
          ]),
          summary: {recordsCount: rows.length, totalExpensesGhs: Number(total.toFixed(2))},
        });
        return;
      }

      if (d.dataset === 'budget_variance') {
        const filtered = overview.budgets.filter((b) => !d.category || b.category === d.category);
        res.json({
          title: 'Departmental Budget vs Actual Variance Report',
          columns: ['Term', 'Department', 'Category', 'Allocated (GHS)', 'Actual (GHS)', 'Variance (GHS)', 'Utilization %'],
          rows: filtered.map((b) => [
            `${b.term} ${b.fiscalYear}`,
            b.department,
            b.category,
            b.allocatedGhs.toFixed(2),
            b.actualSpentGhs.toFixed(2),
            b.varianceGhs.toFixed(2),
            `${b.utilizationPct}%`,
          ]),
          summary: {
            totalAllocatedGhs: Number(filtered.reduce((s, b) => s + b.allocatedGhs, 0).toFixed(2)),
            totalActualGhs: Number(filtered.reduce((s, b) => s + b.actualSpentGhs, 0).toFixed(2)),
          },
        });
        return;
      }

      if (d.dataset === 'procurement') {
        const rows = db
          .prepare('SELECT * FROM procurement_requisitions WHERE school_id = ? ORDER BY created_at DESC')
          .all(schoolId) as Array<Record<string, unknown>>;
        res.json({
          title: 'Procurement Purchase Orders & Delivery Audit',
          columns: ['PR #', 'PO #', 'GRN #', 'Department', 'Item', 'Qty', 'Vendor', 'Status', 'Total (GHS)'],
          rows: rows.map((r) => [
            String(r.pr_number),
            String(r.po_number || '-'),
            String(r.grn_number || '-'),
            String(r.department),
            String(r.item_name),
            `${r.quantity} ${r.unit}`,
            String(r.selected_vendor_name || 'Pending'),
            String(r.status),
            Number(r.vendor_invoice_amount_ghs ?? r.estimated_total_ghs).toFixed(2),
          ]),
          summary: {recordsCount: rows.length},
        });
        return;
      }

      // payroll
      const pRows = db
        .prepare('SELECT * FROM payroll_runs WHERE school_id = ? ORDER BY pay_period DESC')
        .all(schoolId) as Array<Record<string, unknown>>;
      res.json({
        title: 'Statutory Payroll & SSNIT/PAYE Summary',
        columns: ['Period', 'Staff', 'Gross (GHS)', 'SSNIT Emp', 'SSNIT Er', 'PAYE Tax', 'Net Paid (GHS)', 'Status'],
        rows: pRows.map((p) => [
          String(p.month_label),
          String(p.staff_count),
          Number(p.total_gross_ghs).toFixed(2),
          Number(p.total_ssnit_employee_ghs).toFixed(2),
          Number(p.total_ssnit_employer_ghs).toFixed(2),
          Number(p.total_paye_tax_ghs).toFixed(2),
          Number(p.total_net_ghs).toFixed(2),
          String(p.status),
        ]),
        summary: {runsCount: pRows.length},
      });
    },
  );

  // 13. Cross-Hub Communication (Proprietor Escalations, Automated Parent Fee Reminders, Vendor Logs)
  router.get(
    '/bursary/communications',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    (req: AuthenticatedRequest, res) => {
      const rows = db
        .prepare('SELECT * FROM bursary_communications WHERE school_id = ? ORDER BY created_at DESC')
        .all(req.auth!.schoolId) as Array<Record<string, unknown>>;
      res.json(rows.map(mapCommRow));
    },
  );

  router.post(
    '/bursary/communications',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        channelType: z.enum(['proprietor_escalation', 'parent_fee_reminder', 'vendor_log']),
        targetId: z.string().nullable().optional(),
        targetName: z.string().max(140).optional().default(''),
        subject: z.string().min(3).max(160),
        message: z.string().min(4).max(800),
        deliveryChannel: z.string().max(60).optional().default('In-App Hub'),
        amountGhs: z.number().min(0).max(500000).nullable().optional(),
        sendAllOverdue: z.boolean().optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid communication payload', issues: parsed.error.issues});
        return;
      }

      const schoolId = req.auth!.schoolId;
      const d = parsed.data;
      const now = new Date().toISOString();

      if (d.channelType === 'parent_fee_reminder' && d.sendAllOverdue) {
        const overview = buildBursaryOverview(db, schoolId);
        const overdue = overview.revenue.agingRows.filter((r) => r.balanceGhs > 0);
        const created: BursaryCommunication[] = [];
        db.transaction(() => {
          for (const row of overdue) {
            const id = `bcomm_${crypto.randomUUID().slice(0, 8)}`;
            const body = `${d.message.trim()} — ${row.studentName}: Balance GHS ${row.balanceGhs.toFixed(2)} (Ref: ${row.momoRef}, ${row.daysOverdue} days overdue).`;
            db.prepare(
              `INSERT INTO bursary_communications (
                 id, school_id, channel_type, target_id, target_name, subject, message, delivery_channel, amount_ghs,
                 status, sender_id, sender_name, sender_role, created_at
               ) VALUES (?, ?, 'parent_fee_reminder', ?, ?, ?, ?, ?, ?, 'sent', ?, ?, ?, ?)`,
            ).run(
              id,
              schoolId,
              row.studentId,
              `${row.guardianName} (Parent of ${row.studentName})`,
              d.subject.trim(),
              body,
              d.deliveryChannel || 'Parent Hub + SMS',
              row.balanceGhs,
              req.auth!.id,
              req.auth!.fullName,
              req.auth!.role,
              now,
            );
            const rRow = db.prepare('SELECT * FROM bursary_communications WHERE id = ?').get(id) as Record<string, unknown>;
            created.push(mapCommRow(rRow));
          }
        })();
        res.status(201).json({bulkCount: created.length, items: created});
        return;
      }

      const id = `bcomm_${crypto.randomUUID().slice(0, 8)}`;
      const status = d.channelType === 'proprietor_escalation' ? 'open' : 'sent';
      db.prepare(
        `INSERT INTO bursary_communications (
           id, school_id, channel_type, target_id, target_name, subject, message, delivery_channel, amount_ghs,
           status, sender_id, sender_name, sender_role, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        schoolId,
        d.channelType,
        d.targetId ?? null,
        d.targetName.trim() || (d.channelType === 'proprietor_escalation' ? 'School Proprietor' : 'Recipient'),
        d.subject.trim(),
        d.message.trim(),
        d.deliveryChannel,
        d.amountGhs ?? null,
        status,
        req.auth!.id,
        req.auth!.fullName,
        req.auth!.role,
        now,
      );

      appendAuditLog(db, {
        schoolId,
        actorId: req.auth!.id,
        actorName: req.auth!.fullName,
        actorRole: req.auth!.role,
        action: `bursary.comm_${d.channelType}`,
        entityType: 'bursary_communication',
        entityId: id,
        details: {subject: d.subject.trim(), targetId: d.targetId ?? null},
      });

      const created = db.prepare('SELECT * FROM bursary_communications WHERE id = ?').get(id) as Record<string, unknown>;
      res.status(201).json(mapCommRow(created));
    },
  );

  router.patch(
    '/bursary/communications/:id/reply',
    requireAuth,
    requireRole('bursar', 'proprietor', 'school_owner', 'school_admin'),
    (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        status: z.enum(['acknowledged', 'resolved']),
        replyNote: z.string().min(2).max(400),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({error: 'Invalid escalation reply'});
        return;
      }
      const schoolId = req.auth!.schoolId;
      const existing = db
        .prepare('SELECT id FROM bursary_communications WHERE id = ? AND school_id = ?')
        .get(req.params.id, schoolId) as {id: string} | undefined;
      if (!existing) {
        res.status(404).json({error: 'Communication entry not found'});
        return;
      }

      const now = new Date().toISOString();
      db.prepare(
        `UPDATE bursary_communications SET status = ?, reply_note = ?, replied_by = ?, replied_at = ? WHERE id = ? AND school_id = ?`,
      ).run(parsed.data.status, parsed.data.replyNote.trim(), req.auth!.fullName, now, req.params.id, schoolId);

      const updated = db.prepare('SELECT * FROM bursary_communications WHERE id = ?').get(req.params.id) as Record<string, unknown>;
      res.json(mapCommRow(updated));
    },
  );

  // 14. Gemini AI Differentiators (Receipt OCR + Executive Financial Health Brief)
  router.post(
    '/bursary/receipt-ocr',
    requireAuth,
    requireRole(...BURSAR_WRITE_ROLES),
    async (req: AuthenticatedRequest, res) => {
      const schema = z.object({
        imageDataUrl: z.string().max(8_000_000).optional(),
        receiptText: z.string().max(6000).optional(),
      });
      const parsed = schema.safeParse(req.body);
      if (!parsed.success || (!parsed.data.imageDataUrl && !parsed.data.receiptText?.trim())) {
        res.status(400).json({error: 'Upload a receipt photo or paste receipt details to scan.'});
        return;
      }

      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY under Settings > Secrets in AI Studio to use Receipt OCR.',
        });
        return;
      }

      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
        });

        const parts: Array<Record<string, unknown>> = [];
        if (parsed.data.imageDataUrl) {
          const match = /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/.exec(parsed.data.imageDataUrl);
          if (!match) {
            res.status(400).json({error: 'Unsupported receipt image format. Use PNG, JPEG, or WebP.'});
            return;
          }
          parts.push({
            inlineData: {
              mimeType: match[1],
              data: match[2],
            },
          });
        }
        parts.push({
          text:
            `Extract structured Ghana school bursary expense fields from this receipt` +
            (parsed.data.receiptText ? `:\n${parsed.data.receiptText.trim()}` : '.') +
            `\nChoose category strictly from: ${EXPENSE_CATEGORIES.join(', ')}. Choose paymentMethod from: Bank Transfer, MTN MoMo, Cashier Voucher, Cheque. Today's date fallback is ${new Date().toISOString().slice(0, 10)}.`,
        });

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents: [{role: 'user', parts}],
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                vendor: {type: Type.STRING},
                expenseDate: {type: Type.STRING},
                amountGhs: {type: Type.NUMBER},
                category: {type: Type.STRING},
                paymentMethod: {type: Type.STRING},
                referenceCode: {type: Type.STRING},
                description: {type: Type.STRING},
                confidenceNote: {type: Type.STRING},
              },
              required: ['vendor', 'expenseDate', 'amountGhs', 'category', 'paymentMethod', 'referenceCode', 'description', 'confidenceNote'],
            },
          },
        });

        const rawText = response.text;
        if (!rawText) {
          res.status(502).json({error: 'Receipt OCR returned an empty response from Gemini.'});
          return;
        }
        const extracted = JSON.parse(rawText) as ReceiptOcrResult;
        res.json({
          vendor: extracted.vendor || 'Unknown Vendor',
          expenseDate: /^\d{4}-\d{2}-\d{2}$/.test(extracted.expenseDate) ? extracted.expenseDate : new Date().toISOString().slice(0, 10),
          amountGhs: Number(extracted.amountGhs || 0),
          category: EXPENSE_CATEGORIES.includes(extracted.category) ? extracted.category : 'Supplies',
          paymentMethod: PAYMENT_METHODS.includes(extracted.paymentMethod) ? extracted.paymentMethod : 'Cashier Voucher',
          referenceCode: extracted.referenceCode || '',
          description: extracted.description || 'Scanned vendor receipt',
          confidenceNote: extracted.confidenceNote || 'Extracted from receipt',
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Receipt OCR failed';
        res.status(502).json({error: `Gemini Receipt OCR failed: ${message}`});
      }
    },
  );

  router.post(
    '/bursary/ai-health-summary',
    requireAuth,
    requireRole(...BURSAR_READ_ROLES),
    async (req: AuthenticatedRequest, res) => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey) {
        res.status(503).json({
          error: 'GEMINI_API_KEY is not configured. Add GEMINI_API_KEY under Settings > Secrets in AI Studio to generate AI briefs.',
        });
        return;
      }

      const overview = buildBursaryOverview(db, req.auth!.schoolId);
      try {
        const ai = new GoogleGenAI({
          apiKey,
          httpOptions: {headers: {'User-Agent': 'aistudio-build'}},
        });

        const promptPayload = {
          schoolName: overview.school.name,
          term: `${overview.school.activeTerm} ${overview.school.academicYear}`,
          revenue: {
            billedGhs: overview.revenue.totalBilledGhs,
            collectedGhs: overview.revenue.totalCollectedGhs,
            outstandingGhs: overview.revenue.totalOutstandingGhs,
            collectionRatePct: overview.revenue.collectionRatePct,
            agingSummary: overview.revenue.agingSummary,
            unmatchedBankOrMomo: overview.revenue.unmatchedBankCount + overview.revenue.unmatchedMomoCount,
          },
          expenditure: overview.expenditure,
          anomalies: overview.anomalies,
          forecast: overview.cashFlowForecast,
        };

        const response = await ai.models.generateContent({
          model: 'gemini-4-hydrogen',
          contents:
            `Write a concise, plain-language executive financial health brief for the school bursar and sole proprietor based on this verified live ledger JSON (currency GHS). Return JSON with headline, paragraphs (2 short paragraphs), and recommendations (3 concrete next actions).\n\n${JSON.stringify(promptPayload)}`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                headline: {type: Type.STRING},
                paragraphs: {type: Type.ARRAY, items: {type: Type.STRING}},
                recommendations: {type: Type.ARRAY, items: {type: Type.STRING}},
              },
              required: ['headline', 'paragraphs', 'recommendations'],
            },
          },
        });

        const rawText = response.text;
        if (!rawText) {
          res.status(502).json({error: 'Empty response from Gemini financial health service.'});
          return;
        }
        res.json(JSON.parse(rawText));
      } catch (err) {
        const message = err instanceof Error ? err.message : 'AI financial brief failed';
        res.status(502).json({error: `Gemini financial brief failed: ${message}`});
      }
    },
  );
}
