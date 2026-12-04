import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Lock,
  MessageSquare,
  Scale,
  Send,
  ShieldCheck,
} from 'lucide-react';
import {
  type AuditLogEntry,
  type AuthUser,
  type BursaryCommunication,
  type BursaryOverviewPayload,
  type GraComplianceTask,
  type ProcurementVendor,
  type School,
  isProprietorRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {downloadFinancialStatementPdf} from '../lib/pdfReportCard';

interface AuditChainVerification {
  valid: boolean;
  checkedCount: number;
  brokenId: string | null;
}

function formatGhs(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  return amount < 0 ? `-GHS ${abs}` : `GHS ${abs}`;
}

function downloadCsvFile(filename: string, headers: string[], rows: string[][]): void {
  const escape = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const content = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([content], {type: 'text/csv;charset=utf-8;'});
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ReportsComplianceAndCommsSection: React.FC<{
  user: AuthUser;
  school: School;
  overview: BursaryOverviewPayload;
  compliance: GraComplianceTask[];
  communications: BursaryCommunication[];
  vendors: ProcurementVendor[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, isError?: boolean) => void;
}> = ({user, school, overview, compliance, communications, vendors, onRefresh, onNotice}) => {
  const [section, setSection] = useState<'statements' | 'custom' | 'compliance' | 'audit' | 'comms'>('statements');
  const [stmtMode, setStmtMode] = useState<'pnl' | 'cashflow' | 'balance' | 'yoy'>('pnl');

  // Custom report builder state
  const [dataset, setDataset] = useState<'fee_collections' | 'outstanding_aging' | 'expenses' | 'budget_variance' | 'procurement' | 'payroll'>('fee_collections');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [filterCat, setFilterCat] = useState('');
  const [customResult, setCustomResult] = useState<{
    title: string;
    columns: string[];
    rows: string[][];
    summary: Record<string, number>;
  } | null>(null);

  // Compliance form
  const [compType, setCompType] = useState<GraComplianceTask['taskType']>('gra_reminder');
  const [compTitle, setCompTitle] = useState('');
  const [compAuth, setCompAuth] = useState('Ghana Revenue Authority (GRA)');
  const [compDue, setCompDue] = useState(new Date().toISOString().slice(0, 10));
  const [compPeriod, setCompPeriod] = useState('2026-11');
  const [compAmt, setCompAmt] = useState('0');

  // Audit Trail
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [auditChain, setAuditChain] = useState<AuditChainVerification | null>(null);

  // Comms form
  const [commType, setCommType] = useState<BursaryCommunication['channelType']>('proprietor_escalation');
  const [commTargetId, setCommTargetId] = useState('');
  const [commSubject, setCommSubject] = useState('');
  const [commMessage, setCommMessage] = useState('');
  const [sendAllOverdue, setSendAllOverdue] = useState(false);
  const [replyText, setReplyText] = useState<Record<string, string>>({});

  useEffect(() => {
    if (section === 'audit') {
      apiJson<{chainVerification: AuditChainVerification; entries: AuditLogEntry[]}>('/api/audit-logs?limit=200', {
        schoolId: school.id,
      })
        .then((res) => {
          setAuditChain(res.data.chainVerification);
          setAuditEntries(res.data.entries);
        })
        .catch(() => {
          // handled gracefully
        });
    }
  }, [section, school.id]);

  const handleRunCustomReport = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const {data} = await apiJson<{
        title: string;
        columns: string[];
        rows: string[][];
        summary: Record<string, number>;
      }>('/api/bursary/custom-report', {
        method: 'POST',
        schoolId: school.id,
        body: {dataset, dateFrom, dateTo, category: filterCat},
      });
      setCustomResult(data);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to generate custom report', true);
    }
  };

  const handleExportStatementPdf = async () => {
    const st = overview.statements;
    if (stmtMode === 'pnl') {
      await downloadFinancialStatementPdf(
        school,
        'Income Statement (Profit & Loss)',
        ['Line Item', 'Amount (GHS)'],
        [
          ['Gross Tuition & Fee Billed', formatGhs(st.incomeStatement.tuitionRevenueGhs)],
          ['Less: Scholarships & Waivers', formatGhs(-st.incomeStatement.waiversGrantedGhs)],
          ['Net Tuition Revenue', formatGhs(st.incomeStatement.netTuitionRevenueGhs)],
          ['Less: Disbursed Payroll', formatGhs(-st.incomeStatement.payrollExpenseGhs)],
          ['Less: Operating Expenditure', formatGhs(-st.incomeStatement.operatingExpenseGhs)],
          ['Net Operating Surplus / (Deficit)', formatGhs(st.incomeStatement.netSurplusGhs)],
        ],
        [`Operating Margin: ${st.incomeStatement.operatingMarginPct}%`, `Generated: ${new Date().toLocaleDateString()}`],
      );
    } else if (stmtMode === 'cashflow') {
      await downloadFinancialStatementPdf(
        school,
        'Cash Flow Statement',
        ['Cash Flow Component', 'Amount (GHS)'],
        [
          ['Opening Cash & Bank Balance', formatGhs(st.cashFlowStatement.openingCashGhs)],
          ['Fee Collections Inflow', formatGhs(st.cashFlowStatement.operatingInflowsGhs)],
          ['Fee Refunds Outflow', formatGhs(-st.cashFlowStatement.refundsOutflowGhs)],
          ['Staff Payroll Outflow', formatGhs(-st.cashFlowStatement.payrollOutflowGhs)],
          ['Vendor & Operating Outflow', formatGhs(-st.cashFlowStatement.vendorAndOpExOutflowGhs)],
          ['Net Operating Cash Flow', formatGhs(st.cashFlowStatement.netOperatingCashFlowGhs)],
          ['Closing Cash Balance', formatGhs(st.cashFlowStatement.closingCashBalanceGhs)],
        ],
        [`Closing Balance: ${formatGhs(st.cashFlowStatement.closingCashBalanceGhs)}`],
      );
    } else if (stmtMode === 'balance') {
      await downloadFinancialStatementPdf(
        school,
        'Balance Sheet Summary',
        ['Classification', 'Account', 'Amount (GHS)'],
        [
          ['Asset', 'Cash, Bank & MoMo Balances', formatGhs(st.balanceSheet.assets.cashAndMomoGhs)],
          ['Asset', 'Tuition Fee Receivables', formatGhs(st.balanceSheet.assets.tuitionReceivablesGhs)],
          ['Asset', 'Petty Cash Float', formatGhs(st.balanceSheet.assets.pettyCashFloatGhs)],
          ['Asset', 'Store & Consumables Inventory', formatGhs(st.balanceSheet.assets.inventoryStockValueGhs)],
          ['Asset', 'TOTAL ASSETS', formatGhs(st.balanceSheet.assets.totalAssetsGhs)],
          ['Liability', 'GRA PAYE & SSNIT Remittances Due', formatGhs(st.balanceSheet.liabilities.statutoryPayeSsnitDueGhs)],
          ['Liability', 'Unpaid Vendor Invoices', formatGhs(st.balanceSheet.liabilities.unpaidVendorInvoicesGhs)],
          ['Liability', 'Student Overpayment Credits', formatGhs(st.balanceSheet.liabilities.studentOverpaymentCreditsGhs)],
          ['Equity', 'Accumulated School Surplus', formatGhs(st.balanceSheet.accumulatedSurplusGhs)],
        ],
        [`Total Assets: ${formatGhs(st.balanceSheet.assets.totalAssetsGhs)}`, `Total Liabilities: ${formatGhs(st.balanceSheet.liabilities.totalLiabilitiesGhs)}`],
      );
    } else {
      await downloadFinancialStatementPdf(
        school,
        'Term-over-Term & Year-over-Year Comparison',
        ['Academic Period', 'Collected (GHS)', 'OpEx (GHS)', 'Payroll (GHS)', 'Net Surplus (GHS)', 'YoY Growth'],
        st.periodComparisons.map((p) => [
          p.periodLabel,
          p.collectedGhs.toFixed(2),
          p.expensesGhs.toFixed(2),
          p.payrollGhs.toFixed(2),
          p.netSurplusGhs.toFixed(2),
          `${p.yoyDeltaPct}%`,
        ]),
        [`School: ${school.name}`],
      );
    }
  };

  const handleAddCompliance = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/compliance', {
        method: 'POST',
        schoolId: school.id,
        body: {
          taskType: compType,
          title: compTitle,
          authority: compAuth,
          dueDate: compDue,
          periodLabel: compPeriod,
          amountGhs: Number(compAmt) || 0,
        },
      });
      setCompTitle('');
      await onRefresh();
      onNotice('Statutory / audit compliance task logged.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to add compliance task', true);
    }
  };

  const handleUpdateCompliance = async (id: string, status: GraComplianceTask['status']) => {
    try {
      await apiJson(`/api/bursary/compliance/${id}`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {status},
      });
      await onRefresh();
      onNotice(`Compliance item marked ${status.replace('_', ' ')}.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to update compliance status', true);
    }
  };

  const handleSendComm = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetStudent = overview.revenue.agingRows.find((r) => r.studentId === commTargetId);
      const targetVendor = vendors.find((v) => v.id === commTargetId);
      const targetName =
        commType === 'parent_fee_reminder'
          ? targetStudent
            ? `${targetStudent.guardianName} (Parent of ${targetStudent.studentName})`
            : 'Parent / Guardian'
          : commType === 'vendor_log'
            ? targetVendor?.vendorName || 'Supplier'
            : 'School Proprietor';

      await apiJson('/api/bursary/communications', {
        method: 'POST',
        schoolId: school.id,
        body: {
          channelType: commType,
          targetId: sendAllOverdue ? null : commTargetId || null,
          targetName,
          subject: commSubject,
          message: commMessage,
          deliveryChannel: commType === 'parent_fee_reminder' ? 'Parent Hub + SMS' : 'Direct Hub Line',
          amountGhs: targetStudent ? targetStudent.balanceGhs : null,
          sendAllOverdue: commType === 'parent_fee_reminder' && sendAllOverdue,
        },
      });
      setCommSubject('');
      setCommMessage('');
      setSendAllOverdue(false);
      await onRefresh();
      onNotice(
        commType === 'parent_fee_reminder'
          ? 'Fee reminder(s) pushed directly to Parent Hub.'
          : commType === 'proprietor_escalation'
            ? 'Escalation sent to Sole Proprietor Hub.'
            : 'Vendor communication logged.',
      );
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to send message', true);
    }
  };

  const handleReplyEscalation = async (id: string) => {
    const note = replyText[id]?.trim();
    if (!note) return;
    try {
      await apiJson(`/api/bursary/communications/${id}/reply`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {status: 'resolved', replyNote: note},
      });
      setReplyText((prev) => ({...prev, [id]: ''}));
      await onRefresh();
      onNotice('Escalation resolved and synced.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to reply to escalation', true);
    }
  };

  const st = overview.statements;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          {id: 'statements', label: 'Financial Statements (P&L / BS / CF)', icon: Scale},
          {id: 'custom', label: 'Custom Report Builder', icon: FileSpreadsheet},
          {id: 'compliance', label: `GRA & Audit Checklist (${compliance.length})`, icon: ShieldCheck},
          {id: 'audit', label: 'SHA-256 Audit Trail', icon: Lock},
          {id: 'comms', label: `Cross-Hub Comms (${communications.length})`, icon: MessageSquare},
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id as typeof section)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
                section === item.id
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {section === 'statements' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              {[
                {id: 'pnl', label: 'Income Statement (P&L)'},
                {id: 'cashflow', label: 'Cash Flow Statement'},
                {id: 'balance', label: 'Balance Sheet Summary'},
                {id: 'yoy', label: 'Term / YoY Comparison'},
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setStmtMode(m.id as typeof stmtMode)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold border whitespace-nowrap shrink-0 ${
                    stmtMode === m.id
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleExportStatementPdf}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" /> Export Auditor / Board PDF
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsvFile(
                    `${school.code}_${stmtMode}_statement.csv`,
                    ['Metric', 'Value (GHS)'],
                    [
                      ['Net Tuition Revenue', st.incomeStatement.netTuitionRevenueGhs.toFixed(2)],
                      ['Collected Inflows', st.cashFlowStatement.operatingInflowsGhs.toFixed(2)],
                      ['Payroll Paid', st.incomeStatement.payrollExpenseGhs.toFixed(2)],
                      ['Operating Expenses', st.incomeStatement.operatingExpenseGhs.toFixed(2)],
                      ['Net Surplus', st.incomeStatement.netSurplusGhs.toFixed(2)],
                    ],
                  )
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
              </button>
            </div>
          </div>

          {stmtMode === 'pnl' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex items-center justify-between mb-4">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Income Statement (Profit & Loss) · {school.activeTerm}
                </h3>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  Margin: {st.incomeStatement.operatingMarginPct}%
                </span>
              </div>
              <div className="space-y-2 text-sm">
                {[
                  {label: 'Gross Tuition & Fees Billed', val: st.incomeStatement.tuitionRevenueGhs, bold: false},
                  {label: 'Less: Scholarships, Bursaries & Waivers', val: -st.incomeStatement.waiversGrantedGhs, bold: false},
                  {label: 'Net Tuition Revenue Recognized', val: st.incomeStatement.netTuitionRevenueGhs, bold: true},
                  {label: 'Less: Staff Salaries & Statutory Payroll Disbursed', val: -st.incomeStatement.payrollExpenseGhs, bold: false},
                  {label: 'Less: Operating Expenditure Ledger', val: -st.incomeStatement.operatingExpenseGhs, bold: false},
                  {label: 'Net Operating Surplus / (Deficit)', val: st.incomeStatement.netSurplusGhs, bold: true},
                ].map((line) => (
                  <div
                    key={line.label}
                    className={`flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 ${
                      line.bold ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <span>{line.label}</span>
                    <span className="font-mono tabular-nums">{formatGhs(line.val)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {stmtMode === 'cashflow' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-sm">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">Cash Flow Statement</h3>
              {[
                {label: 'Opening Cash & Bank Reserves', val: st.cashFlowStatement.openingCashGhs, bold: false},
                {label: 'Tuition & Fees Cash Inflows (Cash / MoMo / Bank / POS)', val: st.cashFlowStatement.operatingInflowsGhs, bold: false},
                {label: 'Less: Parent Fee Refunds Issued', val: -st.cashFlowStatement.refundsOutflowGhs, bold: false},
                {label: 'Less: Net Staff Payroll Disbursed', val: -st.cashFlowStatement.payrollOutflowGhs, bold: false},
                {label: 'Less: Vendors, Utilities & Operating Outflows', val: -st.cashFlowStatement.vendorAndOpExOutflowGhs, bold: false},
                {label: 'Net Operating Cash Flow', val: st.cashFlowStatement.netOperatingCashFlowGhs, bold: true},
                {label: 'Closing Cash Balance', val: st.cashFlowStatement.closingCashBalanceGhs, bold: true},
              ].map((line) => (
                <div
                  key={line.label}
                  className={`flex items-center justify-between py-2 border-b border-slate-100 dark:border-slate-800 ${
                    line.bold ? 'font-bold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <span>{line.label}</span>
                  <span className="font-mono tabular-nums">{formatGhs(line.val)}</span>
                </div>
              ))}
            </div>
          )}

          {stmtMode === 'balance' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-sm">
                <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">Assets</h3>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Cash, Bank & MoMo Balances</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.assets.cashAndMomoGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Tuition Fee Receivables</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.assets.tuitionReceivablesGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Petty Cash Float</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.assets.pettyCashFloatGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Inventory & Consumables Stock</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.assets.inventoryStockValueGhs)}</span>
                </div>
                <div className="flex justify-between pt-2 font-bold text-slate-900 dark:text-white">
                  <span>Total Assets</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.assets.totalAssetsGhs)}</span>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-2 text-sm">
                <h3 className="text-base font-bold text-slate-900 dark:text-white mb-2">Liabilities & Equity</h3>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>GRA PAYE & SSNIT Remittances Pending</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.liabilities.statutoryPayeSsnitDueGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Unpaid Vendor Invoices (GRN Issued)</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.liabilities.unpaidVendorInvoicesGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800">
                  <span>Student Overpayment Credits</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.liabilities.studentOverpaymentCreditsGhs)}</span>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100 dark:border-slate-800 font-semibold">
                  <span>Total Liabilities</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.liabilities.totalLiabilitiesGhs)}</span>
                </div>
                <div className="flex justify-between pt-2 font-bold text-emerald-700 dark:text-emerald-400">
                  <span>Accumulated School Surplus</span>
                  <span className="font-mono tabular-nums">{formatGhs(st.balanceSheet.accumulatedSurplusGhs)}</span>
                </div>
              </div>
            </div>
          )}

          {stmtMode === 'yoy' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 overflow-x-auto">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3">
                Term-over-Term & Year-over-Year Comparison
              </h3>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Term / Academic Year</th>
                    <th className="py-2 pr-3 text-right">Fee Collections</th>
                    <th className="py-2 pr-3 text-right">OpEx</th>
                    <th className="py-2 pr-3 text-right">Payroll</th>
                    <th className="py-2 pr-3 text-right">Net Surplus</th>
                    <th className="py-2 text-right">YoY Delta</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {st.periodComparisons.map((p) => (
                    <tr key={p.periodLabel}>
                      <td className="py-2.5 pr-3 font-semibold text-slate-900 dark:text-white">{p.periodLabel}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatGhs(p.collectedGhs)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatGhs(p.expensesGhs)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">{formatGhs(p.payrollGhs)}</td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-semibold">{formatGhs(p.netSurplusGhs)}</td>
                      <td className="py-2.5 text-right font-mono text-emerald-700 dark:text-emerald-400">+{p.yoyDeltaPct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {section === 'custom' && (
        <div className="space-y-4">
          <form
            onSubmit={handleRunCustomReport}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 grid grid-cols-1 sm:grid-cols-5 gap-3 items-end"
          >
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Dataset</label>
              <select
                value={dataset}
                onChange={(e) => setDataset(e.target.value as typeof dataset)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="fee_collections">Fee Collections & Receipts</option>
                <option value="outstanding_aging">Outstanding Arrears & Aging</option>
                <option value="expenses">Operating Expenses</option>
                <option value="budget_variance">Budget vs Actual Variance</option>
                <option value="procurement">Procurement & PO Audit</option>
                <option value="payroll">Statutory Payroll & SSNIT/PAYE</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">From Date</label>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">To Date</label>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Category / Bucket Filter</label>
              <input
                value={filterCat}
                onChange={(e) => setFilterCat(e.target.value)}
                placeholder="Optional e.g. MTN MoMo"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-sm font-semibold whitespace-nowrap shrink-0"
            >
              Build Report
            </button>
          </form>

          {customResult && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white">{customResult.title}</h4>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {Object.entries(customResult.summary)
                      .map(([k, v]) => `${k}: ${typeof v === 'number' && k.includes('Ghs') ? formatGhs(v) : v}`)
                      .join(' · ')}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      downloadFinancialStatementPdf(
                        school,
                        customResult.title,
                        customResult.columns,
                        customResult.rows,
                        [
                          Object.entries(customResult.summary)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' | '),
                        ],
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold"
                  >
                    <Download className="w-3.5 h-3.5" /> PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadCsvFile(`${school.code}_custom_report.csv`, customResult.columns, customResult.rows)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" /> CSV
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      {customResult.columns.map((c) => (
                        <th key={c} className="py-2 pr-3 font-semibold">
                          {c}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {customResult.rows.map((r, idx) => (
                      <tr key={idx}>
                        {r.map((cell, cidx) => (
                          <td key={cidx} className="py-2 pr-3 font-mono text-slate-800 dark:text-slate-200">
                            {cell}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {section === 'compliance' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              GRA Tax Filing Reminders, SSNIT & Audit Readiness
            </h3>
            <div className="space-y-3">
              {compliance.map((c) => (
                <div
                  key={c.id}
                  className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 flex flex-wrap items-start justify-between gap-3"
                >
                  <div>
                    <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                      {c.authority} · Due {c.dueDate} · {c.periodLabel} {c.referenceNo ? `· Ref ${c.referenceNo}` : ''}
                    </div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">{c.title}</h4>
                    {c.notes && <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">{c.notes}</p>}
                    {c.completedBy && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 mt-1">
                        Verified by {c.completedBy}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-col items-end gap-2">
                    <span className="font-mono tabular-nums font-bold text-sm text-slate-900 dark:text-white">
                      {c.amountGhs > 0 ? formatGhs(c.amountGhs) : 'Checklist'}
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['in_progress', 'filed', 'verified'] as GraComplianceTask['status'][]).map((stVal) => (
                        <button
                          key={stVal}
                          type="button"
                          onClick={() => handleUpdateCompliance(c.id, stVal)}
                          className={`rounded px-2.5 py-1 text-[11px] font-semibold capitalize whitespace-nowrap shrink-0 ${
                            c.status === stVal
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {stVal.replace('_', ' ')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <form
            onSubmit={handleAddCompliance}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Add Statutory / Audit Item</h3>
            <select
              value={compType}
              onChange={(e) => setCompType(e.target.value as GraComplianceTask['taskType'])}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="gra_reminder">GRA Tax Filing Reminder</option>
              <option value="statutory_filing">SSNIT / NPRA Filing</option>
              <option value="audit_checklist">External Audit Checklist</option>
            </select>
            <input
              value={compTitle}
              onChange={(e) => setCompTitle(e.target.value)}
              placeholder="Filing / Audit Task Title"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <input
              value={compAuth}
              onChange={(e) => setCompAuth(e.target.value)}
              placeholder="Authority (e.g. GRA, SSNIT)"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="date"
                value={compDue}
                onChange={(e) => setCompDue(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
              <input
                type="number"
                step="0.01"
                value={compAmt}
                onChange={(e) => setCompAmt(e.target.value)}
                placeholder="Amount GHS"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <input
              value={compPeriod}
              onChange={(e) => setCompPeriod(e.target.value)}
              placeholder="Period (e.g. 2026-11 PAYE)"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-sm font-semibold"
            >
              Add Compliance Task
            </button>
          </form>
        </div>
      )}

      {section === 'audit' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Full Transaction Audit Trail (SHA-256 Hash Chain)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Every fee receipt, refund, waiver, requisition approval, and vendor settlement is cryptographically chained.
              </p>
            </div>
            {auditChain && (
              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-4 h-4" />
                {auditChain.valid ? `Chain Verified (${auditChain.checkedCount} blocks)` : 'Integrity Warning'}
              </div>
            )}
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3">Timestamp</th>
                  <th className="py-2 pr-3">Actor</th>
                  <th className="py-2 pr-3">Action</th>
                  <th className="py-2 pr-3">Entity</th>
                  <th className="py-2">Hash Prefix</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {auditEntries.map((entry) => (
                  <tr key={entry.id}>
                    <td className="py-2 pr-3 font-mono text-slate-500 dark:text-slate-400">
                      {entry.createdAt.slice(0, 19).replace('T', ' ')}
                    </td>
                    <td className="py-2 pr-3 text-slate-900 dark:text-white">
                      {entry.actorName} ({entry.actorRole})
                    </td>
                    <td className="py-2 pr-3 font-mono text-indigo-700 dark:text-indigo-400">{entry.action}</td>
                    <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-300">
                      {entry.entityType} · {entry.entityId}
                    </td>
                    <td className="py-2 font-mono text-slate-500 dark:text-slate-400">
                      {entry.entryHash.slice(0, 14)}…
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {section === 'comms' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-3">
            {communications.map((c) => (
              <div
                key={c.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                    {c.channelType.replace(/_/g, ' ').toUpperCase()} · {c.targetName} · {c.createdAt.slice(0, 10)}
                  </div>
                  <span className="text-xs font-semibold uppercase text-slate-600 dark:text-slate-300">
                    {c.status}
                  </span>
                </div>
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">{c.subject}</h4>
                <p className="text-xs text-slate-600 dark:text-slate-300">{c.message}</p>
                {c.replyNote && (
                  <div className="rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 p-2.5 text-xs text-emerald-900 dark:text-emerald-200">
                    <strong>{c.repliedBy}:</strong> {c.replyNote}
                  </div>
                )}
                {c.channelType === 'proprietor_escalation' && c.status === 'open' && (isProprietorRole(user.role) || user.role === 'bursar') && (
                  <div className="flex gap-2 pt-1">
                    <input
                      value={replyText[c.id] ?? ''}
                      onChange={(e) => setReplyText((prev) => ({...prev, [c.id]: e.target.value}))}
                      placeholder="Reply / sign-off confirmation note..."
                      className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs text-slate-900 dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={() => handleReplyEscalation(c.id)}
                      className="rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      Resolve Escalation
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>

          <form
            onSubmit={handleSendComm}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Cross-Hub Dispatch</h3>
            <select
              value={commType}
              onChange={(e) => setCommType(e.target.value as BursaryCommunication['channelType'])}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="proprietor_escalation">Direct Line → Sole Proprietor Hub</option>
              <option value="parent_fee_reminder">Automated Fee Reminder → Parent Hub</option>
              <option value="vendor_log">Vendor Communication Log</option>
            </select>

            {commType === 'parent_fee_reminder' && (
              <>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={sendAllOverdue}
                    onChange={(e) => setSendAllOverdue(e.target.checked)}
                  />
                  Send bulk reminders to all students with outstanding balances
                </label>
                {!sendAllOverdue && (
                  <select
                    value={commTargetId}
                    onChange={(e) => setCommTargetId(e.target.value)}
                    required
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="">Select student with balance…</option>
                    {overview.revenue.agingRows
                      .filter((r) => r.balanceGhs > 0)
                      .map((r) => (
                        <option key={r.studentId} value={r.studentId}>
                          {r.studentName} · {formatGhs(r.balanceGhs)}
                        </option>
                      ))}
                  </select>
                )}
              </>
            )}

            {commType === 'vendor_log' && (
              <select
                value={commTargetId}
                onChange={(e) => setCommTargetId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="">Select supplier…</option>
                {vendors.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.vendorName}
                  </option>
                ))}
              </select>
            )}

            <input
              value={commSubject}
              onChange={(e) => setCommSubject(e.target.value)}
              placeholder="Subject line"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <textarea
              value={commMessage}
              onChange={(e) => setCommMessage(e.target.value)}
              rows={3}
              placeholder="Write approval request, guardian fee notice, or supplier follow-up..."
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-sm font-semibold"
            >
              <Send className="w-3.5 h-3.5" /> Dispatch Message
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
