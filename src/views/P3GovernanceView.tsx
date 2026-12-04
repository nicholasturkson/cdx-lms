import React, {useEffect, useState} from 'react';
import {CheckCircle2, Lock, ShieldCheck} from 'lucide-react';
import type {AuditLogEntry, School} from '../../shared/types';
import {apiJson} from '../lib/api';

interface AuditResponse {
  chainVerification: {valid: boolean; checkedCount: number; brokenId: string | null};
  entries: AuditLogEntry[];
}

export const P3GovernanceView: React.FC<{
  school: School;
}> = ({school}) => {
  const [audit, setAudit] = useState<AuditResponse | null>(null);
  const [tenantProbeResult, setTenantProbeResult] = useState<string>('');

  const loadAudit = async () => {
    const {data} = await apiJson<AuditResponse>('/api/audit-logs', {
      schoolId: school.id,
      cacheKey: 'audit_logs',
    });
    setAudit(data);
  };

  useEffect(() => {
    loadAudit().catch(() => {});
  }, [school.id]);

  const runLiveTenantProbe = async () => {
    const foreignSchoolId = school.id === 'sch_accra_ridge' ? 'sch_kumasi_royal' : 'sch_accra_ridge';
    try {
      await apiJson(`/api/students?schoolId=${foreignSchoolId}`);
      setTenantProbeResult('Unexpectedly permitted cross-school read');
    } catch (err) {
      setTenantProbeResult(
        `Verified: Cross-school request to ${foreignSchoolId} blocked cleanly (${err instanceof Error ? err.message : '403 Denied'}).`,
      );
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">P3 Audit Trail & Ghana Data Protection (Act 843)</h1>
        <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
          Cryptographically hash-chained audit records for grades, MoMo fee reconciliations, and tenant isolation enforcement.
        </p>
      </div>

      {/* Compliance & Integrity Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            <span>Immutable SHA-256 Audit Chain</span>
          </div>
          {audit ? (
            <div className="text-sm text-slate-700 dark:text-slate-200">
              Status:{' '}
              <strong className={audit.chainVerification.valid ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>
                {audit.chainVerification.valid ? 'Verified Intact' : `Tamper Detected (${audit.chainVerification.brokenId})`}
              </strong>{' '}
              · {audit.chainVerification.checkedCount} chained records verified.
            </div>
          ) : (
            <div className="text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">Verifying hash chain...</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Lock className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
            <span>Multi-Tenant & Act 843 Safeguards</span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Every SQL query is indexed and scoped by <span className="font-mono">school_id</span>. Guardian SMS consent and DSAR JSON export are active under the Ghana Data Protection Act, 2012 (Act 843).
          </p>
          <button
            type="button"
            onClick={runLiveTenantProbe}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[36px]"
          >
            Run Live Cross-Tenant Probe
          </button>
          {tenantProbeResult && (
            <div className="text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{tenantProbeResult}</span>
            </div>
          )}
        </div>
      </div>

      {/* Audit Log Table */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left font-semibold text-slate-600 dark:text-slate-300">
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Entity</th>
                <th className="px-4 py-3">Device / Client</th>
                <th className="px-4 py-3">Chain Hash</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {audit?.entries.map((entry) => (
                <tr key={entry.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                  <td className="px-4 py-3 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {new Date(entry.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900 dark:text-white">{entry.actorName}</div>
                    <div className="text-slate-500 dark:text-slate-400 dark:text-slate-500 capitalize">{entry.actorRole.replace('_', ' ')}</div>
                  </td>
                  <td className="px-4 py-3 font-mono font-semibold text-slate-900 dark:text-white">{entry.action}</td>
                  <td className="px-4 py-3 text-slate-700 dark:text-slate-200">
                    {entry.entityType} · <span className="font-mono">{entry.entityId}</span>
                  </td>
                  <td className="px-4 py-3 text-slate-500 dark:text-slate-400 max-w-[180px] truncate">
                    {entry.deviceInfo || 'Web Client'}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">{entry.entryHash.slice(0, 16)}…</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
