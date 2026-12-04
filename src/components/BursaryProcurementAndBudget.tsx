import React, {useState} from 'react';
import {
  AlertTriangle,
  Building2,
  CheckCircle2,
  ClipboardCheck,
  Download,
  Package,
  Plus,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import {
  EXPENSE_CATEGORIES,
  type AuthUser,
  type BursaryBudgetItem,
  type ExpenseCategory,
  type InventoryStockItem,
  type ProcurementRequisition,
  type ProcurementVendor,
  type School,
  isProprietorRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {downloadPurchaseOrderPdf} from '../lib/pdfReportCard';

function formatGhs(amount: number): string {
  const abs = Math.abs(amount).toLocaleString('en-GH', {minimumFractionDigits: 2, maximumFractionDigits: 2});
  return amount < 0 ? `-GHS ${abs}` : `GHS ${abs}`;
}

export const BudgetsSection: React.FC<{
  school: School;
  budgets: BursaryBudgetItem[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, isError?: boolean) => void;
}> = ({school, budgets, onRefresh, onNotice}) => {
  const [department, setDepartment] = useState('Academics & Library');
  const [category, setCategory] = useState<ExpenseCategory>('Learning Materials');
  const [allocatedGhs, setAllocatedGhs] = useState('3500');
  const [requestedGhs, setRequestedGhs] = useState('3500');
  const [requestStatus, setRequestStatus] = useState<BursaryBudgetItem['requestStatus']>('allocated');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const totalAllocated = budgets.reduce((s, b) => s + b.allocatedGhs, 0);
  const totalActual = budgets.reduce((s, b) => s + b.actualSpentGhs, 0);
  const totalVariance = totalAllocated - totalActual;

  const handleSaveBudget = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await apiJson('/api/bursary/budgets', {
        method: 'PUT',
        schoolId: school.id,
        body: {
          fiscalYear: school.academicYear,
          term: school.activeTerm,
          department,
          category,
          allocatedGhs: Number(allocatedGhs) || 0,
          requestedGhs: Number(requestedGhs) || Number(allocatedGhs) || 0,
          requestStatus,
          notes,
        },
      });
      setNotes('');
      await onRefresh();
      onNotice(`Saved budget line for ${department} (${category}).`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to save budget line', true);
    } finally {
      setSaving(false);
    }
  };

  const handleApproveRequest = async (b: BursaryBudgetItem) => {
    try {
      await apiJson('/api/bursary/budgets', {
        method: 'PUT',
        schoolId: school.id,
        body: {
          fiscalYear: b.fiscalYear,
          term: b.term,
          department: b.department,
          category: b.category,
          allocatedGhs: b.requestedGhs,
          requestedGhs: b.requestedGhs,
          requestStatus: 'allocated',
          notes: `${b.notes ? `${b.notes} · ` : ''}Approved full request`,
        },
      });
      await onRefresh();
      onNotice(`Approved requested budget uplift for ${b.department} (GHS ${b.requestedGhs.toFixed(2)}).`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to approve budget request', true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Termly Budget Allocated</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatGhs(totalAllocated)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {school.activeTerm} · {school.academicYear}
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Actual Spend & Payroll</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            {formatGhs(totalActual)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {totalAllocated > 0 ? Math.round((totalActual / totalAllocated) * 100) : 0}% utilized to date
          </div>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">Remaining Variance</div>
          <div
            className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
              totalVariance >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
            }`}
          >
            {formatGhs(totalVariance)}
          </div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {totalVariance >= 0 ? 'Within approved budget envelope' : 'Over budget — review requisitions'}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
          <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4">
            Departmental Budget-vs-Actual Variance
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="py-2 pr-3 font-semibold">Department / Category</th>
                  <th className="py-2 pr-3 font-semibold text-right">Allocated</th>
                  <th className="py-2 pr-3 font-semibold text-right">Actual</th>
                  <th className="py-2 pr-3 font-semibold text-right">Variance</th>
                  <th className="py-2 pr-3 font-semibold">Utilization</th>
                  <th className="py-2 font-semibold text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {budgets.map((b) => (
                  <tr key={b.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{b.department}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {b.category} · {b.term}
                      </div>
                      {b.notes && <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{b.notes}</div>}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatGhs(b.allocatedGhs)}
                      {b.requestStatus === 'requested' && (
                        <div className="text-[10px] text-amber-700 dark:text-amber-400">
                          Req: {formatGhs(b.requestedGhs)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {formatGhs(b.actualSpentGhs)}
                    </td>
                    <td
                      className={`py-2.5 pr-3 text-right font-mono tabular-nums font-semibold ${
                        b.varianceGhs >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                      }`}
                    >
                      {formatGhs(b.varianceGhs)}
                    </td>
                    <td className="py-2.5 pr-3 min-w-[110px]">
                      <div className="flex items-center gap-2">
                        <div className="h-2 flex-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${
                              b.utilizationPct > 100
                                ? 'bg-red-600'
                                : b.utilizationPct > 85
                                  ? 'bg-amber-500'
                                  : 'bg-emerald-600'
                            }`}
                            style={{width: `${Math.min(100, b.utilizationPct)}%`}}
                          />
                        </div>
                        <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-300">
                          {b.utilizationPct}%
                        </span>
                      </div>
                    </td>
                    <td className="py-2.5 text-right">
                      {b.requestStatus === 'requested' ? (
                        <button
                          type="button"
                          onClick={() => handleApproveRequest(b)}
                          className="rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                        >
                          Approve Uplift
                        </button>
                      ) : (
                        <span className="text-[11px] text-slate-400">Allocated</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <form
          onSubmit={handleSaveBudget}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Create / Update Budget Allocation</h3>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Department</label>
            <input
              value={department}
              onChange={(e) => setDepartment(e.target.value)}
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Expense Category</label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value as ExpenseCategory)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Allocated (GHS)</label>
              <input
                type="number"
                step="0.01"
                value={allocatedGhs}
                onChange={(e) => setAllocatedGhs(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Requested (GHS)</label>
              <input
                type="number"
                step="0.01"
                value={requestedGhs}
                onChange={(e) => setRequestedGhs(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Status</label>
            <select
              value={requestStatus}
              onChange={(e) => setRequestStatus(e.target.value as BursaryBudgetItem['requestStatus'])}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              <option value="allocated">Approved Allocation</option>
              <option value="requested">Departmental Budget Request</option>
              <option value="revision_needed">Revision Needed</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Justification / Notes</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Term 1 cap & projection note"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white px-4 py-2 text-sm font-semibold"
          >
            {saving ? 'Saving...' : 'Save Budget Line'}
          </button>
        </form>
      </div>
    </div>
  );
};

export const ProcurementSection: React.FC<{
  user: AuthUser;
  school: School;
  vendors: ProcurementVendor[];
  inventory: InventoryStockItem[];
  requisitions: ProcurementRequisition[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string, isError?: boolean) => void;
}> = ({user, school, vendors, inventory, requisitions, onRefresh, onNotice}) => {
  const [subTab, setSubTab] = useState<'orders' | 'inventory' | 'vendors'>('orders');
  // New PR state
  const [prDept, setPrDept] = useState('Admin & Exam Printing');
  const [prItem, setPrItem] = useState('');
  const [prCategory, setPrCategory] = useState('Supplies');
  const [prQty, setPrQty] = useState('10');
  const [prUnit, setPrUnit] = useState('Units');
  const [prEstUnit, setPrEstUnit] = useState('150');
  const [prLinkedInvId, setPrLinkedInvId] = useState<string>('');
  // Quote add state
  const [quotePrId, setQuotePrId] = useState<string>('');
  const [quoteVendorId, setQuoteVendorId] = useState<string>(vendors[0]?.id ?? '');
  const [quotePrice, setQuotePrice] = useState('145');
  const [quoteLeadDays, setQuoteLeadDays] = useState('3');
  // New Vendor state
  const [vName, setVName] = useState('');
  const [vCategory, setVCategory] = useState('Supplies');
  const [vContact, setVContact] = useState('');
  const [vPhone, setVPhone] = useState('');
  const [vTin, setVTin] = useState('');
  const [vContract, setVContract] = useState('');
  // New Inventory state
  const [invSku, setInvSku] = useState('');
  const [invName, setInvName] = useState('');
  const [invQty, setInvQty] = useState('15');
  const [invReorder, setInvReorder] = useState('8');
  const [invUnit, setInvUnit] = useState('Boxes');
  const [invCost, setInvCost] = useState('80');

  const canManage = isProprietorRole(user.role) || user.role === 'bursar' || user.role === 'school_admin';

  const handleCreatePr = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/procurement', {
        method: 'POST',
        schoolId: school.id,
        body: {
          department: prDept,
          itemName: prItem,
          category: prCategory,
          quantity: Number(prQty),
          unit: prUnit,
          estimatedUnitGhs: Number(prEstUnit),
          linkedInventoryId: prLinkedInvId || null,
        },
      });
      setPrItem('');
      setPrLinkedInvId('');
      await onRefresh();
      onNotice('Purchase requisition created.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to create PR', true);
    }
  };

  const handleQuickReorder = async (item: InventoryStockItem) => {
    const reorderQty = Math.max(10, item.reorderLevel * 2 - item.quantityOnHand);
    try {
      await apiJson('/api/bursary/procurement', {
        method: 'POST',
        schoolId: school.id,
        body: {
          department: 'Campus Store & Inventory',
          itemName: item.itemName,
          category: item.category,
          quantity: reorderQty,
          unit: item.unit,
          estimatedUnitGhs: Math.max(1, item.unitCostGhs),
          linkedInventoryId: item.id,
        },
      });
      await onRefresh();
      setSubTab('orders');
      onNotice(`Auto-triggered Purchase Requisition for ${reorderQty} ${item.unit} of ${item.itemName}.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to trigger reorder', true);
    }
  };

  const handleAddQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quotePrId || !quoteVendorId) return;
    try {
      await apiJson(`/api/bursary/procurement/${quotePrId}/quotes`, {
        method: 'POST',
        schoolId: school.id,
        body: {
          vendorId: quoteVendorId,
          unitPriceGhs: Number(quotePrice),
          leadDays: Number(quoteLeadDays),
        },
      });
      setQuotePrId('');
      await onRefresh();
      onNotice('Vendor quotation recorded for comparison.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to add quotation', true);
    }
  };

  const handleIssuePo = async (prId: string, vendorId: string) => {
    try {
      await apiJson(`/api/bursary/procurement/${prId}/approve`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {selectedVendorId: vendorId},
      });
      await onRefresh();
      onNotice('Purchase Order issued to winning supplier.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to issue PO', true);
    }
  };

  const handleConfirmGrn = async (prId: string) => {
    try {
      await apiJson(`/api/bursary/procurement/${prId}/receive`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {deliveryNotes: 'Checked count & condition at campus store.'},
      });
      await onRefresh();
      onNotice('Goods Received Note (GRN) confirmed and linked stock updated.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to record GRN', true);
    }
  };

  const handlePayVendorInvoice = async (pr: ProcurementRequisition) => {
    const invoiceNo = `VINV-${pr.prNumber.slice(-5)}`;
    try {
      await apiJson(`/api/bursary/procurement/${pr.id}/invoice-pay`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {
          vendorInvoiceNo: invoiceNo,
          vendorInvoiceAmountGhs: pr.estimatedTotalGhs,
          paymentMethod: 'Bank Transfer',
        },
      });
      await onRefresh();
      onNotice(`Vendor invoice ${invoiceNo} paid and posted to expenses ledger.`);
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to pay vendor invoice', true);
    }
  };

  const handleAddVendor = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/vendors', {
        method: 'POST',
        schoolId: school.id,
        body: {
          vendorName: vName,
          category: vCategory,
          contactPerson: vContact,
          phone: vPhone,
          tinNumber: vTin,
          contractRef: vContract,
        },
      });
      setVName('');
      setVContact('');
      setVPhone('');
      await onRefresh();
      onNotice('Approved supplier added to vendor directory.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to add vendor', true);
    }
  };

  const handleAddInventory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiJson('/api/bursary/inventory', {
        method: 'POST',
        schoolId: school.id,
        body: {
          sku: invSku,
          itemName: invName,
          category: vCategory,
          quantityOnHand: Number(invQty),
          reorderLevel: Number(invReorder),
          unit: invUnit,
          unitCostGhs: Number(invCost),
          preferredVendorId: vendors[0]?.id ?? null,
        },
      });
      setInvSku('');
      setInvName('');
      await onRefresh();
      onNotice('Inventory item added.');
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Failed to add inventory item', true);
    }
  };

  const handleAdjustStock = async (itemId: string, deltaQty: number) => {
    try {
      await apiJson(`/api/bursary/inventory/${itemId}/adjust`, {
        method: 'PATCH',
        schoolId: school.id,
        body: {deltaQty},
      });
      await onRefresh();
    } catch (err) {
      onNotice(err instanceof Error ? err.message : 'Unable to adjust stock', true);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('orders')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
            subTab === 'orders'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <ShoppingCart className="w-3.5 h-3.5" /> Requisitions, Quotes & POs ({requisitions.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('inventory')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
            subTab === 'inventory'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <Package className="w-3.5 h-3.5" /> Inventory & Low-Stock ({inventory.filter((i) => i.lowStockTriggered).length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('vendors')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold whitespace-nowrap shrink-0 ${
            subTab === 'vendors'
              ? 'bg-slate-900 dark:bg-emerald-600 text-white'
              : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
          }`}
        >
          <Building2 className="w-3.5 h-3.5" /> Vendors & Contracts ({vendors.length})
        </button>
      </div>

      {subTab === 'orders' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            {requisitions.map((pr) => {
              const vendor = vendors.find((v) => v.id === pr.selectedVendorId);
              return (
                <div
                  key={pr.id}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-mono text-slate-500 dark:text-slate-400">
                        {pr.prNumber}
                        {pr.poNumber ? ` · ${pr.poNumber}` : ''}
                        {pr.grnNumber ? ` · ${pr.grnNumber}` : ''} · {pr.department}
                      </div>
                      <h4 className="text-sm font-bold text-slate-900 dark:text-white mt-0.5">
                        {pr.itemName} ({pr.quantity} {pr.unit})
                      </h4>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatGhs(pr.vendorInvoiceAmountGhs ?? pr.estimatedTotalGhs)}
                      </div>
                      <span className="inline-block mt-0.5 rounded px-2 py-0.5 text-[10px] font-semibold uppercase bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {pr.status.replace('_', ' ')}
                      </span>
                    </div>
                  </div>

                  {/* Quotation Comparison Table */}
                  {pr.quotes.length > 0 && (
                    <div className="rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3">
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-2">
                        Quotation Comparison ({pr.quotes.length} supplier quote{pr.quotes.length > 1 ? 's' : ''})
                      </div>
                      <div className="space-y-1.5">
                        {pr.quotes.map((q) => (
                          <div
                            key={q.vendorId}
                            className="flex flex-wrap items-center justify-between gap-2 text-xs py-1 border-b last:border-b-0 border-slate-200 dark:border-slate-800"
                          >
                            <div>
                              <span className="font-semibold text-slate-900 dark:text-white">{q.vendorName}</span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {' '}
                                · {q.leadDays}d lead · {q.notes || 'Standard terms'}
                              </span>
                            </div>
                            <div className="flex items-center gap-2">
                              <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                                {formatGhs(q.totalPriceGhs)} ({formatGhs(q.unitPriceGhs)}/{pr.unit})
                              </span>
                              {pr.status === 'pending_approval' && canManage && (
                                <button
                                  type="button"
                                  onClick={() => handleIssuePo(pr.id, q.vendorId)}
                                  className="rounded bg-emerald-600 hover:bg-emerald-700 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                                >
                                  Select & Issue PO
                                </button>
                              )}
                              {q.selected && (
                                <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                                  Awarded
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Workflow Actions */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {pr.status === 'pending_approval' && canManage && (
                      <button
                        type="button"
                        onClick={() => setQuotePrId(quotePrId === pr.id ? '' : pr.id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Supplier Quote
                      </button>
                    )}
                    {pr.status === 'pending_approval' && pr.quotes.length === 0 && vendors[0] && canManage && (
                      <button
                        type="button"
                        onClick={() => handleIssuePo(pr.id, vendors[0].id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        Approve & Issue PO ({vendors[0].vendorName})
                      </button>
                    )}
                    {pr.poNumber && (
                      <button
                        type="button"
                        onClick={() => downloadPurchaseOrderPdf(school, pr, vendor)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" /> PO PDF
                      </button>
                    )}
                    {pr.status === 'po_issued' && canManage && (
                      <button
                        type="button"
                        onClick={() => handleConfirmGrn(pr.id)}
                        className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <Truck className="w-3.5 h-3.5" /> Confirm Delivery (GRN)
                      </button>
                    )}
                    {(pr.status === 'delivered' || pr.status === 'invoiced') && !pr.invoicePaid && canManage && (
                      <button
                        type="button"
                        onClick={() => handlePayVendorInvoice(pr)}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        <ClipboardCheck className="w-3.5 h-3.5" /> Settle Vendor Invoice
                      </button>
                    )}
                    {pr.invoicePaid && (
                      <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Invoice {pr.vendorInvoiceNo} Settled
                      </span>
                    )}
                  </div>

                  {quotePrId === pr.id && (
                    <form onSubmit={handleAddQuote} className="grid grid-cols-1 sm:grid-cols-4 gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                      <select
                        value={quoteVendorId}
                        onChange={(e) => setQuoteVendorId(e.target.value)}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs text-slate-900 dark:text-white"
                      >
                        {vendors.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.vendorName}
                          </option>
                        ))}
                      </select>
                      <input
                        type="number"
                        step="0.01"
                        value={quotePrice}
                        onChange={(e) => setQuotePrice(e.target.value)}
                        placeholder="Unit GHS"
                        required
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                      />
                      <input
                        type="number"
                        value={quoteLeadDays}
                        onChange={(e) => setQuoteLeadDays(e.target.value)}
                        placeholder="Lead days"
                        required
                        className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-white"
                      />
                      <button
                        type="submit"
                        className="rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-3 py-1.5 text-xs font-semibold"
                      >
                        Save Quote
                      </button>
                    </form>
                  )}
                </div>
              );
            })}
          </div>

          <form
            onSubmit={handleCreatePr}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">New Purchase Requisition</h3>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Department</label>
              <input
                value={prDept}
                onChange={(e) => setPrDept(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Item / Specification</label>
              <input
                value={prItem}
                onChange={(e) => setPrItem(e.target.value)}
                placeholder="e.g. Science Lab Titration Kits"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Quantity</label>
                <input
                  type="number"
                  value={prQty}
                  onChange={(e) => setPrQty(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Unit</label>
                <input
                  value={prUnit}
                  onChange={(e) => setPrUnit(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Est. Unit (GHS)</label>
                <input
                  type="number"
                  step="0.01"
                  value={prEstUnit}
                  onChange={(e) => setPrEstUnit(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Category</label>
                <select
                  value={prCategory}
                  onChange={(e) => setPrCategory(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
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
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">Link to Inventory (Optional)</label>
              <select
                value={prLinkedInvId}
                onChange={(e) => setPrLinkedInvId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              >
                <option value="">None (Direct expense purchase)</option>
                {inventory.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.sku} · {i.itemName}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white px-4 py-2 text-sm font-semibold"
            >
              Submit Requisition
            </button>
          </form>
        </div>
      )}

      {subTab === 'inventory' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
            <h3 className="text-base font-bold text-slate-900 dark:text-white mb-4">
              Campus Store & Consumables Stock (Auto-Reorder Linked)
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <tr>
                    <th className="py-2 pr-3">SKU / Item</th>
                    <th className="py-2 pr-3 text-right">On Hand</th>
                    <th className="py-2 pr-3 text-right">Reorder At</th>
                    <th className="py-2 pr-3 text-right">Stock Value</th>
                    <th className="py-2 text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {inventory.map((item) => (
                    <tr key={item.id}>
                      <td className="py-2.5 pr-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{item.itemName}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {item.sku} · {item.category}
                        </div>
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums">
                        <span
                          className={`font-bold ${
                            item.lowStockTriggered ? 'text-amber-700 dark:text-amber-400' : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {item.quantityOnHand} {item.unit}
                        </span>
                        {item.lowStockTriggered && (
                          <div className="inline-flex items-center gap-1 text-[10px] text-amber-700 dark:text-amber-400 ml-1.5">
                            <AlertTriangle className="w-3 h-3" /> Low
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                        {item.reorderLevel} {item.unit}
                      </td>
                      <td className="py-2.5 pr-3 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatGhs(item.quantityOnHand * item.unitCostGhs)}
                      </td>
                      <td className="py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(item.id, -1)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 text-xs font-mono"
                          >
                            -1
                          </button>
                          <button
                            type="button"
                            onClick={() => handleAdjustStock(item.id, 5)}
                            className="rounded border border-slate-300 dark:border-slate-700 px-2 py-0.5 text-xs font-mono"
                          >
                            +5
                          </button>
                          {item.lowStockTriggered && (
                            <button
                              type="button"
                              onClick={() => handleQuickReorder(item)}
                              className="rounded bg-amber-600 hover:bg-amber-700 text-white px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap shrink-0"
                            >
                              Reorder PR
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <form
            onSubmit={handleAddInventory}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Register Stock Item</h3>
            <input
              value={invSku}
              onChange={(e) => setInvSku(e.target.value)}
              placeholder="SKU e.g. SKU-LAB-04"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
            />
            <input
              value={invName}
              onChange={(e) => setInvName(e.target.value)}
              placeholder="Item Name"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="number"
                value={invQty}
                onChange={(e) => setInvQty(e.target.value)}
                placeholder="Opening Qty"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
              <input
                type="number"
                value={invReorder}
                onChange={(e) => setInvReorder(e.target.value)}
                placeholder="Reorder Level"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                value={invUnit}
                onChange={(e) => setInvUnit(e.target.value)}
                placeholder="Unit (Boxes)"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
              <input
                type="number"
                step="0.01"
                value={invCost}
                onChange={(e) => setInvCost(e.target.value)}
                placeholder="Unit GHS"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-sm font-semibold"
            >
              Add Stock SKU
            </button>
          </form>
        </div>
      )}

      {subTab === 'vendors' && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 grid grid-cols-1 sm:grid-cols-2 gap-4">
            {vendors.map((v) => (
              <div
                key={v.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-white">{v.vendorName}</h4>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {v.category} · {v.contactPerson}
                    </div>
                  </div>
                  <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {formatGhs(v.totalPaidGhs ?? 0)} paid
                  </div>
                </div>
                <div className="text-xs font-mono text-slate-600 dark:text-slate-300 space-y-0.5">
                  <div>Phone: {v.phone} · TIN: {v.tinNumber || '-'}</div>
                  <div>Terms: {v.paymentTerms} · Contract: {v.contractRef || '-'}</div>
                  {v.bankAccount && <div>Account: {v.bankAccount}</div>}
                </div>
              </div>
            ))}
          </div>

          <form
            onSubmit={handleAddVendor}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3 h-fit"
          >
            <h3 className="text-base font-bold text-slate-900 dark:text-white">Onboard Approved Supplier</h3>
            <input
              value={vName}
              onChange={(e) => setVName(e.target.value)}
              placeholder="Supplier / Company Name"
              required
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            />
            <select
              value={vCategory}
              onChange={(e) => setVCategory(e.target.value)}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <div className="grid grid-cols-2 gap-3">
              <input
                value={vContact}
                onChange={(e) => setVContact(e.target.value)}
                placeholder="Contact Person"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
              <input
                value={vPhone}
                onChange={(e) => setVPhone(e.target.value)}
                placeholder="Phone"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <input
                value={vTin}
                onChange={(e) => setVTin(e.target.value)}
                placeholder="GRA TIN #"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
              <input
                value={vContract}
                onChange={(e) => setVContract(e.target.value)}
                placeholder="Contract Ref #"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono text-slate-900 dark:text-white"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-lg bg-slate-900 dark:bg-emerald-600 text-white px-4 py-2 text-sm font-semibold"
            >
              Save Supplier
            </button>
          </form>
        </div>
      )}
    </div>
  );
};
