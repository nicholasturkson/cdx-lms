import React, {useCallback, useEffect, useState} from 'react';
import {Bot, DatabaseBackup, Globe, Play, ShieldCheck, Sparkles, Zap} from 'lucide-react';
import type {AutomationRule, School, SecurityPrivacySettings, UserRole} from '../../../shared/types';
import {apiJson} from '../../lib/api';

interface AiPrivacyProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
}

const AVAILABLE_PLUGINS = [
  'Attendance Sync',
  'MoMo Gateway',
  'Live Video Rooms',
  'Zoom / Google Meet Bridge',
  'Google Workspace SSO',
  'Microsoft Teams Sync',
  'Offline IndexedDB Pack',
];

export const AdminAiPrivacyAutomationPanel: React.FC<AiPrivacyProps> = ({user, school}) => {
  const [aiMode, setAiMode] = useState<'draft_letter' | 'summarize_report' | 'staff_query' | 'predict_at_risk'>('draft_letter');
  const [aiPrompt, setAiPrompt] = useState('Draft a warm welcome letter to newly enrolled families detailing orientation week, MoMo tuition reference, and Act 843 consent.');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiResult, setAiResult] = useState<{title: string; content: string; bulletInsights: string[]; generatedAt: string} | null>(null);

  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [runResults, setRunResults] = useState<Array<{ruleId: string; name: string; matchedCount: number; result: string}>>([]);
  const [ruleName, setRuleName] = useState('');
  const [ruleTrigger, setRuleTrigger] = useState<AutomationRule['triggerEvent']>('fee_overdue');
  const [ruleCond, setRuleCond] = useState('Invoice overdue beyond 30 days');
  const [ruleAction, setRuleAction] = useState<AutomationRule['actionType']>('send_reminder');
  const [ruleTarget, setRuleTarget] = useState('Parent Hub + Bursar');

  const [policy, setPolicy] = useState<SecurityPrivacySettings | null>(null);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);

  const loadData = useCallback(async () => {
    try {
      const [pol, aut] = await Promise.all([
        apiJson<SecurityPrivacySettings>('/api/admin/security-policy', {schoolId: school.id}),
        isLeadership
          ? apiJson<AutomationRule[]>('/api/admin/automations', {schoolId: school.id})
          : Promise.resolve({data: [] as AutomationRule[]}),
      ]);
      setPolicy(pol.data);
      setRules(aut.data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load automation and security settings');
    }
  }, [school.id, isLeadership]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRunAi = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setAiBusy(true);
    try {
      const {data} = await apiJson<{title: string; content: string; bulletInsights: string[]; generatedAt: string}>('/api/admin/ai-assist', {
        method: 'POST',
        body: {mode: aiMode, prompt: aiPrompt},
      });
      setAiResult(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Administration AI Assistant error');
    } finally {
      setAiBusy(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    try {
      await apiJson('/api/admin/automations', {
        method: 'POST',
        body: {
          name: ruleName,
          triggerEvent: ruleTrigger,
          conditionSummary: ruleCond,
          actionType: ruleAction,
          targetChannelOrRole: ruleTarget,
        },
      });
      setRuleName('');
      setFeedback('Automation rule created.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add rule');
    }
  };

  const handleToggleRule = async (rule: AutomationRule) => {
    setErrorMsg('');
    try {
      await apiJson(`/api/admin/automations/${rule.id}`, {
        method: 'PATCH',
        body: {isEnabled: !rule.isEnabled},
      });
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to toggle rule');
    }
  };

  const handleRunAutomations = async () => {
    setErrorMsg('');
    try {
      const {data} = await apiJson<{results: Array<{ruleId: string; name: string; matchedCount: number; result: string}>}>(
        '/api/admin/automations/run',
        {method: 'POST'},
      );
      setRunResults(data.results);
      setFeedback(`Evaluated ${data.results.length} active automation rule(s).`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to execute automation engine');
    }
  };

  const handleSavePolicy = async () => {
    if (!policy) return;
    setErrorMsg('');
    try {
      await apiJson('/api/admin/security-policy', {
        method: 'PUT',
        body: {
          require2faForStaff: policy.require2faForStaff,
          ssoProvider: policy.ssoProvider,
          dataRetentionMonths: policy.dataRetentionMonths,
          act843DpoName: policy.act843DpoName,
          lmsPluginsEnabled: policy.lmsPluginsEnabled,
          preferredLanguage: policy.preferredLanguage,
          highContrastDefault: policy.highContrastDefault,
        },
      });
      setFeedback('Security, Act 843 retention, SSO, and accessibility policy saved.');
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save security policy');
    }
  };

  const handleRunBackup = async () => {
    setErrorMsg('');
    try {
      const {data} = await apiJson<{lastBackupAt: string}>('/api/admin/it/run-backup', {method: 'POST'});
      setFeedback(`Encrypted SQLite snapshot backup verified at ${data.lastBackupAt.slice(0, 16).replace('T', ' ')}.`);
      await loadData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Backup snapshot failed');
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-2.5 font-medium text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 font-medium text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* 1. Server-Side Gemini AI Assistant */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <Bot className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Administration AI Assistant (Letters, Summaries, Staff Q&A & At-Risk Prediction)
          </h3>
        </div>
        <form onSubmit={handleRunAi} className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ['draft_letter', 'Draft Official Letter'],
                ['summarize_report', 'Summarise Operational Report'],
                ['staff_query', 'Staff Policy Q&A'],
                ['predict_at_risk', 'Predict At-Risk Learners'],
              ] as const
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setAiMode(mode);
                  if (mode === 'predict_at_risk') {
                    setAiPrompt('Analyse grades, absences, and fee holds to flag at-risk learners needing early intervention.');
                  } else if (mode === 'summarize_report') {
                    setAiPrompt('Summarise today’s school attendance, fee collection, open tickets, and compliance risks for the Board.');
                  }
                }}
                className={`rounded-lg px-3 py-1.5 font-semibold whitespace-nowrap ${
                  aiMode === mode ? 'bg-blue-700 text-white' : 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              required
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
            />
            <button
              type="submit"
              disabled={aiBusy}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 dark:bg-blue-600 text-white px-4 py-2 font-semibold whitespace-nowrap disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              {aiBusy ? 'Generating...' : 'Run AI Assistant'}
            </button>
          </div>
        </form>
        {aiResult && (
          <div className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50/50 dark:bg-blue-950/20 p-4 space-y-2">
            <div className="font-bold text-sm text-slate-950 dark:text-white">{aiResult.title}</div>
            <p className="whitespace-pre-wrap text-slate-700 dark:text-slate-200">{aiResult.content}</p>
            <ul className="list-disc pl-5 space-y-0.5 text-slate-600 dark:text-slate-300">
              {aiResult.bulletInsights.map((b, i) => (
                <li key={i}>{b}</li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* 2. "If This, Then That" Automation Engine */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />
            "If This, Then That" Automation Engine
          </h3>
          {isLeadership && (
            <button
              type="button"
              onClick={handleRunAutomations}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white px-3 py-1.5 font-semibold whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              Run Automation Engine Now
            </button>
          )}
        </div>

        {runResults.length > 0 && (
          <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 space-y-1 font-mono text-[11px]">
            {runResults.map((r) => (
              <div key={r.ruleId}>• {r.name}: {r.matchedCount} match(es) — {r.result}</div>
            ))}
          </div>
        )}

        <div className="space-y-2">
          {rules.map((rule) => (
            <div key={rule.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-bold text-slate-900 dark:text-white">{rule.name}</div>
                <div className="text-slate-500 dark:text-slate-400">
                  IF <strong className="font-mono">{rule.triggerEvent}</strong> ({rule.conditionSummary}) THEN <strong className="font-mono">{rule.actionType}</strong> → {rule.targetChannelOrRole}
                </div>
                {rule.lastResult && <div className="font-mono text-[11px] text-blue-700 dark:text-blue-400 mt-0.5">Last run: {rule.lastResult}</div>}
              </div>
              <button
                type="button"
                onClick={() => handleToggleRule(rule)}
                className={`rounded px-2.5 py-1 font-mono font-bold uppercase ${
                  rule.isEnabled ? 'bg-emerald-700 text-white' : 'border border-slate-300 dark:border-slate-700 text-slate-500'
                }`}
              >
                {rule.isEnabled ? 'Enabled' : 'Paused'}
              </button>
            </div>
          ))}
        </div>

        {isLeadership && (
          <form onSubmit={handleCreateRule} className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input required value={ruleName} onChange={(e) => setRuleName(e.target.value)} placeholder="New rule name" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
            <select value={ruleTrigger} onChange={(e) => setRuleTrigger(e.target.value as AutomationRule['triggerEvent'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white">
              <option value="fee_overdue">Fee Overdue</option>
              <option value="attendance_low">Low Attendance / Absent</option>
              <option value="cert_expiring">Certification Expiring</option>
              <option value="low_stock">Low Inventory Stock</option>
              <option value="ticket_critical">Critical IT Ticket</option>
            </select>
            <input required value={ruleCond} onChange={(e) => setRuleCond(e.target.value)} placeholder="Trigger condition" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
            <select value={ruleAction} onChange={(e) => setRuleAction(e.target.value as AutomationRule['actionType'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white">
              <option value="send_reminder">Send Reminder</option>
              <option value="flag_account">Flag Account</option>
              <option value="create_task">Create Admin Task</option>
              <option value="notify_role">Notify Role Lead</option>
            </select>
            <div className="flex gap-1.5">
              <input value={ruleTarget} onChange={(e) => setRuleTarget(e.target.value)} placeholder="Target" className="w-24 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 text-slate-900 dark:text-white" />
              <button type="submit" className="rounded-lg bg-blue-700 text-white font-semibold px-3 py-2 whitespace-nowrap">Add</button>
            </div>
          </form>
        )}
      </div>

      {/* 3. Security, Act 843 Retention, SSO, LMS Plugins, WCAG & Multilingual */}
      {policy && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              Data Privacy (Act 843), 2FA/SSO, Backups, Open APIs & Accessibility
            </h3>
            {isLeadership && (
              <button
                type="button"
                onClick={handleRunBackup}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
              >
                <DatabaseBackup className="w-3.5 h-3.5" aria-hidden="true" />
                Run Snapshot Backup
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">SSO Identity Provider</label>
              <select
                disabled={!isLeadership}
                value={policy.ssoProvider}
                onChange={(e) => setPolicy({...policy, ssoProvider: e.target.value as SecurityPrivacySettings['ssoProvider']})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
              >
                <option value="None">Local School Credentials</option>
                <option value="Google Workspace">Google Workspace SSO</option>
                <option value="Microsoft Entra ID">Microsoft Entra ID</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Act 843 Data Retention (Months)</label>
              <input
                type="number"
                min={12}
                max={240}
                disabled={!isLeadership}
                value={policy.dataRetentionMonths}
                onChange={(e) => setPolicy({...policy, dataRetentionMonths: Number(e.target.value) || 84})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 font-mono text-slate-900 dark:text-white"
              />
            </div>
            <div>
              <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1 flex items-center gap-1">
                <Globe className="w-3.5 h-3.5" aria-hidden="true" />
                Multilingual Interface
              </label>
              <select
                disabled={!isLeadership}
                value={policy.preferredLanguage}
                onChange={(e) => setPolicy({...policy, preferredLanguage: e.target.value as SecurityPrivacySettings['preferredLanguage']})}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-slate-900 dark:text-white"
              >
                {['English', 'Twi (Akan)', 'Ga', 'Ewe', 'French'].map((lang) => <option key={lang} value={lang}>{lang}</option>)}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-4 pt-1">
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isLeadership}
                checked={policy.require2faForStaff}
                onChange={(e) => setPolicy({...policy, require2faForStaff: e.target.checked})}
              />
              <span>Require 2FA for Leadership & Bursary Accounts</span>
            </label>
            <label className="flex items-center gap-2 text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                disabled={!isLeadership}
                checked={policy.highContrastDefault}
                onChange={(e) => setPolicy({...policy, highContrastDefault: e.target.checked})}
              />
              <span>WCAG High-Contrast Accessibility Mode</span>
            </label>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="font-semibold text-slate-700 dark:text-slate-200">Active LMS Modules & Open API Integrations</div>
            <div className="flex flex-wrap gap-3">
              {AVAILABLE_PLUGINS.map((plug) => (
                <label key={plug} className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isLeadership}
                    checked={policy.lmsPluginsEnabled.includes(plug)}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? [...policy.lmsPluginsEnabled, plug]
                        : policy.lmsPluginsEnabled.filter((p) => p !== plug);
                      setPolicy({...policy, lmsPluginsEnabled: next});
                    }}
                  />
                  <span>{plug}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-mono">
              DPO: {policy.act843DpoName} · Open API Webhooks: {policy.openApiWebhooksCount} active · Last Backup:{' '}
              {policy.lastBackupAt ? policy.lastBackupAt.slice(0, 16).replace('T', ' ') : 'Scheduled'}
            </span>
            {isLeadership && (
              <button type="button" onClick={handleSavePolicy} className="rounded-lg bg-blue-700 hover:bg-blue-800 text-white px-4 py-1.5 font-semibold text-xs">
                Save Governance & Privacy Policy
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
