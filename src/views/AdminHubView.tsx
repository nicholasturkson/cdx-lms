import React, {useCallback, useEffect, useState} from 'react';
import {Bot, Building2, ClipboardCheck, LayoutDashboard, ShieldCheck, UserPlus, Users} from 'lucide-react';
import type {AuthUser, School, SchoolBranch, SchoolClass} from '../../shared/types';
import {apiJson} from '../lib/api';
import {AdminCommandCentrePanel} from '../components/admin/AdminCommandCentrePanel';
import {AdminAdmissionsPanel} from '../components/admin/AdminAdmissionsPanel';
import {AdminStaffHrPanel} from '../components/admin/AdminStaffHrPanel';
import {AdminSpecialistDesksPanel} from '../components/admin/AdminSpecialistDesksPanel';
import {AdminHierarchyBranchesPanel} from '../components/admin/AdminHierarchyBranchesPanel';
import {AdminAiPrivacyAutomationPanel} from '../components/admin/AdminAiPrivacyAutomationPanel';

type AdminHubTab = 'command' | 'admissions' | 'staff_hr' | 'desks' | 'hierarchy' | 'automation';

interface AdminHubViewProps {
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  onNavigate: (tab: string) => void;
}

export const AdminHubView: React.FC<AdminHubViewProps> = ({user, school, classes, onNavigate}) => {
  const [activeTab, setActiveTab] = useState<AdminHubTab>('command');
  const [branches, setBranches] = useState<SchoolBranch[]>([]);

  const loadBranches = useCallback(async () => {
    try {
      const {data} = await apiJson<SchoolBranch[]>('/api/admin/branches', {schoolId: school.id});
      setBranches(data);
    } catch {
      // ignore initial load hiccup
    }
  }, [school.id]);

  useEffect(() => {
    loadBranches();
  }, [loadBranches]);

  const tabs: Array<{id: AdminHubTab; label: string; icon: React.ComponentType<{className?: string}>}> = [
    {id: 'command', label: 'Command Centre', icon: LayoutDashboard},
    {id: 'admissions', label: 'Admissions & Enrolment', icon: UserPlus},
    {id: 'staff_hr', label: 'Staff HR & Recruitment', icon: Users},
    {id: 'desks', label: 'Teaching & Staff Desks', icon: ClipboardCheck},
    {id: 'hierarchy', label: 'Hierarchy & Branches', icon: Building2},
    {id: 'automation', label: 'AI, Automation & Privacy', icon: Bot},
  ];

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="border-b border-slate-200 dark:border-slate-800 pb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white tracking-tight">
            Administration Hub — Operations, Admissions, HR & Branch Hierarchy
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {school.name} ({school.code}) · {branches.length || 1} campus branch(es) · Signed in as{' '}
            <strong className="text-slate-900 dark:text-white">{user.fullName}</strong> ({user.designation || user.role})
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-mono text-emerald-700 dark:text-emerald-400 font-semibold">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            Multi-Campus Tenant Scoped · Act 843 Active
          </span>
        </div>
      </div>

      {/* Main 6-Pillar Horizontal Tab Strip */}
      <nav aria-label="Administration Hub sections" className="flex flex-wrap gap-1.5 border-b border-slate-200 dark:border-slate-800 pb-2.5">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 min-h-[38px] ${
                active
                  ? 'bg-blue-700 text-white dark:bg-blue-600'
                  : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#161F33]'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Active Pillar Content */}
      {activeTab === 'command' && (
        <AdminCommandCentrePanel user={user} school={school} branches={branches} onNavigate={onNavigate} />
      )}
      {activeTab === 'admissions' && (
        <AdminAdmissionsPanel user={user} school={school} classes={classes} branches={branches} onNavigate={onNavigate} />
      )}
      {activeTab === 'staff_hr' && (
        <AdminStaffHrPanel user={user} school={school} branches={branches} onNavigate={onNavigate} />
      )}
      {activeTab === 'desks' && (
        <AdminSpecialistDesksPanel
          user={user}
          school={school}
          classes={classes}
          branches={branches}
          onNavigate={onNavigate}
          onSwitchAdminTab={(t) => setActiveTab(t as AdminHubTab)}
        />
      )}
      {activeTab === 'hierarchy' && (
        <AdminHierarchyBranchesPanel user={user} school={school} onBranchesChanged={loadBranches} />
      )}
      {activeTab === 'automation' && (
        <AdminAiPrivacyAutomationPanel user={user} school={school} />
      )}
    </div>
  );
};
