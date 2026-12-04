import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Bell,
  Building2,
  CalendarClock,
  Camera,
  CheckCircle2,
  Coins,
  CreditCard,
  Download,
  FileText,
  Landmark,
  Link2,
  Package,
  PiggyBank,
  Plus,
  Receipt,
  RefreshCw,
  Scale,
  Smartphone,
  Sparkles,
  TrendingUp,
  Undo2,
  Wallet,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type AuthUser,
  type BankStatementLine,
  type BursaryCommunication,
  type BursaryOverviewPayload,
  type ExpenseCategory,
  type ExpenseRequisition,
  type FeePaymentChannel,
  type FeePaymentPlan,
  type FeePaymentRecord,
  type FeeWaiverRecord,
  type FeeWaiverType,
  type GraComplianceTask,
  type InventoryStockItem,
  type MomoProvider,
  type MomoTransaction,
  type PettyCashEntry,
  type ProcurementRequisition,
  type ProcurementVendor,
  type ReceiptOcrResult,
  type RecurringExpenseItem,
  type School,
  type SchoolExpense,
  isProprietorRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {downloadBursaryFeeReceiptPdf} from '../lib/pdfReportCard';
import {PayrollWorkflowPanel} from '../components/PayrollWorkflowPanel';
import {BudgetsSection, ProcurementSection} from '../components/BursaryProcurementAndBudget';
import {ReportsComplianceAndCommsSection} from '../components/BursaryReportsAndComms';

type BursaryTab =
  | 'command'
  | 'revenue'
  | 'reconciliation'
  | 'expenditure'
  | 'budgets'
  | 'procurement'
  | 'payroll'
  | 'reports';

const CHANNELS: FeePaymentChannel[] = [
  'Cash',
  'Bank Transfer',
  'MTN MoMo',
  'Telecel Cash',
  'AT Money',
  'Card / POS',
];

const WAIVER_TYPES: FeeWaiverType[] = [
  'Scholarship',
  'Staff Child Bursary',
  'Sibling Discount',
  'Hardship Waiver',
  'Merit Award',
];

function formatGhs(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  return amount < 0 ? `-GHS ${abs}` : `GHS ${abs}`;
}

