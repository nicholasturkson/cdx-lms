import React, {useCallback, useEffect, useState} from 'react';
import {Building2, GitBranch, Network, Shield, UserCheck} from 'lucide-react';
import {
  ADMIN_PERMISSION_KEYS,
  STAFF_DESIGNATION_CATALOG,
  type OrgHierarchyNode,
  type School,
  type SchoolBranch,
  type UserRole,
} from '../../../shared/types';
import {apiJson} from '../../lib/api';

interface HierarchyBranchesProps {
  user: {id: string; fullName: string; role: UserRole};
  school: School;
  onBranchesChanged: () => void;
}

export const AdminHierarchyBranchesPanel: React.FC<HierarchyBranchesProps> = ({user, school, onBranchesChanged}) => {
  const [branches, setBranches] = useState<SchoolBranch[]>([]);
  const [nodes, setNodes] = useState<OrgHierarchyNode[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [editBranchId, setEditBranchId] = useState<string>('');
  const [editDesignation, setEditDesignation] = useState<string>('');
  const [editDepartment, setEditDepartment] = useState<string>('');
  const [editReportsTo, setEditReportsTo] = useState<string>('');
  const [editPermissions, setEditPermissions] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // New branch form
  const [brCode, setBrCode] = useState('');
  const [brName, setBrName] = useState('');
  const [brType, setBrType] = useState<SchoolBranch['campusType']>('Annex Campus');
  const [brAddr, setBrAddr] = useState('');
  const [brCap, setBrCap] = useState('250');

  const isLeadership = ['proprietor', 'head_principal', 'school_admin', 'school_owner'].includes(user.role);

  const loadData = useCallback(async () => {
    try {
      const [br, org] = await Promise.all([
        apiJson<SchoolBranch[]>('/api/admin/branches', {schoolId: school.id}),
        apiJson<OrgHierarchyNode[]>('/api/admin/hierarchy', {schoolId: school.id}),
      ]);
      setBranches(br.data);
      setNodes(org.data);
      if (org.data.length > 0 && !selectedUserId) {
        const first = org.data[0];
        setSelectedUserId(first.userId);
        setEditBranchId(first.branchId ?? '');
        setEditDesignation(first.designation);
        setEditDepartment(first.department);
        setEditReportsTo(first.reportsToUserId ?? '');
        setEditPermissions(first.permissions);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load branch & hierarchy data');
    }
  }, [school.id, selectedUserId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSelectStaff = (node: OrgHierarchyNode) => {
    setSelectedUserId(node.userId);
    setEditBranchId(node.branchId ?? '');
    setEditDesignation(node.designation);
    setEditDepartment(node.department);
    setEditReportsTo(node.reportsToUserId ?? '');
    setEditPermissions(node.permissions);
    setFeedback('');
    setErrorMsg('');
  };

  const handleCreateBranch = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setFeedback('');
    try {
      await apiJson('/api/admin/branches', {
        method: 'POST',
        body: {
          code: brCode,
          name: brName,
          campusType: brType,
          address: brAddr,
          capacity: Number(brCap) || 250,
          headUserId: nodes[0]?.userId ?? null,
        },
      });
      setBrCode('');
      setBrName('');
      setBrAddr('');
      setFeedback('New campus branch created and linked to school tenant.');
      await loadData();
      onBranchesChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to create branch');
    }
  };

  const handleSaveStaffHierarchy = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUserId) return;
    setErrorMsg('');
    setFeedback('');
    try {
      await apiJson(`/api/admin/hierarchy/users/${selectedUserId}`, {
        method: 'PATCH',
        body: {
          branchId: editBranchId || null,
          designation: editDesignation,
          department: editDepartment,
          reportsToUserId: editReportsTo || null,
          permissions: editPermissions,
        },
      });
      setFeedback('Updated reporting line, campus branch, designation, and RBAC permissions.');
      await loadData();
      onBranchesChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update staff hierarchy');
    }
  };

  const togglePermission = (perm: string) => {
    setEditPermissions((prev) => (prev.includes(perm) ? prev.filter((p) => p !== perm) : [...prev, perm]));
  };

  // Build simple parent -> children reporting levels for visual org tree
  const rootNodes = nodes.filter((n) => !n.reportsToUserId || !nodes.some((p) => p.userId === n.reportsToUserId));
  const childrenOf = (supervisorId: string) => nodes.filter((n) => n.reportsToUserId === supervisorId);

  const renderTreeBranch = (node: OrgHierarchyNode, depth = 0): React.ReactNode => {
    const kids = childrenOf(node.userId);
    return (
      <div key={node.userId} className={depth > 0 ? 'ml-5 pl-3 border-l border-slate-200 dark:border-slate-700 mt-2' : 'mt-2'}>
        <button
          type="button"
          onClick={() => handleSelectStaff(node)}
          className={`w-full text-left rounded-lg border px-3 py-2 text-xs transition-colors ${
            selectedUserId === node.userId
              ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-blue-500'
              : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:bg-slate-50 dark:hover:bg-[#161F33]'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-bold text-slate-950 dark:text-white">{node.fullName}</span>
            <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400">
              {node.branchName} · {node.directReportsCount} direct reports
            </span>
          </div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            {node.designation || node.role} · {node.department || 'School-Wide'}
            {node.reportsToName ? ` · Reports to ${node.reportsToName}` : ' · Top Executive'}
          </div>
        </button>
        {kids.map((kid) => renderTreeBranch(kid, depth + 1))}
      </div>
    );
  };

  return (
    <div className="space-y-5">
      {errorMsg && (
        <div role="alert" className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-2.5 text-xs font-medium text-red-800 dark:text-red-200">
          {errorMsg}
        </div>
      )}
      {feedback && (
        <div role="status" className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {/* Multi-Campus Branches Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <Building2 className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Multi-Campus School Branches ({branches.length})
          </h3>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          {branches.map((b) => {
            const utilPct = b.capacity > 0 ? Math.min(100, Math.round((b.studentCount / b.capacity) * 100)) : 0;
            return (
              <div key={b.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-blue-700 dark:text-blue-400">{b.code}</span>
                  <span className="font-mono text-[11px] uppercase font-semibold text-slate-500 dark:text-slate-400">{b.campusType}</span>
                </div>
                <div className="text-sm font-bold text-slate-950 dark:text-white">{b.name}</div>
                <div className="text-slate-500 dark:text-slate-400">{b.address}</div>
                <div className="text-[11px] text-slate-600 dark:text-slate-300">
                  Head: <strong>{b.headName}</strong> · Staff: <strong className="font-mono">{b.staffCount}</strong> · Learners:{' '}
                  <strong className="font-mono">{b.studentCount}/{b.capacity}</strong> ({utilPct}%)
                </div>
              </div>
            );
          })}
        </div>

        {isLeadership && (
          <form onSubmit={handleCreateBranch} className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
            <input required value={brCode} onChange={(e) => setBrCode(e.target.value)} placeholder="Code (WEST-02)" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 font-mono text-slate-900 dark:text-white" />
            <input required value={brName} onChange={(e) => setBrName(e.target.value)} placeholder="Campus Name" className="sm:col-span-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
            <select value={brType} onChange={(e) => setBrType(e.target.value as SchoolBranch['campusType'])} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
              <option value="Main Campus">Main Campus</option>
              <option value="Annex Campus">Annex Campus</option>
              <option value="TVET Wing">TVET Wing</option>
              <option value="Boarding Campus">Boarding Campus</option>
            </select>
            <input required value={brAddr} onChange={(e) => setBrAddr(e.target.value)} placeholder="Address / City" className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
            <div className="flex gap-1.5">
              <input type="number" value={brCap} onChange={(e) => setBrCap(e.target.value)} placeholder="Cap" className="w-20 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-2 font-mono text-slate-900 dark:text-white" />
              <button type="submit" className="flex-1 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold px-3 py-2 whitespace-nowrap">
                Add Branch
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Org Hierarchy Tree + Inline Assignment & RBAC Editor */}
      <div className="grid grid-cols-1 lg:grid-cols-5 gap-4">
        <div className="lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <Network className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Organizational Reporting Hierarchy ({nodes.length} Staff)
          </h3>
          <div>{rootNodes.map((r) => renderTreeBranch(r, 0))}</div>
        </div>

        <form onSubmit={handleSaveStaffHierarchy} className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 text-xs">
          <h3 className="text-sm font-bold text-slate-950 dark:text-white flex items-center gap-2">
            <GitBranch className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            Assign Reporting Line, Branch & RBAC
          </h3>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Staff Member</label>
            <select
              value={selectedUserId}
              onChange={(e) => {
                const found = nodes.find((n) => n.userId === e.target.value);
                if (found) handleSelectStaff(found);
              }}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white"
            >
              {nodes.map((n) => (
                <option key={n.userId} value={n.userId}>{n.fullName} ({n.role})</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Campus Branch</label>
            <select value={editBranchId} onChange={(e) => setEditBranchId(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
              <option value="">School-Wide (All Branches)</option>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Official Designation</label>
            <select value={editDesignation} onChange={(e) => setEditDesignation(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
              {STAFF_DESIGNATION_CATALOG.map((item) => (
                <option key={item.designation} value={item.designation}>
                  {item.designation} ({item.wing})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Department / Wing</label>
            <input value={editDepartment} onChange={(e) => setEditDepartment(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white" />
          </div>
          <div>
            <label className="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Reports To (Line Supervisor)</label>
            <select value={editReportsTo} onChange={(e) => setEditReportsTo(e.target.value)} className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-slate-900 dark:text-white">
              <option value="">Top Executive (No Line Supervisor)</option>
              {nodes
                .filter((n) => n.userId !== selectedUserId)
                .map((n) => (
                  <option key={n.userId} value={n.userId}>{n.fullName} — {n.designation || n.role}</option>
                ))}
            </select>
          </div>

          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              Granular RBAC Permissions
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {ADMIN_PERMISSION_KEYS.map((perm) => (
                <label key={perm} className="flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    disabled={!isLeadership}
                    checked={editPermissions.includes(perm)}
                    onChange={() => togglePermission(perm)}
                  />
                  <span className="font-mono">{perm.replace(/_/g, ' ')}</span>
                </label>
              ))}
            </div>
          </div>

          {isLeadership && (
            <button type="submit" className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 text-white font-semibold py-2">
              <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
              Save Hierarchy & RBAC Assignment
            </button>
          )}
        </form>
      </div>
    </div>
  );
};
