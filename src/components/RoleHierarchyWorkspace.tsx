import React, {useCallback, useEffect, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Lock,
  ShieldCheck,
  UserCheck,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import {
  STAFF_ASSIGNABLE_ROLES,
  formatRoleLabel,
  isFamilyPortalRole,
  isProprietorRole,
  type AuthUser,
  type School,
  type SchoolClass,
  type StaffAssignableRole,
  type StaffAssignmentActionType,
  type StaffAssignmentRequest,
  type Student,
} from '../../shared/types';
import {apiJson} from '../lib/api';

function statusTone(status: StaffAssignmentRequest['status']): {label: string; cls: string} {
  switch (status) {
    case 'approved':
      return {label: 'APPROVED & ACTIVE', cls: 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'};
    case 'ready_for_proprietor':
      return {label: 'READY FOR PROPRIETOR', cls: 'border-indigo-200 dark:border-blue-800/80 bg-indigo-50 dark:bg-blue-950/40 text-indigo-800 dark:text-blue-300'};
    case 'validated_partial':
      return {label: 'PARTIAL VALIDATION (1/2)', cls: 'border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300'};
    case 'rejected':
      return {label: 'REJECTED', cls: 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'};
    default:
      return {label: 'PENDING DUAL VALIDATION', cls: 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100'};
  }
}

export const RoleHierarchyWorkspace: React.FC<{
  user: AuthUser;
  school: School;
  users: AuthUser[];
  students: Student[];
  classes: SchoolClass[];
  onChanged: () => Promise<void> | void;
  onSchoolUpdated?: (school: School) => void;
}> = ({user, school, users, students, classes, onChanged, onSchoolUpdated}) => {
  const [requests, setRequests] = useState<StaffAssignmentRequest[]>([]);
  const [loadingReqs, setLoadingReqs] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [delegationBusy, setDelegationBusy] = useState(false);

  // Staff assignment nomination / role-change form
  const [actionType, setActionType] = useState<StaffAssignmentActionType>('new_account');
  const [targetUserId, setTargetUserId] = useState('');
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [requestedStaffRole, setRequestedStaffRole] = useState<StaffAssignableRole>('teacher');
  const [staffClassIds, setStaffClassIds] = useState<string[]>([]);
  const [rationale, setRationale] = useState('');
  const [submittingStaffReq, setSubmittingStaffReq] = useState(false);

  // Validation / Rejection inline state
  const [validationNotes, setValidationNotes] = useState<Record<string, string>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  // Family Portal Role Assignment (Principal & Admin/IT ONLY)
  const [familyRole, setFamilyRole] = useState<'parent' | 'student'>('parent');
  const [famName, setFamName] = useState('');
  const [famEmail, setFamEmail] = useState('');
  const [famPhone, setFamPhone] = useState('');
  const [famPassword, setFamPassword] = useState('');
  const [famStudentIds, setFamStudentIds] = useState<string[]>([]);
  const [submittingFamily, setSubmittingFamily] = useState(false);
  const [editingFamilyUserId, setEditingFamilyUserId] = useState<string | null>(null);
  const [editingFamilyLinks, setEditingFamilyLinks] = useState<string[]>([]);

  const isOwner = isProprietorRole(user.role);
  const isPrincipal = user.role === 'head_principal';
  const isAdminIt = user.role === 'school_admin';
  const canManageFamilyRoles = isPrincipal || isAdminIt;
  const canSubmitStaffRequest = isOwner || isPrincipal || isAdminIt;
  const canApproveStaffFinal = isOwner || (Boolean(school.staffApprovalDelegated) && (isPrincipal || isAdminIt));

  const staffUsers = users.filter((u) => !isFamilyPortalRole(u.role));
  const familyUsers = users.filter((u) => isFamilyPortalRole(u.role));

  const loadRequests = useCallback(async () => {
    setLoadingReqs(true);
    try {
      const {data} = await apiJson<StaffAssignmentRequest[]>('/api/staff-assignments', {
        schoolId: school.id,
      });
      setRequests(data);
    } catch {
      setRequests([]);
    } finally {
      setLoadingReqs(false);
    }
  }, [school.id]);

  useEffect(() => {
    loadRequests().catch(() => {});
  }, [loadRequests]);

  const handleToggleDelegation = async () => {
    setErrorMsg('');
    setStatusMsg('');
    setDelegationBusy(true);
    try {
      const next = !Boolean(school.staffApprovalDelegated);
      const {data} = await apiJson<{school: School}>('/api/owner/staff-delegation', {
        method: 'PATCH',
        body: {delegated: next},
      });
      onSchoolUpdated?.(data.school);
      setStatusMsg(
        next
          ? 'Staff final approval authority delegated to Head / Principal and Administrator / IT Office.'
          : 'Delegated staff approval revoked — final staff authorization returns exclusively to Proprietor.',
      );
      await loadRequests();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update staff delegation setting');
    } finally {
      setDelegationBusy(false);
    }
  };

  const handleSubmitStaffRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    setSubmittingStaffReq(true);
    try {
      const {data} = await apiJson<StaffAssignmentRequest>('/api/staff-assignments', {
        method: 'POST',
        body:
          actionType === 'role_change'
            ? {
                actionType: 'role_change',
                targetUserId,
                requestedRole: requestedStaffRole,
                assignedClassIds:
                  requestedStaffRole === 'teacher' || requestedStaffRole === 'proctor' ? staffClassIds : [],
                rationale,
              }
            : {
                actionType: 'new_account',
                fullName: staffName,
                email: staffEmail,
                phone: staffPhone,
                password: staffPassword,
                requestedRole: requestedStaffRole,
                assignedClassIds:
                  requestedStaffRole === 'teacher' || requestedStaffRole === 'proctor' ? staffClassIds : [],
                rationale,
              },
      });
      setStatusMsg(
        `Submitted staff hierarchy request for ${data.fullName} (${formatRoleLabel(data.requestedRole)}).`,
      );
      setStaffName('');
      setStaffEmail('');
      setStaffPhone('');
      setStaffPassword('');
      setTargetUserId('');
      setStaffClassIds([]);
      setRationale('');
      await loadRequests();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to submit staff assignment request');
    } finally {
      setSubmittingStaffReq(false);
    }
  };

  const handleValidateRequest = async (requestId: string) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyId(requestId);
    try {
      const {data} = await apiJson<StaffAssignmentRequest>(`/api/staff-assignments/${requestId}/validate`, {
        method: 'PATCH',
        body: {note: validationNotes[requestId] ?? ''},
      });
      setStatusMsg(
        data.status === 'approved'
          ? `Dual validation complete and auto-activated under delegated authority for ${data.fullName}.`
          : data.status === 'ready_for_proprietor'
            ? `Dual validation complete for ${data.fullName} — ready for Proprietor approval.`
            : `Recorded validation for ${data.fullName}. Awaiting second gatekeeper.`,
      );
      await Promise.all([loadRequests(), onChanged()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to validate staff assignment');
    } finally {
      setBusyId(null);
    }
  };

  const handleApproveRequest = async (requestId: string) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyId(requestId);
    try {
      const {data} = await apiJson<StaffAssignmentRequest>(`/api/staff-assignments/${requestId}/approve`, {
        method: 'PATCH',
      });
      setStatusMsg(`Approved & activated ${data.fullName} as ${formatRoleLabel(data.requestedRole)}.`);
      await Promise.all([loadRequests(), onChanged()]);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to approve staff assignment');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (requestId: string) => {
    if (rejectReason.trim().length < 3) {
      setErrorMsg('Enter a clear rejection reason (at least 3 characters).');
      return;
    }
    setErrorMsg('');
    setStatusMsg('');
    setBusyId(requestId);
    try {
      const {data} = await apiJson<StaffAssignmentRequest>(`/api/staff-assignments/${requestId}/reject`, {
        method: 'PATCH',
        body: {reason: rejectReason.trim()},
      });
      setRejectingId(null);
      setRejectReason('');
      setStatusMsg(`Rejected staff assignment request for ${data.fullName}.`);
      await loadRequests();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to reject staff assignment');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateFamilyAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setStatusMsg('');
    setSubmittingFamily(true);
    try {
      const {data} = await apiJson<AuthUser>('/api/users', {
        method: 'POST',
        body: {
          fullName: famName,
          email: famEmail,
          phone: famPhone,
          password: famPassword,
          role: familyRole,
          assignedClassIds: [],
          linkedStudentIds: famStudentIds,
        },
      });
      setStatusMsg(`Assigned ${formatRoleLabel(data.role)} portal access for ${data.fullName}.`);
      setFamName('');
      setFamEmail('');
      setFamPhone('');
      setFamPassword('');
      setFamStudentIds([]);
      await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to provision family portal account');
    } finally {
      setSubmittingFamily(false);
    }
  };

  const handleSaveFamilyLinks = async (targetUser: AuthUser) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyId(targetUser.id);
    try {
      const {data} = await apiJson<AuthUser>(`/api/users/${targetUser.id}`, {
        method: 'PATCH',
        body: {linkedStudentIds: editingFamilyLinks},
      });
      setEditingFamilyUserId(null);
      setStatusMsg(`Updated linked pupil records for ${data.fullName}.`);
      await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update family links');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleSuspendUser = async (member: AuthUser) => {
    setErrorMsg('');
    setStatusMsg('');
    setBusyId(member.id);
    try {
      const nextStatus = member.status === 'suspended' ? 'active' : 'suspended';
      const {data} = await apiJson<AuthUser>(`/api/users/${member.id}`, {
        method: 'PATCH',
        body: {status: nextStatus},
      });
      setStatusMsg(`${data.fullName} is now ${data.status ?? 'active'}.`);
      await onChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update account status');
    } finally {
      setBusyId(null);
    }
  };

  const pendingCount = requests.filter(
    (r) =>
      r.status === 'pending_dual_validation' ||
      r.status === 'validated_partial' ||
      r.status === 'ready_for_proprietor',
  ).length;

  return (
    <div className="space-y-6">
      {/* Governance Rules Summary + Delegation Bar */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-xs font-mono font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <ShieldCheck className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <span>HIERARCHICAL ROLE GOVERNANCE &amp; DELEGATION PROTOCOL</span>
            </div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              Dual-Gatekeeper Authority Matrix ({pendingCount} pending request{pendingCount === 1 ? '' : 's'})
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-3 py-2 text-xs">
              <span className="text-slate-500 dark:text-slate-400 dark:text-slate-500">Delegated Staff Approval: </span>
              <span
                className={`font-bold ${
                  school.staffApprovalDelegated ? 'text-emerald-800 dark:text-emerald-300' : 'text-slate-900 dark:text-white'
                }`}
              >
                {school.staffApprovalDelegated
                  ? `Active (${school.staffApprovalDelegatedBy ?? 'Proprietor'})`
                  : 'Off — Proprietor Finalizes'}
              </span>
            </div>
            {isOwner && (
              <button
                type="button"
                disabled={delegationBusy}
                onClick={handleToggleDelegation}
                style={
                  !school.staffApprovalDelegated
                    ? {backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}
                    : undefined
                }
                className={`rounded-lg px-3.5 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap shrink-0 border ${
                  school.staffApprovalDelegated
                    ? 'border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                    : 'border-transparent'
                }`}
              >
                {delegationBusy
                  ? 'Updating...'
                  : school.staffApprovalDelegated
                    ? 'Revoke Delegation'
                    : 'Delegate Staff Approval to Principal & Admin'}
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-1">
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Lock className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <span>Parent &amp; Student Hub Assignment Lock</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Only the <strong>Head / Principal</strong> and <strong>Administrator / IT Office</strong> can create or update Parent Portal and Student Tab role assignments upon student registration and record updates. The Proprietor has zero direct access to Parent or Student roles.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-3.5 space-y-1">
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <UserCheck className="w-3.5 h-3.5 text-slate-700 dark:text-slate-200" aria-hidden="true" />
              <span>Staff Role Assignment Chain (3 Steps)</span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
              Every staff appointment or role reassignment passes through <strong>Head / Principal</strong> validation and <strong>Administrator / IT Office</strong> validation before final activation by the <strong>Proprietor</strong> (or auto-finalizes if delegated).
            </p>
          </div>
        </div>
      </section>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-xs font-medium text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-xs font-medium text-red-800 dark:text-red-300 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* PART A: Staff Role Hierarchy Queue & Request Form */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Staff Assignment Validation Queue</h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Dual validation by Head / Principal + Admin / IT Office before Proprietor release
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{requests.length} total</span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {loadingReqs ? (
              <div className="p-6 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Loading staff governance queue...</div>
            ) : requests.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No staff assignment or role-change requests queued yet. Submit a nomination on the right.
              </div>
            ) : (
              requests.map((req) => {
                const badge = statusTone(req.status);
                const isClosed = req.status === 'approved' || req.status === 'rejected';
                const needsPrincipal = !req.principalValidatedAt;
                const needsAdmin = !req.adminItValidatedAt;
                const bothValidated = Boolean(req.principalValidatedAt && req.adminItValidatedAt);
                const canValidateThis =
                  !isClosed && ((isPrincipal && needsPrincipal) || (isAdminIt && needsAdmin));
                const canApproveThis = !isClosed && bothValidated && canApproveStaffFinal;
                const canRejectThis = !isClosed && (isOwner || isPrincipal || isAdminIt);

                return (
                  <div key={req.id} className="p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-slate-900 dark:text-white">{req.fullName}</span>
                          <span className={`rounded border px-2 py-0.5 text-[10px] font-mono font-bold ${badge.cls}`}>
                            {badge.label}
                          </span>
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5">
                          {req.email} · {req.phone} ·{' '}
                          {req.actionType === 'role_change' && req.previousRole
                            ? `${formatRoleLabel(req.previousRole)} → ${formatRoleLabel(req.requestedRole)}`
                            : `New ${formatRoleLabel(req.requestedRole)}`}
                        </div>
                      </div>
                      <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
                        Requested {req.requestedAt.slice(0, 10)} by {req.requestedByName}
                      </div>
                    </div>

                    {req.rationale && (
                      <div className="text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-[#161F33] rounded-lg px-3 py-2 border border-slate-100 dark:border-slate-800">
                        {req.rationale}
                      </div>
                    )}

                    {/* 3-Stage Hierarchy Stepper */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                      <div
                        className={`rounded-lg border px-2.5 py-2 ${
                          req.principalValidatedAt
                            ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="font-bold">1. Head / Principal</div>
                        <div className="mt-0.5 truncate">
                          {req.principalValidatedBy
                            ? `Validated by ${req.principalValidatedBy}`
                            : 'Awaiting Principal'}
                        </div>
                      </div>

                      <div
                        className={`rounded-lg border px-2.5 py-2 ${
                          req.adminItValidatedAt
                            ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="font-bold">2. Admin / IT Office</div>
                        <div className="mt-0.5 truncate">
                          {req.adminItValidatedBy
                            ? `Validated by ${req.adminItValidatedBy}`
                            : 'Awaiting Admin / IT'}
                        </div>
                      </div>

                      <div
                        className={`rounded-lg border px-2.5 py-2 ${
                          req.status === 'approved'
                            ? 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                            : req.status === 'rejected'
                              ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
                              : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="font-bold">3. Final Sign-Off</div>
                        <div className="mt-0.5 truncate">
                          {req.status === 'approved'
                            ? `${req.finalizedVia === 'delegated' ? 'Delegated' : 'Proprietor'}: ${req.finalizedBy}`
                            : req.status === 'rejected'
                              ? `Rejected: ${req.rejectionReason}`
                              : bothValidated
                                ? school.staffApprovalDelegated
                                  ? 'Ready (Delegated)'
                                  : 'Ready for Proprietor'
                                : 'Locked until 1 & 2'}
                        </div>
                      </div>
                    </div>

                    {!isClosed && (canValidateThis || canApproveThis || canRejectThis) && (
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {canValidateThis && (
                          <>
                            <input
                              type="text"
                              value={validationNotes[req.id] ?? ''}
                              onChange={(e) =>
                                setValidationNotes((prev) => ({...prev, [req.id]: e.target.value}))
                              }
                              placeholder="Optional verification note..."
                              className="flex-1 min-w-[160px] rounded-lg border border-slate-300 dark:border-slate-700 px-2.5 py-1.5 text-xs min-h-[36px]"
                            />
                            <button
                              type="button"
                              disabled={busyId === req.id}
                              onClick={() => handleValidateRequest(req.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Validate ({isPrincipal ? 'Principal' : 'Admin / IT'})
                            </button>
                          </>
                        )}

                        {canApproveThis && (
                          <button
                            type="button"
                            disabled={busyId === req.id}
                            onClick={() => handleApproveRequest(req.id)}
                            style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                            className="inline-flex items-center gap-1 rounded-lg px-3.5 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap shrink-0"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            Approve &amp; Activate Role
                          </button>
                        )}

                        {canRejectThis && rejectingId !== req.id && (
                          <button
                            type="button"
                            onClick={() => {
                              setRejectingId(req.id);
                              setRejectReason('');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-red-200 dark:border-red-800/80 bg-white dark:bg-[#0F172A] px-3 py-1.5 text-xs font-semibold text-red-700 dark:text-red-400 hover:bg-red-50 dark:bg-red-950/40 min-h-[36px] whitespace-nowrap shrink-0"
                          >
                            <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                            Reject
                          </button>
                        )}
                      </div>
                    )}

                    {rejectingId === req.id && (
                      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 p-2.5">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Reason for rejecting staff request..."
                          className="flex-1 min-w-[180px] rounded-lg border border-red-300 dark:border-red-700/80 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs min-h-[36px]"
                        />
                        <button
                          type="button"
                          disabled={busyId === req.id}
                          onClick={() => handleRejectRequest(req.id)}
                          className="rounded-lg bg-red-700 text-white px-3 py-1.5 text-xs font-semibold min-h-[36px] whitespace-nowrap"
                        >
                          Confirm Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => setRejectingId(null)}
                          className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs text-slate-700 dark:text-slate-200 min-h-[36px]"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Submit New Staff Assignment or Role Change */}
        <div className="lg:col-span-5 space-y-4">
          {canSubmitStaffRequest ? (
            <form
              onSubmit={handleSubmitStaffRequest}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserPlus className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Nominate / Reassign Staff Role</h3>
                </div>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">Dual Validation Required</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {id: 'new_account', label: 'New Staff Account'},
                    {id: 'role_change', label: 'Change Staff Role'},
                  ] as const
                ).map((mode) => (
                  <button
                    key={mode.id}
                    type="button"
                    onClick={() => setActionType(mode.id)}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                      actionType === mode.id
                        ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {mode.label}
                  </button>
                ))}
              </div>

              {actionType === 'role_change' ? (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                    Select Existing Staff Member
                  </label>
                  <select
                    required
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[40px]"
                  >
                    <option value="">Choose staff account...</option>
                    {staffUsers.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.fullName} ({formatRoleLabel(u.role)})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={staffName}
                      onChange={(e) => setStaffName(e.target.value)}
                      placeholder="e.g. Mr. Emmanuel Tetteh"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Work Email</label>
                    <input
                      type="email"
                      required
                      value={staffEmail}
                      onChange={(e) => setStaffEmail(e.target.value)}
                      placeholder="staff@school.edu.gh"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Phone</label>
                    <input
                      type="text"
                      required
                      value={staffPhone}
                      onChange={(e) => setStaffPhone(e.target.value)}
                      placeholder="0244..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Initial Password</label>
                    <input
                      type="password"
                      required
                      minLength={6}
                      value={staffPassword}
                      onChange={(e) => setStaffPassword(e.target.value)}
                      placeholder="Minimum 6 characters"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Requested Staff Role</label>
                <select
                  value={requestedStaffRole}
                  onChange={(e) => setRequestedStaffRole(e.target.value as StaffAssignableRole)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-xs min-h-[40px]"
                >
                  {STAFF_ASSIGNABLE_ROLES.map((r) => (
                    <option key={r} value={r}>
                      {formatRoleLabel(r)}
                    </option>
                  ))}
                </select>
              </div>

              {(requestedStaffRole === 'teacher' || requestedStaffRole === 'proctor') && classes.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">Assigned Classes / Exam Rooms</div>
                  <div className="flex flex-wrap gap-1.5">
                    {classes.map((c) => {
                      const active = staffClassIds.includes(c.id);
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() =>
                            setStaffClassIds((prev) =>
                              prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                            )
                          }
                          className={`px-2.5 py-1 rounded-lg border text-xs font-semibold whitespace-nowrap ${
                            active
                              ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {c.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Assignment Rationale</label>
                <input
                  type="text"
                  value={rationale}
                  onChange={(e) => setRationale(e.target.value)}
                  placeholder="Department need or appointment reference..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submittingStaffReq}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[42px] whitespace-nowrap"
              >
                <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                {submittingStaffReq
                  ? 'Submitting Request...'
                  : 'Submit for Principal + Admin/IT Validation'}
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 text-xs text-slate-600 dark:text-slate-300">
              Only the Proprietor, Head / Principal, or Administrator / IT Office can initiate staff assignment nominations.
            </div>
          )}
        </div>
      </div>

      {/* PART B: Parent Portal & Student Tab Role Assignment (Principal & Admin/IT Exclusive) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                <span>Parent Portal &amp; Student Tab Accounts</span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Managed strictly by Head / Principal and Administrator / IT Office upon pupil registration
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">
              {familyUsers.length} account(s)
            </span>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {familyUsers.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                No Parent or Student portal accounts registered yet.
              </div>
            ) : (
              familyUsers.map((member) => {
                const isEditing = editingFamilyUserId === member.id;
                const isSuspended = member.status === 'suspended';
                const linkedNames = member.linkedStudentIds
                  .map((sid) => {
                    const st = students.find((s) => s.id === sid);
                    return st ? `${st.firstName} ${st.lastName} (${st.studentCode})` : sid;
                  })
                  .join(', ');

                return (
                  <div key={member.id} className="p-4 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white">{member.fullName}</span>
                          <span className="rounded border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] px-2 py-0.5 text-[10px] font-mono font-semibold text-slate-700 dark:text-slate-200">
                            {formatRoleLabel(member.role)}
                          </span>
                          {isSuspended && (
                            <span className="rounded border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-1.5 py-0.5 text-[10px] font-mono font-bold text-red-800 dark:text-red-300">
                              SUSPENDED
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono truncate mt-0.5">
                          {member.email} · {member.phone}
                        </div>
                        <div className="text-xs text-slate-700 dark:text-slate-200 mt-1">
                          Linked Pupils: <span className="font-medium">{linkedNames || 'None linked'}</span>
                        </div>
                      </div>

                      {canManageFamilyRoles && (
                        <div className="flex flex-wrap items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingFamilyUserId(null);
                              } else {
                                setEditingFamilyUserId(member.id);
                                setEditingFamilyLinks(member.linkedStudentIds);
                              }
                            }}
                            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-2.5 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:bg-[#161F33] min-h-[34px] whitespace-nowrap"
                          >
                            {isEditing ? 'Close' : 'Edit Ward Links'}
                          </button>
                          <button
                            type="button"
                            disabled={busyId === member.id}
                            onClick={() => handleToggleSuspendUser(member)}
                            className={`rounded-lg border px-2.5 py-1.5 text-xs font-semibold min-h-[34px] whitespace-nowrap ${
                              isSuspended
                                ? 'border-emerald-300 dark:border-emerald-700/80 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:border-red-300 dark:border-red-700/80 hover:text-red-700 dark:text-red-400'
                            }`}
                          >
                            {isSuspended ? 'Reactivate' : 'Suspend'}
                          </button>
                        </div>
                      )}
                    </div>

                    {isEditing && canManageFamilyRoles && (
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-3 space-y-2.5">
                        <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                          Update Linked Pupils for {member.fullName}
                        </div>
                        <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                          {students.map((s) => (
                            <label
                              key={s.id}
                              className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50 dark:bg-[#161F33]"
                            >
                              <input
                                type={member.role === 'student' ? 'radio' : 'checkbox'}
                                name={`editFam_${member.id}`}
                                checked={editingFamilyLinks.includes(s.id)}
                                onChange={() =>
                                  setEditingFamilyLinks((prev) =>
                                    member.role === 'student'
                                      ? [s.id]
                                      : prev.includes(s.id)
                                        ? prev.filter((x) => x !== s.id)
                                        : [...prev, s.id],
                                  )
                                }
                              />
                              <span className="font-medium text-slate-900 dark:text-white">
                                {s.firstName} {s.lastName}
                              </span>
                              <span className="font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 ml-auto">{s.studentCode}</span>
                            </label>
                          ))}
                        </div>
                        <button
                          type="button"
                          disabled={busyId === member.id}
                          onClick={() => handleSaveFamilyLinks(member)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px]"
                        >
                          Save Linked Pupils
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Family Portal Assignment Form (Locked to Principal & Admin/IT) */}
        <div className="lg:col-span-5">
          {canManageFamilyRoles ? (
            <form
              onSubmit={handleCreateFamilyAccount}
              className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Assign Parent / Student Hub Account</h3>
                <span className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 font-semibold">Authorized Custody</span>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    {role: 'parent', label: 'Parent Portal'},
                    {role: 'student', label: 'Student Tab'},
                  ] as const
                ).map((item) => (
                  <button
                    key={item.role}
                    type="button"
                    onClick={() => {
                      setFamilyRole(item.role);
                      setFamStudentIds([]);
                    }}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold min-h-[38px] whitespace-nowrap ${
                      familyRole === item.role
                        ? 'border-slate-900 dark:border-blue-600 bg-slate-900 dark:bg-blue-600 text-white'
                        : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={famName}
                    onChange={(e) => setFamName(e.target.value)}
                    placeholder={familyRole === 'parent' ? 'e.g. Mr. Kwaku Boateng' : 'e.g. Ama Boateng'}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Login Email</label>
                  <input
                    type="email"
                    required
                    value={famEmail}
                    onChange={(e) => setFamEmail(e.target.value)}
                    placeholder="family@school.edu.gh"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Phone</label>
                  <input
                    type="text"
                    required
                    value={famPhone}
                    onChange={(e) => setFamPhone(e.target.value)}
                    placeholder="0244..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs font-mono min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Initial Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={famPassword}
                    onChange={(e) => setFamPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[38px] dark:bg-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                  {familyRole === 'student' ? 'Link Registered Pupil Profile' : 'Link Registered Wards'}
                </div>
                <div className="max-h-36 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg divide-y divide-slate-100 dark:divide-slate-800">
                  {students.map((s) => (
                    <label
                      key={s.id}
                      className="flex items-center gap-2 px-3 py-1.5 text-xs cursor-pointer hover:bg-slate-50 dark:bg-[#161F33]"
                    >
                      <input
                        type={familyRole === 'student' ? 'radio' : 'checkbox'}
                        name="famLinkStudent"
                        checked={famStudentIds.includes(s.id)}
                        onChange={() =>
                          setFamStudentIds((prev) =>
                            familyRole === 'student'
                              ? [s.id]
                              : prev.includes(s.id)
                                ? prev.filter((x) => x !== s.id)
                                : [...prev, s.id],
                          )
                        }
                      />
                      <span className="font-medium text-slate-900 dark:text-white">
                        {s.firstName} {s.lastName}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 ml-auto">{s.studentCode}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={submittingFamily}
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="w-full rounded-lg px-4 py-2.5 text-xs font-semibold min-h-[42px]"
              >
                {submittingFamily
                  ? 'Assigning Portal Access...'
                  : `Assign ${formatRoleLabel(familyRole)} Account`}
              </button>
            </form>
          ) : (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50 dark:bg-amber-950/40 p-5 space-y-2 text-xs text-amber-950 dark:text-amber-200">
              <div className="flex items-center gap-2 font-bold">
                <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Parent &amp; Student Role Provisioning Locked</span>
              </div>
              <p className="leading-relaxed">
                Per school governance rules, Parent Portal and Student Tab role assignments upon student registration and record updates are restricted exclusively to the <strong>Head / Principal</strong> and <strong>Administrator / IT Office</strong>.
              </p>
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-amber-900 dark:text-amber-200 pt-1">
                <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Signed in as {formatRoleLabel(user.role)} (Read-Only Family Custody)</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
