import React, {useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, CreditCard, Link2, Smartphone} from 'lucide-react';
import {
  type AuthUser,
  type FeeInvoice,
  type FeeStructure,
  type MomoProvider,
  type MomoTransaction,
  type School,
  isProprietorRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';

export const FeesMomoView: React.FC<{
  user: AuthUser;
  school: School;
}> = ({user, school}) => {
  const [structures, setStructures] = useState<FeeStructure[]>([]);
  const [invoices, setInvoices] = useState<FeeInvoice[]>([]);
  const [transactions, setTransactions] = useState<MomoTransaction[]>([]);
  const [tab, setTab] = useState<'invoices' | 'momo' | 'structures'>('invoices');
  const [statusMsg, setStatusMsg] = useState('');

  // MoMo payment simulator / ingestion form
  const [provider, setProvider] = useState<MomoProvider>('MTN MoMo');
  const [externalTxId, setExternalTxId] = useState('');
  const [momoRef, setMomoRef] = useState('');
  const [payerPhone, setPayerPhone] = useState('0244001122');
  const [amountGhs, setAmountGhs] = useState('500');

  // Suspense manual match selection
  const [matchTargets, setMatchTargets] = useState<Record<string, string>>({});

  const canReconcile = isProprietorRole(user.role) || user.role === 'bursar';

  const loadAll = async () => {
    const [stRes, invRes] = await Promise.all([
      apiJson<FeeStructure[]>('/api/fees/structures', {schoolId: school.id, cacheKey: 'fee_structures'}),
      apiJson<FeeInvoice[]>('/api/fees/invoices', {schoolId: school.id, cacheKey: 'fee_invoices'}),
    ]);
    setStructures(stRes.data);
    setInvoices(invRes.data);

    if (canReconcile) {
      const txRes = await apiJson<MomoTransaction[]>('/api/momo/transactions', {
        schoolId: school.id,
        cacheKey: 'momo_tx',
      });
      setTransactions(txRes.data);
    }
  };

  useEffect(() => {
    loadAll().catch(() => {});
  }, [school.id]);

  const handleIngestMomo = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    const txId = externalTxId.trim() || `${provider.slice(0, 3).toUpperCase()}-${Date.now().toString().slice(-8)}`;
    try {
      const {data} = await apiJson<{
        duplicate: boolean;
        matchStatus: string;
        invoiceStatus: string | null;
        balanceGhs: number | null;
      }>('/api/momo/reconcile', {
        method: 'POST',
        idempotencyKey: `momo-${txId}`,
        body: {
          provider,
          externalTxId: txId,
          momoRef,
          payerPhone,
          amountGhs: Number(amountGhs),
        },
      });
      if (data.duplicate) {
        setStatusMsg(`Idempotent check: Transaction ${txId} was already processed (${data.matchStatus}).`);
      } else if (data.matchStatus === 'unmatched_suspense') {
        setStatusMsg(`Recorded ${provider} payment ${txId} into Suspense (reference "${momoRef}" did not match an invoice).`);
      } else {
        setStatusMsg(
          `Reconciled ${provider} GHS ${Number(amountGhs).toFixed(2)} -> Invoice status: ${data.invoiceStatus}, Remaining balance: GHS ${data.balanceGhs?.toFixed(2)}.`,
        );
      }
      setExternalTxId('');
      await loadAll();
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'MoMo reconciliation failed');
    }
  };

  const handleManualMatch = async (txId: string) => {
    const invoiceId = matchTargets[txId] || invoices.find((i) => i.balanceGhs > 0)?.id;
    if (!invoiceId) return;
    await apiJson(`/api/momo/suspense/${txId}/match`, {
      method: 'POST',
      body: {invoiceId},
    });
    setStatusMsg('Suspense MoMo payment manually matched to pupil invoice and logged in audit trail.');
    await loadAll();
  };

  const handleUpdateStructure = async (fsItem: FeeStructure) => {
    await apiJson('/api/fees/structures', {
      method: 'PUT',
      body: {
        level: fsItem.level,
        term: fsItem.term,
        tuitionGhs: fsItem.tuitionGhs,
        ptaGhs: fsItem.ptaGhs,
        feedingGhs: fsItem.feedingGhs,
        ictLabGhs: fsItem.ictLabGhs,
      },
    });
    setStatusMsg(`Saved ${fsItem.level} ${fsItem.term} fee structure.`);
    await loadAll();
  };

  const suspenseTxs = transactions.filter((t) => t.matchStatus === 'unmatched_suspense');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Term Fees, Bank &amp; Mobile Money Reconciliation</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            MoMo ID: <span className="font-mono font-semibold text-slate-900 dark:text-white">{school.momoMerchantCode}</span>
            {school.bankAccountNumber ? (
              <>
                {' '}· Bank: <span className="font-semibold text-slate-900 dark:text-white">{school.bankName}</span>{' '}
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{school.bankAccountNumber}</span>
                {school.bankBranch ? ` (${school.bankBranch})` : ''}
              </>
            ) : (
              ' · Bank Account: Not configured'
            )}
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('invoices')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'invoices' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Pupil Invoices
          </button>
          {canReconcile && (
            <button
              type="button"
              onClick={() => setTab('momo')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
                tab === 'momo' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              MoMo Ledger {suspenseTxs.length > 0 ? `(${suspenseTxs.length})` : ''}
            </button>
          )}
          <button
            type="button"
            onClick={() => setTab('structures')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'structures' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            Fee Schedule
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {tab === 'invoices' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                  <th className="px-4 py-3">Pupil</th>
                  <th className="px-4 py-3">Unique MoMo Ref</th>
                  <th className="px-4 py-3 text-right">Due (GHS)</th>
                  <th className="px-4 py-3 text-right">Paid (GHS)</th>
                  <th className="px-4 py-3 text-right">Balance (GHS)</th>
                  <th className="px-4 py-3">Status</th>
                  {canReconcile && <th className="px-4 py-3 text-right">Quick Pay</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {invoices.map((inv) => (
                  <tr key={inv.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-slate-900 dark:text-white">{inv.studentName}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">{inv.className} · {inv.studentCode}</div>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 dark:text-white">{inv.momoRef}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{inv.amountDueGhs.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-emerald-800 dark:text-emerald-300">{inv.amountPaidGhs.toFixed(2)}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{inv.balanceGhs.toFixed(2)}</td>
                    <td className="px-4 py-3">
                      <span
                        className={`text-xs font-semibold capitalize ${
                          inv.status === 'paid' || inv.status === 'overpaid'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : inv.status === 'partial'
                              ? 'text-amber-700 dark:text-amber-400'
                              : 'text-red-700 dark:text-red-400'
                        }`}
                      >
                        {inv.status}
                      </span>
                    </td>
                    {canReconcile && (
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => {
                            setMomoRef(inv.momoRef);
                            setAmountGhs(String(Math.max(100, inv.balanceGhs)));
                            setPayerPhone(inv.guardianPhone || '0244001122');
                            setTab('momo');
                          }}
                          className="text-xs font-semibold hover:underline"
                          style={{color: 'var(--ui-accent-link)'}}
                        >
                          Record MoMo
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'momo' && canReconcile && (
        <div className="space-y-6">
          {/* Ingest / Partner Webhook & Bank Deposit Simulator */}
          <form onSubmit={handleIngestMomo} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Record / Reconcile MoMo or School Bank Transfer</h2>
              </div>
              {school.bankAccountNumber && (
                <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
                  {school.bankName} · {school.bankAccountNumber}
                </span>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-3">
              <select
                value={provider}
                onChange={(e) => setProvider(e.target.value as MomoProvider)}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[44px]"
              >
                <option value="MTN MoMo">MTN MoMo</option>
                <option value="Telecel Cash">Telecel Cash</option>
                <option value="AT Money">AT Money</option>
                <option value="Bank Transfer" disabled={!school.bankAccountNumber}>
                  Bank Transfer ({school.bankName || 'School Bank'})
                </option>
              </select>
              <input
                type="text"
                required
                value={momoRef}
                onChange={(e) => setMomoRef(e.target.value.toUpperCase())}
                placeholder={`Ref (e.g. ${invoices[0]?.momoRef ?? 'CDX-AKS-0104-T1'})`}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
              />
              <input
                type="number"
                required
                min={1}
                step="0.01"
                value={amountGhs}
                onChange={(e) => setAmountGhs(e.target.value)}
                placeholder="Amount GHS"
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
              />
              <input
                type="text"
                required
                value={payerPhone}
                onChange={(e) => setPayerPhone(e.target.value)}
                placeholder={provider === 'Bank Transfer' ? 'Depositor Contact' : 'Payer Phone'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
              />
              <input
                type="text"
                value={externalTxId}
                onChange={(e) => setExternalTxId(e.target.value)}
                placeholder={provider === 'Bank Transfer' ? 'Bank Slip / Transfer Ref' : 'Partner Tx ID (auto if blank)'}
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[44px]"
              />
            </div>
            <button
              type="submit"
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
            >
              <CreditCard className="w-4 h-4" aria-hidden="true" />
              {provider === 'Bank Transfer' ? 'Reconcile School Bank Transfer' : 'Reconcile MoMo Payment'}
            </button>
          </form>

          {/* Suspense Queue */}
          {suspenseTxs.length > 0 && (
            <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 p-5 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Unmatched MoMo Suspense Queue ({suspenseTxs.length})</span>
              </div>
              {suspenseTxs.map((tx) => (
                <div
                  key={tx.id}
                  className="bg-white dark:bg-[#0F172A] border border-amber-200 dark:border-amber-800/70 rounded-lg p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="text-xs space-y-0.5">
                    <div className="font-semibold text-slate-900 dark:text-white">
                      {tx.provider} · GHS {tx.amountGhs.toFixed(2)} · Tx {tx.externalTxId}
                    </div>
                    <div className="text-slate-600 dark:text-slate-300 font-mono">
                      Typed Ref: "{tx.momoRef}" · Payer: {tx.payerPhone}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={matchTargets[tx.id] ?? invoices.find((i) => i.balanceGhs > 0)?.id ?? ''}
                      onChange={(e) => setMatchTargets((prev) => ({...prev, [tx.id]: e.target.value}))}
                      className="rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-2 text-xs bg-white dark:bg-[#0F172A] min-h-[40px]"
                    >
                      {invoices.map((inv) => (
                        <option key={inv.id} value={inv.id}>
                          {inv.studentName} ({inv.momoRef} · Bal GHS {inv.balanceGhs.toFixed(0)})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => handleManualMatch(tx.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-3 py-2 text-xs font-semibold min-h-[40px] shrink-0"
                    >
                      <Link2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Match
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Transactions Table */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                    <th className="px-4 py-3">Partner & Tx ID</th>
                    <th className="px-4 py-3">Reference</th>
                    <th className="px-4 py-3">Pupil</th>
                    <th className="px-4 py-3 text-right">Amount (GHS)</th>
                    <th className="px-4 py-3">Match Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {transactions.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{t.provider}</div>
                        <div className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">{t.externalTxId} · {t.payerPhone}</div>
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{t.momoRef}</td>
                      <td className="px-4 py-3 text-slate-700 dark:text-slate-200">{t.matchedStudentName ?? 'Unassigned'}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">{t.amountGhs.toFixed(2)}</td>
                      <td className="px-4 py-3 text-xs font-semibold capitalize">
                        <span
                          className={
                            t.matchStatus === 'unmatched_suspense'
                              ? 'text-red-700 dark:text-red-400'
                              : t.matchStatus === 'partial'
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                          }
                        >
                          {t.matchStatus.replace('_', ' ')}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'structures' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {structures.map((fsItem) => (
            <div key={fsItem.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {fsItem.level} · {fsItem.term}
                </h3>
                <span className="font-mono font-bold text-slate-900 dark:text-white">GHS {fsItem.totalGhs.toFixed(2)}</span>
              </div>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 dark:text-slate-500 mb-1">Tuition (GHS)</label>
                  <input
                    type="number"
                    disabled={!canReconcile}
                    value={fsItem.tuitionGhs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setStructures((prev) =>
                        prev.map((x) =>
                          x.id === fsItem.id
                            ? {...x, tuitionGhs: v, totalGhs: v + x.ptaGhs + x.feedingGhs + x.ictLabGhs}
                            : x,
                        ),
                      );
                    }}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 px-2.5 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 dark:text-slate-500 mb-1">PTA Dues (GHS)</label>
                  <input
                    type="number"
                    disabled={!canReconcile}
                    value={fsItem.ptaGhs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setStructures((prev) =>
                        prev.map((x) =>
                          x.id === fsItem.id
                            ? {...x, ptaGhs: v, totalGhs: x.tuitionGhs + v + x.feedingGhs + x.ictLabGhs}
                            : x,
                        ),
                      );
                    }}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 px-2.5 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 dark:text-slate-500 mb-1">Feeding (GHS)</label>
                  <input
                    type="number"
                    disabled={!canReconcile}
                    value={fsItem.feedingGhs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setStructures((prev) =>
                        prev.map((x) =>
                          x.id === fsItem.id
                            ? {...x, feedingGhs: v, totalGhs: x.tuitionGhs + x.ptaGhs + v + x.ictLabGhs}
                            : x,
                        ),
                      );
                    }}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 px-2.5 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-500 dark:text-slate-400 dark:text-slate-500 mb-1">ICT / Lab (GHS)</label>
                  <input
                    type="number"
                    disabled={!canReconcile}
                    value={fsItem.ictLabGhs}
                    onChange={(e) => {
                      const v = Number(e.target.value);
                      setStructures((prev) =>
                        prev.map((x) =>
                          x.id === fsItem.id
                            ? {...x, ictLabGhs: v, totalGhs: x.tuitionGhs + x.ptaGhs + x.feedingGhs + v}
                            : x,
                        ),
                      );
                    }}
                    className="w-full rounded border border-slate-300 dark:border-slate-700 px-2.5 py-2 font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>
              {canReconcile && (
                <button
                  type="button"
                  onClick={() => handleUpdateStructure(fsItem)}
                  className="rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-900 dark:bg-blue-600 text-white px-3.5 py-2 text-xs font-semibold min-h-[40px]"
                >
                  Update {fsItem.level} Schedule
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