export const BursaryHubView: React.FC<{
  user: AuthUser;
  school: School;
  onSchoolUpdated?: (school: School) => void;
  onOutboxChanged?: () => Promise<void> | void;
}> = ({user, school, onSchoolUpdated, onOutboxChanged}) => {
  const [tab, setTab] = useState<BursaryTab>('command');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<{text: string; isError: boolean} | null>(null);

  // Core data payloads
  const [overview, setOverview] = useState<BursaryOverviewPayload | null>(null);
  const [payments, setPayments] = useState<FeePaymentRecord[]>([]);
  const [plans, setPlans] = useState<FeePaymentPlan[]>([]);
  const [waivers, setWaivers] = useState<FeeWaiverRecord[]>([]);
  const [bankLines, setBankLines] = useState<BankStatementLine[]>([]);
  const [momoTxs, setMomoTxs] = useState<MomoTransaction[]>([]);
  const [expenses, setExpenses] = useState<SchoolExpense[]>([]);
  const [recurring, setRecurring] = useState<RecurringExpenseItem[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashEntry[]>([]);
  const [requisitions, setRequisitions] = useState<ExpenseRequisition[]>([]);
  const [vendors, setVendors] = useState<ProcurementVendor[]>([]);
  const [inventory, setInventory] = useState<InventoryStockItem[]>([]);
  const [procReqs, setProcReqs] = useState<ProcurementRequisition[]>([]);
  const [compliance, setCompliance] = useState<GraComplianceTask[]>([]);
  const [comms, setComms] = useState<BursaryCommunication[]>([]);

  // AI Health override
  const [aiHealth, setAiHealth] = useState<{
    headline: string;
    paragraphs: string[];
    recommendations: string[];
  } | null>(null);
  const [aiBriefLoading, setAiBriefLoading] = useState(false);

  // Revenue forms
  const [agingBucketFilter, setAgingBucketFilter] = useState<string>('ALL');
  const [payInvoiceId, setPayInvoiceId] = useState('');
  const [payChannel, setPayChannel] = useState<FeePaymentChannel>('MTN MoMo');
  const [payAmount, setPayAmount] = useState('500');
  const [payRef, setPayRef] = useState('');
  const [payPayerName, setPayPayerName] = useState('');
  const [payReason, setPayReason] = useState('Term 1 Tuition & Fees');
  const [entryMode, setEntryMode] = useState<'payment' | 'refund'>('payment');

  // Installment plan form
  const [planInvoiceId, setPlanInvoiceId] = useState('');
  const [planName, setPlanName] = useState('2-Part Termly Installment');
  const [planCount, setPlanCount] = useState('2');
  const [planFirstDue, setPlanFirstDue] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

  // Waiver form
  const [waivInvoiceId, setWaivInvoiceId] = useState('');
  const [waivType, setWaivType] = useState<FeeWaiverType>('Scholarship');
  const [waivAmt, setWaivAmt] = useState('250');
  const [waivReason, setWaivReason] = useState('');

  // Bank & MoMo reconciliation forms
  const [bankDate, setBankDate] = useState(new Date().toISOString().slice(0, 10));
  const [bankChannel, setBankChannel] = useState<BankStatementLine['channel']>('GCB Bank');
  const [bankExtRef, setBankExtRef] = useState('');
  const [bankDesc, setBankDesc] = useState('');
  const [bankCredit, setBankCredit] = useState('1200');
  const [bankMatchTarget, setBankMatchTarget] = useState<Record<string, string>>({});
  const [momoMatchTarget, setMomoMatchTarget] = useState<Record<string, string>>({});
  const [momoIngestProvider, setMomoIngestProvider] = useState<MomoProvider>('MTN MoMo');
  const [momoIngestRef, setMomoIngestRef] = useState('');
  const [momoIngestPhone, setMomoIngestPhone] = useState('0244001122');
  const [momoIngestAmt, setMomoIngestAmt] = useState('500');

  // School Receiving Bank Account inline form (Proprietor editable, Bursar visible)
  const [editingBankAcct, setEditingBankAcct] = useState(false);
  const [schoolBankName, setSchoolBankName] = useState(school.bankName ?? '');
  const [schoolBankAccName, setSchoolBankAccName] = useState(school.bankAccountName ?? '');
  const [schoolBankAccNo, setSchoolBankAccNo] = useState(school.bankAccountNumber ?? '');
  const [schoolBankBranch, setSchoolBankBranch] = useState(school.bankBranch ?? '');
  const [savingBankAcct, setSavingBankAcct] = useState(false);

  // Expenditure + OCR + Requisition + Recurring + Petty Cash forms
  const [expDate, setExpDate] = useState(new Date().toISOString().slice(0, 10));
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('Supplies');
  const [expVendor, setExpVendor] = useState('');
  const [expDesc, setExpDesc] = useState('');
  const [expAmt, setExpAmt] = useState('');
  const [expMethod, setExpMethod] = useState<SchoolExpense['paymentMethod']>('MTN MoMo');
  const [expRef, setExpRef] = useState('');
  const [ocrText, setOcrText] = useState('');
  const [ocrLoading, setOcrLoading] = useState(false);

  const [reqDept, setReqDept] = useState('Science & STEM Dept');
  const [reqCat, setReqCat] = useState<ExpenseCategory>('Learning Materials');
  const [reqVendor, setReqVendor] = useState('');
  const [reqDesc, setReqDesc] = useState('');
  const [reqAmt, setReqAmt] = useState('');
  const [reqUrgency, setReqUrgency] = useState<'normal' | 'urgent'>('normal');

  const [recTitle, setRecTitle] = useState('');
  const [recCat, setRecCat] = useState<ExpenseCategory>('Utilities');
  const [recVendor, setRecVendor] = useState('');
  const [recAmt, setRecAmt] = useState('');
  const [recFreq, setRecFreq] = useState<RecurringExpenseItem['frequency']>('Monthly');
  const [recDue, setRecDue] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));

  const [pcType, setPcType] = useState<'disbursement' | 'top_up'>('disbursement');
  const [pcPayee, setPcPayee] = useState('');
  const [pcCat, setPcCat] = useState('Supplies');
  const [pcDesc, setPcDesc] = useState('');
  const [pcAmt, setPcAmt] = useState('');
  const [pcRef, setPcRef] = useState('');

  const showNotice = useCallback((text: string, isError = false) => {
    setNotice({text, isError});
  }, []);

  const handleSaveSchoolBankAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingBankAcct(true);
    try {
      const {data} = await apiJson<School>('/api/school', {
        method: 'PUT',
        body: {
          bankName: schoolBankName,
          bankAccountName: schoolBankAccName,
          bankAccountNumber: schoolBankAccNo,
          bankBranch: schoolBankBranch,
        },
      });
      onSchoolUpdated?.(data);
      setEditingBankAcct(false);
      showNotice(`Updated ${data.name} receiving bank account (${data.bankName} · ${data.bankAccountNumber}).`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to update school bank account', true);
    } finally {
      setSavingBankAcct(false);
    }
  };

  const loadAll = useCallback(async () => {
    setRefreshing(true);
    try {
      const [
        ovRes,
        payRes,
        planRes,
        waivRes,
        bankRes,
        momoRes,
        expRes,
        recRes,
        pcRes,
        reqRes,
        vndRes,
        invRes,
        prRes,
        compRes,
        commRes,
      ] = await Promise.all([
        apiJson<BursaryOverviewPayload>('/api/bursary/overview', {schoolId: school.id, cacheKey: 'bursary_overview'}),
        apiJson<FeePaymentRecord[]>('/api/bursary/payments', {schoolId: school.id, cacheKey: 'bursary_payments'}),
        apiJson<FeePaymentPlan[]>('/api/bursary/payment-plans', {schoolId: school.id, cacheKey: 'bursary_plans'}),
        apiJson<FeeWaiverRecord[]>('/api/bursary/waivers', {schoolId: school.id, cacheKey: 'bursary_waivers'}),
        apiJson<BankStatementLine[]>('/api/bursary/bank-reconciliation', {schoolId: school.id, cacheKey: 'bursary_bank'}),
        apiJson<MomoTransaction[]>('/api/momo/transactions', {schoolId: school.id, cacheKey: 'momo_tx'}),
        apiJson<SchoolExpense[]>('/api/owner/expenses', {schoolId: school.id, cacheKey: 'bursary_expenses'}),
        apiJson<RecurringExpenseItem[]>('/api/bursary/recurring-expenses', {schoolId: school.id, cacheKey: 'bursary_rec'}),
        apiJson<PettyCashEntry[]>('/api/bursary/petty-cash', {schoolId: school.id, cacheKey: 'bursary_pc'}),
        apiJson<ExpenseRequisition[]>('/api/bursary/requisitions', {schoolId: school.id, cacheKey: 'bursary_req'}),
        apiJson<ProcurementVendor[]>('/api/bursary/vendors', {schoolId: school.id, cacheKey: 'bursary_vnd'}),
        apiJson<InventoryStockItem[]>('/api/bursary/inventory', {schoolId: school.id, cacheKey: 'bursary_inv'}),
        apiJson<ProcurementRequisition[]>('/api/bursary/procurement', {schoolId: school.id, cacheKey: 'bursary_pr'}),
        apiJson<GraComplianceTask[]>('/api/bursary/compliance', {schoolId: school.id, cacheKey: 'bursary_comp'}),
        apiJson<BursaryCommunication[]>('/api/bursary/communications', {schoolId: school.id, cacheKey: 'bursary_comms'}),
      ]);
      setOverview(ovRes.data);
      setPayments(payRes.data);
      setPlans(planRes.data);
      setWaivers(waivRes.data);
      setBankLines(bankRes.data);
      setMomoTxs(momoRes.data);
      setExpenses(expRes.data);
      setRecurring(recRes.data);
      setPettyCash(pcRes.data);
      setRequisitions(reqRes.data);
      setVendors(vndRes.data);
      setInventory(invRes.data);
      setProcReqs(prRes.data);
      setCompliance(compRes.data);
      setComms(commRes.data);

      const firstOpenInvoice = ovRes.data.revenue.agingRows.find((r) => r.balanceGhs > 0);
      if (firstOpenInvoice) {
        setPayInvoiceId((prev) => prev || firstOpenInvoice.invoiceId);
        setPlanInvoiceId((prev) => prev || firstOpenInvoice.invoiceId);
        setWaivInvoiceId((prev) => prev || firstOpenInvoice.invoiceId);
      } else if (ovRes.data.revenue.agingRows[0]) {
        setPayInvoiceId((prev) => prev || ovRes.data.revenue.agingRows[0].invoiceId);
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to load Accounts / Bursary ledger', true);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [school.id, showNotice]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const canWrite = isProprietorRole(user.role) || user.role === 'bursar' || user.role === 'school_admin';
  const isProprietor = isProprietorRole(user.role);

  const filteredAgingRows = useMemo(() => {
    if (!overview) return [];
    if (agingBucketFilter === 'ALL') return overview.revenue.agingRows;
    return overview.revenue.agingRows.filter((r) => r.bucket === agingBucketFilter);
  }, [overview, agingBucketFilter]);

  // Actions
  const handleRecordPaymentOrRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payInvoiceId) return;
    const ref = payRef.trim() || `${payChannel.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-5)}`;
    const endpoint = entryMode === 'payment' ? '/api/bursary/payments' : '/api/bursary/refunds';
    try {
      const {queuedOffline} = await apiJson(endpoint, {
        method: 'POST',
        schoolId: school.id,
        idempotencyKey: `bursary-${entryMode}-${payInvoiceId}-${ref}-${payAmount}`,
        offlineLabel: `${entryMode === 'payment' ? 'Fee payment' : 'Refund'} GHS ${payAmount} (${payChannel})`,
        body: {
          invoiceId: payInvoiceId,
          channel: payChannel,
          amountGhs: Number(payAmount),
          referenceCode: ref,
          payerName: payPayerName,
          reason: payReason,
        },
      });
      if (queuedOffline) {
        await onOutboxChanged?.();
        showNotice('Saved offline to sync queue — will reconcile automatically once internet returns.');
      } else {
        setPayRef('');
        await loadAll();
        showNotice(
          entryMode === 'payment'
            ? `Payment GHS ${Number(payAmount).toFixed(2)} recorded (${payChannel}) with automated receipt.`
            : `Refund GHS ${Number(payAmount).toFixed(2)} processed and ledger updated.`,
        );
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to record fee transaction', true);
    }
  };

  const handleSendSingleParentReminder = async (studentId: string, guardianName: string, studentName: string, bal: number, momoRef: string) => {
    try {
      await apiJson('/api/bursary/communications', {
        method: 'POST',
        schoolId: school.id,
        body: {
          channelType: 'parent_fee_reminder',
          targetId: studentId,
          targetName: `${guardianName} (Parent of ${studentName})`,
          subject: `Fee Arrears Notice · ${studentName}`,
          message: `Outstanding Term 1 balance of GHS ${bal.toFixed(2)}. Please settle via MoMo Ref ${momoRef} or contact Bursar office.`,
          deliveryChannel: 'Parent Hub + SMS',
          amountGhs: bal,
        },
      });
      await loadAll();
      showNotice(`Fee reminder pushed to Parent Hub for ${studentName}.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to send fee reminder', true);
    }
  };

  const handleCreatePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/payment-plans', {
        method: 'POST',
        schoolId: school.id,
        body: {
          invoiceId: planInvoiceId,
          planName,
          installmentCount: Number(planCount),
          firstDueDate: planFirstDue,
          intervalDays: 30,
        },
      });
      await loadAll();
      showNotice('Installment payment plan created.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to create installment plan', true);
    }
  };

  const handlePayInstallment = async (planId: string, installmentNo: number) => {
    try {
      await apiJson(`/api/bursary/payment-plans/${planId}/pay-installment`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {
          installmentNo,
          channel: 'MTN MoMo',
          referenceCode: `INST-${Date.now().toString().slice(-6)}`,
        },
      });
      await loadAll();
      showNotice(`Installment #${installmentNo} collected & receipt issued.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to record installment payment', true);
    }
  };

  const handleGrantWaiver = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/waivers', {
        method: 'POST',
        schoolId: school.id,
        body: {
          invoiceId: waivInvoiceId,
          waiverType: waivType,
          amountGhs: Number(waivAmt),
          reason: waivReason,
        },
      });
      setWaivReason('');
      await loadAll();
      showNotice(`${waivType} (GHS ${Number(waivAmt).toFixed(2)}) applied to student invoice.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to apply waiver', true);
    }
  };

  const handleRevokeWaiver = async (id: string) => {
    try {
      await apiJson(`/api/bursary/waivers/${id}/revoke`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {},
      });
      await loadAll();
      showNotice('Waiver revoked and invoice balance restored.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to revoke waiver', true);
    }
  };

  const handleImportBankLine = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const {data} = await apiJson<BankStatementLine>('/api/bursary/bank-reconciliation/import', {
        method: 'POST',
        schoolId: school.id,
        body: {
          statementDate: bankDate,
          channel: bankChannel,
          externalRef: bankExtRef,
          description: bankDesc,
          creditGhs: Number(bankCredit),
          debitGhs: 0,
        },
      });
      setBankExtRef('');
      setBankDesc('');
      await loadAll();
      showNotice(
        data.matchStatus === 'matched'
          ? `Statement line ${data.externalRef} auto-matched to recorded receipt!`
          : `Imported statement line ${data.externalRef} for manual matching.`,
      );
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to import statement line', true);
    }
  };

  const handleMatchBankLine = async (lineId: string) => {
    const paymentId = bankMatchTarget[lineId];
    if (!paymentId) return;
    try {
      await apiJson(`/api/bursary/bank-reconciliation/${lineId}/match`, {
        method: 'POST',
        schoolId: school.id,
        body: {paymentId},
      });
      await loadAll();
      showNotice('Bank / MoMo statement line matched and marked verified.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to match statement line', true);
    }
  };

  const handleIngestMomo = async (e: React.FormEvent) => {
    e.preventDefault();
    const txId = `${momoIngestProvider.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-7)}`;
    try {
      await apiJson('/api/momo/reconcile', {
        method: 'POST',
        schoolId: school.id,
        idempotencyKey: `momo-${txId}`,
        body: {
          provider: momoIngestProvider,
          externalTxId: txId,
          momoRef: momoIngestRef,
          payerPhone: momoIngestPhone,
          amountGhs: Number(momoIngestAmt),
        },
      });
      setMomoIngestRef('');
      await loadAll();
      showNotice(`Processed ${momoIngestProvider} alert ${txId}.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to ingest MoMo alert', true);
    }
  };

  const handleMatchMomoSuspense = async (txId: string) => {
    const studentId = momoMatchTarget[txId];
    if (!studentId) return;
    try {
      await apiJson(`/api/momo/transactions/${txId}/match`, {
        method: 'POST',
        schoolId: school.id,
        body: {studentId},
      });
      await loadAll();
      showNotice('MoMo suspense transaction linked to student invoice.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to match MoMo transaction', true);
    }
  };

  const handleReceiptOcrImage = async (file: File) => {
    setOcrLoading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error('Failed to read image'));
        reader.readAsDataURL(file);
      });
      const {data} = await apiJson<ReceiptOcrResult>('/api/bursary/receipt-ocr', {
        method: 'POST',
        schoolId: school.id,
        body: {imageDataUrl: dataUrl, receiptText: ocrText},
      });
      setExpVendor(data.vendor);
      setExpDate(data.expenseDate);
      setExpAmt(String(data.amountGhs));
      setExpCategory(data.category);
      setExpMethod(data.paymentMethod);
      setExpRef(data.referenceCode);
      setExpDesc(data.description);
      showNotice(`Receipt OCR populated fields: ${data.vendor} (${formatGhs(data.amountGhs)})`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Receipt OCR scan failed', true);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleReceiptOcrText = async () => {
    if (!ocrText.trim()) return;
    setOcrLoading(true);
    try {
      const {data} = await apiJson<ReceiptOcrResult>('/api/bursary/receipt-ocr', {
        method: 'POST',
        schoolId: school.id,
        body: {receiptText: ocrText},
      });
      setExpVendor(data.vendor);
      setExpDate(data.expenseDate);
      setExpAmt(String(data.amountGhs));
      setExpCategory(data.category);
      setExpMethod(data.paymentMethod);
      setExpRef(data.referenceCode);
      setExpDesc(data.description);
      showNotice(`Receipt OCR extracted ${data.vendor} (${formatGhs(data.amountGhs)}). Review and save.`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Receipt OCR failed', true);
    } finally {
      setOcrLoading(false);
    }
  };

  const handleRecordExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const {queuedOffline} = await apiJson('/api/owner/expenses', {
        method: 'POST',
        schoolId: school.id,
        offlineLabel: `Expense: ${expVendor} (${formatGhs(Number(expAmt))})`,
        body: {
          expenseDate: expDate,
          category: expCategory,
          vendor: expVendor,
          description: expDesc,
          amountGhs: Number(expAmt),
          paymentMethod: expMethod,
          referenceCode: expRef,
          status: 'paid',
        },
      });
      if (queuedOffline) {
        await onOutboxChanged?.();
        showNotice('Expense saved to offline queue — syncs automatically on reconnect.');
      } else {
        setExpVendor('');
        setExpDesc('');
        setExpAmt('');
        setExpRef('');
        await loadAll();
        showNotice('Operating expense recorded and anomaly-checked.');
      }
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to record expense', true);
    }
  };

  const handleCreateRequisition = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/requisitions', {
        method: 'POST',
        schoolId: school.id,
        body: {
          department: reqDept,
          category: reqCat,
          vendor: reqVendor,
          description: reqDesc,
          amountGhs: Number(reqAmt),
          urgency: reqUrgency,
        },
      });
      setReqVendor('');
      setReqDesc('');
      setReqAmt('');
      await loadAll();
      showNotice('Expense requisition submitted into approval chain.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to create requisition', true);
    }
  };

  const handleRequisitionAction = async (id: string, action: 'bursar_approve' | 'proprietor_approve' | 'disburse' | 'reject') => {
    try {
      await apiJson(`/api/bursary/requisitions/${id}/action`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {action},
      });
      await loadAll();
      showNotice(`Requisition updated (${action.replace('_', ' ')}).`);
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Requisition action denied', true);
    }
  };

  const handleCreateRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/recurring-expenses', {
        method: 'POST',
        schoolId: school.id,
        body: {
          title: recTitle,
          category: recCat,
          vendor: recVendor,
          amountGhs: Number(recAmt),
          frequency: recFreq,
          paymentMethod: 'Bank Transfer',
          nextDueDate: recDue,
        },
      });
      setRecTitle('');
      setRecVendor('');
      setRecAmt('');
      await loadAll();
      showNotice('Recurring expense schedule saved.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Failed to save recurring expense', true);
    }
  };

  const handlePostRecurring = async (id: string) => {
    try {
      await apiJson(`/api/bursary/recurring-expenses/${id}/post`, {
        method: 'POST',
        schoolId: school.id,
        body: {},
      });
      await loadAll();
      showNotice('Recurring expense posted to ledger & next due date advanced.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Unable to post recurring expense', true);
    }
  };

  const handleCreatePettyCash = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/petty-cash', {
        method: 'POST',
        schoolId: school.id,
        body: {
          entryDate: new Date().toISOString().slice(0, 10),
          entryType: pcType,
          payee: pcPayee,
          category: pcCat,
          description: pcDesc,
          amountGhs: Number(pcAmt),
          receiptRef: pcRef,
        },
      });
      setPcPayee('');
      setPcDesc('');
      setPcAmt('');
      setPcRef('');
      await loadAll();
      showNotice('Petty cash voucher logged.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'Petty cash entry failed', true);
    }
  };

  const handleRefreshAiHealth = async () => {
    setAiBriefLoading(true);
    try {
      const {data} = await apiJson<{headline: string; paragraphs: string[]; recommendations: string[]}>(
        '/api/bursary/ai-health-summary',
        {method: 'POST', schoolId: school.id, body: {}},
      );
      setAiHealth(data);
      showNotice('Gemini AI financial brief updated from live SQLite balances.');
    } catch (err) {
      showNotice(err instanceof Error ? err.message : 'AI financial health refresh failed', true);
    } finally {
      setAiBriefLoading(false);
    }
  };

  if (loading || !overview) {
    return (
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8 text-center text-sm text-slate-600 dark:text-slate-300">
        Loading Accounts & Bursary Hub ledgers…
      </div>
    );
  }

  const displayedHealth = aiHealth ?? overview.healthSummary;
  const forecastMax = Math.max(
    1,
    ...overview.cashFlowForecast.flatMap((f) => [f.projectedInflowGhs, f.projectedOutflowGhs]),
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {school.name} · {school.activeTerm} ({school.academicYear}) · MoMo {school.momoMerchantCode}
            {school.bankAccountNumber ? ` · ${school.bankName} (${school.bankAccountNumber})` : ''}
          </div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white mt-0.5">
            Accounts & Bursary Command Hub
          </h1>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            24/7 revenue collection, aging, bank/MoMo recon, multi-level requisitions, budgeting, procurement, statutory payroll & GRA compliance.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('revenue')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" /> Record Fee
          </button>
          <button
            type="button"
            onClick={() => setTab('expenditure')}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-800 dark:text-slate-200 px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <Camera className="w-3.5 h-3.5" /> OCR Expense
          </button>
          <button
            type="button"
            onClick={loadAll}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} /> Refresh
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs font-medium flex items-center justify-between gap-3 ${
            notice.isError
              ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-200'
              : 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
          }`}
        >
          <span>{notice.text}</span>
          <button type="button" onClick={() => setNotice(null)} className="text-xs underline shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* Primary Workflow Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          {id: 'command', label: 'Command & AI Brief', icon: Sparkles},
          {id: 'revenue', label: 'Revenue & Aging', icon: Coins},
          {
            id: 'reconciliation',
            label: `Bank & MoMo Recon (${overview.revenue.unmatchedBankCount + overview.revenue.unmatchedMomoCount})`,
            icon: Landmark,
          },
          {
            id: 'expenditure',
            label: `Expenditure & Petty Cash (${overview.expenditure.pendingRequisitionsCount})`,
            icon: Receipt,
          },
          {id: 'budgets', label: 'Budgets & Variance', icon: PiggyBank},
          {id: 'procurement', label: `Procurement & Stock (${overview.expenditure.lowStockCount})`, icon: Package},
          {id: 'payroll', label: 'Payroll & Statutory', icon: Wallet},
          {id: 'reports', label: 'Reports, GRA & Comms', icon: Scale},
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as BursaryTab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                tab === item.id
                  ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMMAND & AI BRIEF */}
      {tab === 'command' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Fees Collected ({overview.revenue.collectionRatePct}%)</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatGhs(overview.revenue.totalCollectedGhs)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                of {formatGhs(overview.revenue.totalBilledGhs)} billed
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Outstanding Receivables</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400">
                {formatGhs(overview.revenue.totalOutstandingGhs)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {formatGhs(overview.revenue.agingSummary.days61to90Ghs + overview.revenue.agingSummary.days90PlusGhs)} aged 61+ days
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">OpEx & Disbursed Payroll</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatGhs(overview.expenditure.totalExpensesGhs + overview.expenditure.totalPayrollPaidGhs)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                OpEx {formatGhs(overview.expenditure.totalExpensesGhs)} · Payroll {formatGhs(overview.expenditure.totalPayrollPaidGhs)}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Petty Cash Float & Queue</div>
              <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                {formatGhs(overview.expenditure.pettyCashBalanceGhs)}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {overview.notifications.length} live action alerts
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Plain-language financial health summary */}
            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                    Plain-Language Financial Health Summary
                  </div>
                  <h2 className="text-lg font-bold text-slate-900 dark:text-white mt-0.5">{displayedHealth.headline}</h2>
                </div>
                <button
                  type="button"
                  onClick={handleRefreshAiHealth}
                  disabled={aiBriefLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" /> {aiBriefLoading ? 'Analyzing…' : 'AI Executive Brief'}
                </button>
              </div>
              <div className="space-y-2 text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                {displayedHealth.paragraphs.map((p, idx) => (
                  <p key={idx}>{p}</p>
                ))}
              </div>
              <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">Recommended Next Actions</div>
                <ul className="space-y-1.5 text-xs text-slate-700 dark:text-slate-300">
                  {displayedHealth.recommendations.map((rec, idx) => (
                    <li key={idx} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                      <span>{rec}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            {/* 24/7 Approval Notifications */}
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Bell className="w-4 h-4 text-amber-600" /> 24/7 Approval & Alert Queue
                </h3>
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">{overview.notifications.length}</span>
              </div>
              <div className="space-y-2.5 max-h-[300px] overflow-y-auto">
                {overview.notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (n.targetTab === 'compliance' || n.targetTab === 'comms') setTab('reports');
                      else setTab(n.targetTab as BursaryTab);
                    }}
                    className="w-full text-left rounded-lg border border-slate-200 dark:border-slate-800 p-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase ${
                          n.priority === 'critical'
                            ? 'text-red-600 dark:text-red-400'
                            : n.priority === 'warning'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {n.category} · {n.priority}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-white mt-0.5">{n.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{n.detail}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Predictive 3-Month Cash Flow Forecast & Expense Anomaly Detection */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-emerald-600" /> 3-Month Predictive Cash Flow Forecast
                </h3>
                <span className="text-xs text-slate-500 dark:text-slate-400">Inflows vs Payroll + OpEx</span>
              </div>
              <div className="space-y-3">
                {overview.cashFlowForecast.map((f) => (
                  <div key={f.monthLabel} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-slate-900 dark:text-white">{f.monthLabel}</span>
                      <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        End Cash: <strong>{formatGhs(f.projectedEndingCashGhs)}</strong>
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-emerald-600 rounded-full"
                            style={{width: `${Math.min(100, Math.round((f.projectedInflowGhs / forecastMax) * 100))}%`}}
                          />
                        </div>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          Inflow {formatGhs(f.projectedInflowGhs)}
                        </span>
                      </div>
                      <div>
                        <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className="h-full bg-amber-500 rounded-full"
                            style={{width: `${Math.min(100, Math.round((f.projectedOutflowGhs / forecastMax) * 100))}%`}}
                          />
                        </div>
                        <span className="font-mono text-amber-700 dark:text-amber-400">
                          Outflow {formatGhs(f.projectedOutflowGhs)}
                        </span>
                      </div>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.confidenceNote}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <AlertTriangle className="w-4 h-4 text-amber-600" /> Automatic Expense Anomaly Detection
              </h3>
              {overview.anomalies.length === 0 ? (
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50 dark:bg-emerald-950/30 p-4 text-xs text-emerald-800 dark:text-emerald-200">
                  No unusual spikes or same-day duplicate vendor payments detected in the current expense ledger.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {overview.anomalies.map((a) => (
                    <div
                      key={a.expenseId}
                      className="rounded-lg border border-amber-200 dark:border-amber-800/60 bg-amber-50/60 dark:bg-amber-950/20 p-3 text-xs"
                    >
                      <div className="flex items-center justify-between font-semibold text-slate-900 dark:text-white">
                        <span>{a.vendor} · {a.category}</span>
                        <span className="font-mono tabular-nums text-red-700 dark:text-red-400">{formatGhs(a.amountGhs)}</span>
                      </div>
                      <div className="text-slate-600 dark:text-slate-300 mt-1">{a.reason} ({a.expenseDate})</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: REVENUE, AGING, RECEIPTS, INSTALLMENTS, WAIVERS & REFUNDS */}
      {tab === 'revenue' && (
        <div className="space-y-6">
          {/* Channel breakdown + Aging Summary Strip */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">Collections by Channel</div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                {overview.revenue.byChannel.map((ch) => (
                  <div key={ch.channel} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5">
                    <div className="text-slate-500 dark:text-slate-400">{ch.channel}</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(ch.totalGhs)}</div>
                    <div className="text-[11px] text-slate-400">{ch.count} receipt(s)</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">Receivables Aging Buckets</div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                {[
                  {label: 'Current', val: overview.revenue.agingSummary.currentGhs},
                  {label: '1-30 Days', val: overview.revenue.agingSummary.days1to30Ghs},
                  {label: '31-60 Days', val: overview.revenue.agingSummary.days31to60Ghs},
                  {label: '61-90 Days', val: overview.revenue.agingSummary.days61to90Ghs},
                  {label: '90+ Days', val: overview.revenue.agingSummary.days90PlusGhs},
                ].map((b) => (
                  <button
                    key={b.label}
                    type="button"
                    onClick={() => setAgingBucketFilter(agingBucketFilter === b.label ? 'ALL' : b.label)}
                    className={`text-left rounded-lg border p-2 transition-colors ${
                      agingBucketFilter === b.label
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{b.label}</div>
                    <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">{formatGhs(b.val)}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Payment / Refund Entry + Outstanding Aging Tracker */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleRecordPaymentOrRefund}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {entryMode === 'payment' ? 'Record Fee Payment' : 'Process Fee Refund'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEntryMode(entryMode === 'payment' ? 'refund' : 'payment')}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-indigo-600 dark:text-indigo-400 whitespace-nowrap shrink-0"
                >
                  <Undo2 className="w-3.5 h-3.5" /> {entryMode === 'payment' ? 'Switch to Refund' : 'Back to Payment'}
                </button>
              </div>

              <select
                value={payInvoiceId}
                onChange={(e) => setPayInvoiceId(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                {overview.revenue.agingRows.map((r) => (
                  <option key={r.invoiceId} value={r.invoiceId}>
                    {r.studentName} ({r.className}) · Bal {formatGhs(r.balanceGhs)}
                  </option>
                ))}
              </select>

              <div className="grid grid-cols-2 gap-3">
                <select
                  value={payChannel}
                  onChange={(e) => setPayChannel(e.target.value as FeePaymentChannel)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  {CHANNELS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={payAmount}
                  onChange={(e) => setPayAmount(e.target.value)}
                  placeholder="Amount GHS"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>

              {payChannel === 'Bank Transfer' && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                  {school.bankAccountNumber ? (
                    <>
                      Receiving Account: <span className="font-semibold text-slate-900 dark:text-white">{school.bankName}</span> ·{' '}
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{school.bankAccountNumber}</span>
                    </>
                  ) : (
                    'Set your school bank account in Bank & MoMo Recon or School Profile to display receiving details.'
                  )}
                </div>
              )}

              <input
                value={payRef}
                onChange={(e) => setPayRef(e.target.value)}
                placeholder="Channel Ref / Receipt Note (auto if blank)"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
              />
              <input
                value={payPayerName}
                onChange={(e) => setPayPayerName(e.target.value)}
                placeholder="Payer / Guardian Name"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <input
                value={payReason}
                onChange={(e) => setPayReason(e.target.value)}
                placeholder={entryMode === 'refund' ? 'Refund reason (required)' : 'Payment description'}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />

              <button
                type="submit"
                disabled={!canWrite}
                className={`w-full rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                  entryMode === 'payment' ? 'bg-emerald-600 hover:bg-emerald-700' : 'bg-red-600 hover:bg-red-700'
                }`}
              >
                {entryMode === 'payment' ? 'Record Payment & Generate Receipt' : 'Process Refund'}
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  Outstanding Balance & Aging Tracker
                </h3>
                {agingBucketFilter !== 'ALL' && (
                  <button
                    type="button"
                    onClick={() => setAgingBucketFilter('ALL')}
                    className="text-xs font-semibold text-indigo-600 dark:text-indigo-400"
                  >
                    Clear Filter ({agingBucketFilter})
                  </button>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 pr-3">Student & Guardian</th>
                      <th className="py-2 pr-3">Aging Bucket</th>
                      <th className="py-2 pr-3 text-right">Billed / Paid</th>
                      <th className="py-2 pr-3 text-right">Balance</th>
                      <th className="py-2 text-right">Parent Hub</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {filteredAgingRows.map((r) => (
                      <tr key={r.invoiceId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-slate-900 dark:text-white">{r.studentName}</div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {r.className} · {r.guardianName} ({r.guardianPhone})
                          </div>
                        </td>
                        <td className="py-2.5 pr-3">
                          <span
                            className={`font-mono text-[11px] font-semibold ${
                              r.daysOverdue > 60
                                ? 'text-red-600 dark:text-red-400'
                                : r.daysOverdue > 0
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {r.bucket} ({r.daysOverdue}d)
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                          {formatGhs(r.amountDueGhs)} / {formatGhs(r.amountPaidGhs)}
                        </td>
                        <td className="py-2.5 pr-3 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                          {formatGhs(r.balanceGhs)}
                        </td>
                        <td className="py-2.5 text-right">
                          {r.balanceGhs > 0 ? (
                            <button
                              type="button"
                              onClick={() => handleSendSingleParentReminder(r.studentId, r.guardianName, r.studentName, r.balanceGhs, r.momoRef)}
                              className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                            >
                              Send Reminder
                            </button>
                          ) : (
                            <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold">Cleared</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Payment Plans & Scholarships / Waivers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <CalendarClock className="w-4 h-4 text-indigo-600" /> Payment Plans & Installments
              </h3>
              <form onSubmit={handleCreatePlan} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={planInvoiceId}
                  onChange={(e) => setPlanInvoiceId(e.target.value)}
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  {overview.revenue.agingRows
                    .filter((r) => r.balanceGhs > 0)
                    .map((r) => (
                      <option key={r.invoiceId} value={r.invoiceId}>
                        {r.studentName} ({formatGhs(r.balanceGhs)})
                      </option>
                    ))}
                </select>
                <select
                  value={planCount}
                  onChange={(e) => setPlanCount(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="2">2 Splits</option>
                  <option value="3">3 Splits</option>
                  <option value="4">4 Splits</option>
                </select>
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Create Plan
                </button>
              </form>
              <div className="space-y-3">
                {plans.map((p) => (
                  <div key={p.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {p.studentName} · {p.planName}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {formatGhs(p.totalAmountGhs)} · {p.status.toUpperCase()}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {p.installments.map((inst) => (
                        <div key={inst.installmentNo} className="flex items-center justify-between text-xs">
                          <span className="font-mono text-slate-600 dark:text-slate-300">
                            #{inst.installmentNo} · Due {inst.dueDate} · {formatGhs(inst.amountGhs)}
                          </span>
                          {inst.status === 'paid' ? (
                            <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Paid</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => handlePayInstallment(p.id, inst.installmentNo)}
                              className="rounded bg-emerald-600 text-white px-2 py-0.5 text-[11px] font-semibold"
                            >
                              Collect
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Scholarships, Bursaries & Waivers</h3>
              <form onSubmit={handleGrantWaiver} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={waivInvoiceId}
                  onChange={(e) => setWaivInvoiceId(e.target.value)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  {overview.revenue.agingRows.map((r) => (
                    <option key={r.invoiceId} value={r.invoiceId}>
                      {r.studentName} ({formatGhs(r.balanceGhs)})
                    </option>
                  ))}
                </select>
                <select
                  value={waivType}
                  onChange={(e) => setWaivType(e.target.value as FeeWaiverType)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  {WAIVER_TYPES.map((w) => (
                    <option key={w} value={w}>
                      {w}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  value={waivAmt}
                  onChange={(e) => setWaivAmt(e.target.value)}
                  placeholder="Waiver GHS"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                />
                <div className="flex gap-2">
                  <input
                    value={waivReason}
                    onChange={(e) => setWaivReason(e.target.value)}
                    placeholder="Reason / Board minute"
                    required
                    className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <button
                    type="submit"
                    className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold shrink-0"
                  >
                    Grant
                  </button>
                </div>
              </form>
              <div className="space-y-2 max-h-[220px] overflow-y-auto">
                {waivers.map((w) => (
                  <div key={w.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {w.studentName} · {w.waiverType} ({formatGhs(w.amountGhs)})
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {w.reason} · Approved by {w.approvedBy}
                      </div>
                    </div>
                    {w.status === 'active' ? (
                      <button
                        type="button"
                        onClick={() => handleRevokeWaiver(w.id)}
                        className="text-[11px] font-semibold text-red-600 dark:text-red-400 shrink-0"
                      >
                        Revoke
                      </button>
                    ) : (
                      <span className="text-[11px] text-slate-400">Revoked</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Official Receipts Ledger */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3">
              Automated Receipts & Refunds Ledger
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Receipt #</th>
                    <th className="py-2 pr-3">Student</th>
                    <th className="py-2 pr-3">Channel & Ref</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    <th className="py-2 pr-3">Bank Recon</th>
                    <th className="py-2 text-right">PDF</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {payments.map((p) => (
                    <tr key={p.id}>
                      <td className="py-2 pr-3 font-mono font-semibold text-slate-900 dark:text-white">
                        {p.receiptNumber}
                        <div className="text-[10px] text-slate-400">{p.paidAt.slice(0, 10)}</div>
                      </td>
                      <td className="py-2 pr-3 text-slate-800 dark:text-slate-200">
                        {p.studentName} ({p.className})
                      </td>
                      <td className="py-2 pr-3 font-mono text-slate-600 dark:text-slate-300">
                        {p.channel} · {p.referenceCode}
                      </td>
                      <td
                        className={`py-2 pr-3 text-right font-mono tabular-nums font-bold ${
                          p.entryType === 'refund' ? 'text-red-600 dark:text-red-400' : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {p.entryType === 'refund' ? '-' : ''}
                        {formatGhs(p.amountGhs)}
                      </td>
                      <td className="py-2 pr-3 text-[11px]">
                        {p.bankReconciled ? (
                          <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Reconciled</span>
                        ) : (
                          <span className="text-amber-700 dark:text-amber-400">Pending Match</span>
                        )}
                      </td>
                      <td className="py-2 text-right">
                        <button
                          type="button"
                          onClick={() => downloadBursaryFeeReceiptPdf(school, p)}
                          className="inline-flex items-center gap-1 rounded border border-slate-300 dark:border-slate-700 px-2.5 py-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                        >
                          <Download className="w-3 h-3" /> Receipt
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: BANK & MOMO RECONCILIATION */}
      {tab === 'reconciliation' && (
        <div className="space-y-6">
          {/* School Receiving Bank Account Card */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Landmark className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {school.name} Receiving Bank Account &amp; MoMo Merchant
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Parents see these details in Parent Hub &amp; printed Fee Statements for direct fee settlements.
                  </p>
                </div>
              </div>
              {isProprietorRole(user.role) && (
                <button
                  type="button"
                  onClick={() => setEditingBankAcct((v) => !v)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  {editingBankAcct ? 'Cancel' : school.bankAccountNumber ? 'Edit Bank Account' : 'Configure Bank Account'}
                </button>
              )}
            </div>

            {!editingBankAcct ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Bank Name</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {school.bankName || 'Not configured'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Account Name</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {school.bankAccountName || school.name}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Account Number</div>
                  <div className="font-mono tabular-nums font-bold text-slate-900 dark:text-white mt-0.5">
                    {school.bankAccountNumber || '—'}
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                  <div className="text-slate-500 dark:text-slate-400">Branch &amp; MoMo ID</div>
                  <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                    {school.bankBranch || 'Main Branch'} · <span className="font-mono">{school.momoMerchantCode}</span>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSaveSchoolBankAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
                <input
                  type="text"
                  required
                  value={schoolBankName}
                  onChange={(e) => setSchoolBankName(e.target.value)}
                  placeholder="Bank Name (e.g. GCB Bank PLC)"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={schoolBankAccName}
                  onChange={(e) => setSchoolBankAccName(e.target.value)}
                  placeholder="Account Name"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={schoolBankAccNo}
                  onChange={(e) => setSchoolBankAccNo(e.target.value)}
                  placeholder="Account Number"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  value={schoolBankBranch}
                  onChange={(e) => setSchoolBankBranch(e.target.value)}
                  placeholder="Branch"
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  disabled={savingBankAcct}
                  className="rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  {savingBankAcct ? 'Saving...' : 'Save Bank Account'}
                </button>
              </form>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleImportBankLine}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white">Import Bank / MoMo Statement Line</h3>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="date"
                  value={bankDate}
                  onChange={(e) => setBankDate(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <select
                  value={bankChannel}
                  onChange={(e) => setBankChannel(e.target.value as BankStatementLine['channel'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                >
                  <option value="GCB Bank">GCB Bank</option>
                  <option value="Ecobank Ghana">Ecobank Ghana</option>
                  <option value="Stanbic Bank Ghana">Stanbic Bank Ghana</option>
                  <option value="Fidelity Bank Ghana">Fidelity Bank Ghana</option>
                  <option value="Consolidated Bank Ghana">Consolidated Bank Ghana</option>
                  <option value="School Bank Account">School Bank Account</option>
                  <option value="MTN MoMo">MTN MoMo</option>
                  <option value="Telecel Cash">Telecel Cash</option>
                  <option value="AT Money">AT Money</option>
                </select>
              </div>
              <input
                value={bankExtRef}
                onChange={(e) => setBankExtRef(e.target.value)}
                placeholder="Statement Reference e.g. GCB-TRF-88210"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
              />
              <input
                value={bankDesc}
                onChange={(e) => setBankDesc(e.target.value)}
                placeholder="Statement Narration"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <input
                type="number"
                step="0.01"
                value={bankCredit}
                onChange={(e) => setBankCredit(e.target.value)}
                placeholder="Credit Amount GHS"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
              />
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-xs font-semibold"
              >
                Import & Auto-Match
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3">
                Bank & Mobile Money Statement Lines
              </h3>
              <div className="space-y-2.5">
                {bankLines.map((line) => (
                  <div
                    key={line.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {line.statementDate} · {line.channel} · {line.externalRef}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{line.description}</div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                        {line.creditGhs > 0 ? `+${formatGhs(line.creditGhs)}` : `-${formatGhs(line.debitGhs)}`}
                      </span>
                      {line.matchStatus === 'matched' ? (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">Matched</span>
                      ) : (
                        <>
                          <select
                            value={bankMatchTarget[line.id] ?? ''}
                            onChange={(e) => setBankMatchTarget((prev) => ({...prev, [line.id]: e.target.value}))}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="">Link to receipt…</option>
                            {payments.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.receiptNumber} · {p.studentName} ({formatGhs(p.amountGhs)})
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleMatchBankLine(line.id)}
                            className="inline-flex items-center gap-1 rounded bg-emerald-600 text-white px-2.5 py-1 text-xs font-semibold"
                          >
                            <Link2 className="w-3 h-3" /> Match
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* MoMo Webhook & Suspense Matching */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleIngestMomo}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
            >
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Smartphone className="w-4 h-4 text-amber-600" /> Ingest MoMo Alert
              </h3>
              <select
                value={momoIngestProvider}
                onChange={(e) => setMomoIngestProvider(e.target.value as MomoProvider)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
              >
                <option value="MTN MoMo">MTN MoMo</option>
                <option value="Telecel Cash">Telecel Cash</option>
                <option value="AT Money">AT Money</option>
              </select>
              <input
                value={momoIngestRef}
                onChange={(e) => setMomoIngestRef(e.target.value)}
                placeholder="Payer Ref e.g. CDX-AKS-0104-T1"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs font-mono text-slate-900 dark:text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={momoIngestPhone}
                  onChange={(e) => setMomoIngestPhone(e.target.value)}
                  placeholder="Phone"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                />
                <input
                  type="number"
                  step="0.01"
                  value={momoIngestAmt}
                  onChange={(e) => setMomoIngestAmt(e.target.value)}
                  placeholder="Amount GHS"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-xs font-semibold"
              >
                Reconcile MoMo Alert
              </button>
            </form>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3">
                Mobile Money Feed & Suspense Resolution
              </h3>
              <div className="space-y-2.5">
                {momoTxs.map((tx) => (
                  <div key={tx.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {tx.provider} · {tx.externalTxId} · Ref: {tx.momoRef}
                      </div>
                      <div className="text-slate-700 dark:text-slate-200 mt-0.5">{tx.notes || tx.payerPhone}</div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{formatGhs(tx.amountGhs)}</span>
                      {tx.matchStatus === 'unmatched_suspense' ? (
                        <>
                          <select
                            value={momoMatchTarget[tx.id] ?? ''}
                            onChange={(e) => setMomoMatchTarget((prev) => ({...prev, [tx.id]: e.target.value}))}
                            className="rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-xs"
                          >
                            <option value="">Assign student…</option>
                            {overview.revenue.agingRows.map((r) => (
                              <option key={r.studentId} value={r.studentId}>
                                {r.studentName}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() => handleMatchMomoSuspense(tx.id)}
                            className="rounded bg-amber-600 text-white px-2.5 py-1 text-xs font-semibold"
                          >
                            Link
                          </button>
                        </>
                      ) : (
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{tx.matchStatus}</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: EXPENDITURE, AI OCR, REQUISITIONS, RECURRING & PETTY CASH */}
      {tab === 'expenditure' && (
        <div className="space-y-6">
          {/* Row 1: Quick Expense + AI Receipt OCR & Multi-Level Requisitions */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Record Expense + Receipt OCR</h3>
                <label className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1.5 text-[11px] font-semibold cursor-pointer whitespace-nowrap shrink-0">
                  <Camera className="w-3.5 h-3.5" /> {ocrLoading ? 'Scanning…' : 'Scan Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleReceiptOcrImage(f);
                    }}
                  />
                </label>
              </div>

              <div className="flex gap-2">
                <input
                  value={ocrText}
                  onChange={(e) => setOcrText(e.target.value)}
                  placeholder="Or paste receipt text / SMS alert to auto-fill…"
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                />
                <button
                  type="button"
                  onClick={handleReceiptOcrText}
                  disabled={ocrLoading}
                  className="rounded-lg border border-indigo-300 dark:border-indigo-700 px-2.5 py-1.5 text-xs font-semibold text-indigo-700 dark:text-indigo-300 shrink-0"
                >
                  Extract
                </button>
              </div>

              <form onSubmit={handleRecordExpense} className="space-y-2.5">
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="date"
                    value={expDate}
                    onChange={(e) => setExpDate(e.target.value)}
                    required
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  />
                  <select
                    value={expCategory}
                    onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <input
                  value={expVendor}
                  onChange={(e) => setExpVendor(e.target.value)}
                  placeholder="Vendor / Supplier Name"
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <input
                  value={expDesc}
                  onChange={(e) => setExpDesc(e.target.value)}
                  placeholder="Expense description"
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={expAmt}
                    onChange={(e) => setExpAmt(e.target.value)}
                    placeholder="GHS"
                    required
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                  <select
                    value={expMethod}
                    onChange={(e) => setExpMethod(e.target.value as SchoolExpense['paymentMethod'])}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 text-xs text-slate-900 dark:text-white"
                  >
                    <option value="Bank Transfer">Bank Transfer</option>
                    <option value="MTN MoMo">MTN MoMo</option>
                    <option value="Cashier Voucher">Cashier Voucher</option>
                    <option value="Cheque">Cheque</option>
                  </select>
                  <input
                    value={expRef}
                    onChange={(e) => setExpRef(e.target.value)}
                    placeholder="Ref #"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-white"
                  />
                </div>
                <button
                  type="submit"
                  className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-xs font-semibold"
                >
                  Save Operating Expense
                </button>
              </form>
            </div>

            <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">
                    Multi-Level Expense Requisition Chain
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Requisitions ≥ GHS 2,500 require Bursar review followed by Sole Proprietor final sign-off before disbursement.
                  </p>
                </div>
              </div>

              <form onSubmit={handleCreateRequisition} className="grid grid-cols-1 sm:grid-cols-6 gap-2">
                <input
                  value={reqDept}
                  onChange={(e) => setReqDept(e.target.value)}
                  placeholder="Dept"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={reqVendor}
                  onChange={(e) => setReqVendor(e.target.value)}
                  placeholder="Vendor"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={reqDesc}
                  onChange={(e) => setReqDesc(e.target.value)}
                  placeholder="Purpose"
                  required
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={reqAmt}
                  onChange={(e) => setReqAmt(e.target.value)}
                  placeholder="GHS"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Request
                </button>
              </form>

              <div className="space-y-2.5">
                {requisitions.map((r) => (
                  <div
                    key={r.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {r.voucherRef} · {r.department} · {r.requesterName}
                        {r.requiresProprietor ? ' · Proprietor Sign-Off Required' : ''}
                      </div>
                      <div className="font-semibold text-slate-900 dark:text-white mt-0.5">
                        {r.vendor} — {r.description}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{formatGhs(r.amountGhs)}</span>
                      <span className="rounded px-2 py-0.5 text-[10px] font-semibold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {r.status.replace('_', ' ')}
                      </span>
                      {r.status === 'pending_bursar' && canWrite && (
                        <button
                          type="button"
                          onClick={() => handleRequisitionAction(r.id, 'bursar_approve')}
                          className="rounded bg-indigo-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                        >
                          {r.requiresProprietor ? 'Escalate to Proprietor' : 'Approve'}
                        </button>
                      )}
                      {r.status === 'pending_proprietor' && isProprietor && (
                        <button
                          type="button"
                          onClick={() => handleRequisitionAction(r.id, 'proprietor_approve')}
                          className="rounded bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                        >
                          Proprietor Approve
                        </button>
                      )}
                      {r.status === 'approved' && canWrite && (
                        <button
                          type="button"
                          onClick={() => handleRequisitionAction(r.id, 'disburse')}
                          className="rounded bg-emerald-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                        >
                          Disburse Funds
                        </button>
                      )}
                      {(r.status === 'pending_bursar' || r.status === 'pending_proprietor') && canWrite && (
                        <button
                          type="button"
                          onClick={() => handleRequisitionAction(r.id, 'reject')}
                          className="text-[11px] text-red-600 dark:text-red-400 font-semibold"
                        >
                          Reject
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Row 2: Recurring Expenses & Petty Cash */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                Recurring Schedules (Rent, Utilities & Subscriptions)
              </h3>
              <form onSubmit={handleCreateRecurring} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  placeholder="Schedule title"
                  required
                  className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={recVendor}
                  onChange={(e) => setRecVendor(e.target.value)}
                  placeholder="Vendor"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  type="number"
                  step="0.01"
                  value={recAmt}
                  onChange={(e) => setRecAmt(e.target.value)}
                  placeholder="GHS"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono"
                />
                <select
                  value={recCat}
                  onChange={(e) => setRecCat(e.target.value as ExpenseCategory)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <select
                  value={recFreq}
                  onChange={(e) => setRecFreq(e.target.value as RecurringExpenseItem['frequency'])}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  <option value="Monthly">Monthly</option>
                  <option value="Termly">Termly</option>
                  <option value="Quarterly">Quarterly</option>
                  <option value="Annual">Annual</option>
                </select>
                <input
                  type="date"
                  value={recDue}
                  onChange={(e) => setRecDue(e.target.value)}
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <button
                  type="submit"
                  className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold"
                >
                  Schedule
                </button>
              </form>
              <div className="space-y-2">
                {recurring.map((r) => (
                  <div key={r.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-semibold text-slate-900 dark:text-white">{r.title}</div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                        {r.vendor} · {r.frequency} · Next due {r.nextDueDate}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900 dark:text-white">{formatGhs(r.amountGhs)}</span>
                      <button
                        type="button"
                        onClick={() => handlePostRecurring(r.id)}
                        className="rounded bg-indigo-600 text-white px-2.5 py-1 text-[11px] font-semibold"
                      >
                        Post Now
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Petty Cash Imprest Register</h3>
                <span className="font-mono font-bold text-sm text-emerald-700 dark:text-emerald-400">
                  Float: {formatGhs(overview.expenditure.pettyCashBalanceGhs)}
                </span>
              </div>
              <form onSubmit={handleCreatePettyCash} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <select
                  value={pcType}
                  onChange={(e) => setPcType(e.target.value as 'disbursement' | 'top_up')}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                >
                  <option value="disbursement">Disbursement (-)</option>
                  <option value="top_up">Imprest Top-Up (+)</option>
                </select>
                <input
                  value={pcPayee}
                  onChange={(e) => setPcPayee(e.target.value)}
                  placeholder="Payee"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <input
                  value={pcDesc}
                  onChange={(e) => setPcDesc(e.target.value)}
                  placeholder="Voucher reason"
                  required
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs"
                />
                <div className="flex gap-1.5">
                  <input
                    type="number"
                    step="0.01"
                    value={pcAmt}
                    onChange={(e) => setPcAmt(e.target.value)}
                    placeholder="GHS"
                    required
                    className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1.5 text-xs font-mono"
                  />
                  <button
                    type="submit"
                    className="flex-1 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-2.5 py-1.5 text-xs font-semibold"
                  >
                    Post
                  </button>
                </div>
              </form>
              <div className="space-y-1.5 max-h-[240px] overflow-y-auto">
                {pettyCash.map((pc) => (
                  <div key={pc.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 flex items-center justify-between text-xs">
                    <div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {pc.voucherNo} · {pc.entryDate} · {pc.payee}
                      </div>
                      <div className="text-slate-800 dark:text-slate-200">{pc.description}</div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className={pc.entryType === 'top_up' ? 'text-emerald-700 dark:text-emerald-400 font-bold' : 'text-red-600 dark:text-red-400 font-bold'}>
                        {pc.entryType === 'top_up' ? '+' : '-'}
                        {formatGhs(pc.amountGhs)}
                      </div>
                      <div className="text-[11px] text-slate-400">Bal {formatGhs(pc.balanceAfterGhs)}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Row 3: Operating Expense History */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-3">
              Operating Expenses & Vendor Payment History
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Category</th>
                    <th className="py-2 pr-3">Vendor</th>
                    <th className="py-2 pr-3">Description</th>
                    <th className="py-2 pr-3">Method / Ref</th>
                    <th className="py-2 text-right">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {expenses.map((e) => (
                    <tr key={e.id}>
                      <td className="py-2 pr-3 font-mono text-slate-500 dark:text-slate-400">{e.expenseDate}</td>
                      <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-white">{e.category}</td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-slate-300">{e.vendor}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-300">{e.description}</td>
                      <td className="py-2 pr-3 font-mono text-slate-500 dark:text-slate-400">
                        {e.paymentMethod} · {e.referenceCode || '-'}
                      </td>
                      <td className="py-2 text-right font-mono tabular-nums font-bold text-slate-900 dark:text-white">
                        {formatGhs(e.amountGhs)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 5: BUDGETS */}
      {tab === 'budgets' && (
        <BudgetsSection
          school={school}
          budgets={overview.budgets}
          onRefresh={loadAll}
          onNotice={showNotice}
        />
      )}

      {/* TAB 6: PROCUREMENT & STOCK */}
      {tab === 'procurement' && (
        <ProcurementSection
          user={user}
          school={school}
          vendors={vendors}
          inventory={inventory}
          requisitions={procReqs}
          onRefresh={loadAll}
          onNotice={showNotice}
        />
      )}

      {/* TAB 7: PAYROLL & STATUTORY */}
      {tab === 'payroll' && (
        <PayrollWorkflowPanel user={user} school={school} standalone onChanged={loadAll} />
      )}

      {/* TAB 8: REPORTS, GRA COMPLIANCE, AUDIT TRAIL & CROSS-HUB COMMS */}
      {tab === 'reports' && (
        <ReportsComplianceAndCommsSection
          user={user}
          school={school}
          overview={overview}
          compliance={compliance}
          communications={comms}
          vendors={vendors}
          onRefresh={loadAll}
          onNotice={showNotice}
        />
      )}
    </div>
  );
};
