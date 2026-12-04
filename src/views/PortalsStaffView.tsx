import React, {useCallback, useEffect, useState} from 'react';
import {ShieldAlert, UserCheck, Users} from 'lucide-react';
import {
  type AuthUser,
  SCHOOL_SECTION_ROLES,
  type School,
  type SchoolClass,
  type Student,
  type StudentRestriction,
  type UserRole,
  formatRoleLabel,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {RoleHierarchyWorkspace} from '../components/RoleHierarchyWorkspace';

type SectionRole = Exclude<UserRole, 'school_owner'>;

export const PortalsStaffView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  restrictions: StudentRestriction[];
  onNavigate?: (tab: string) => void;
  onSchoolUpdated?: (school: School) => void;
}> = ({user, school, classes, restrictions, onNavigate, onSchoolUpdated}) => {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [selectedSection, setSelectedSection] = useState<SectionRole>('proprietor');

  const loadData = useCallback(async () => {
    const [usrRes, stuRes] = await Promise.all([
      apiJson<AuthUser[]>('/api/users', {schoolId: school.id, cacheKey: 'school_users'}),
      apiJson<Student[]>('/api/students', {schoolId: school.id, cacheKey: 'students'}),
    ]);
    setUsers(usrRes.data);
    setStudents(stuRes.data);
  }, [school.id]);

  useEffect(() => {
    loadData().catch(() => {});
  }, [loadData]);

  const countForSection = (role: SectionRole): number =>
    users.filter((u) =>
      role === 'proprietor' ? u.role === 'proprietor' || u.role === 'school_owner' : u.role === role,
    ).length;

  const sectionUsers = users.filter((u) =>
    selectedSection === 'proprietor'
      ? u.role === 'proprietor' || u.role === 'school_owner'
      : u.role === selectedSection,
  );

  const activeRestrictionsCount = restrictions.filter((r) => r.isActive).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">7-Section School Portal Architecture</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Inspect all seven operational wings for {school.name} and manage hierarchical role approvals: Proprietor, Head / Principal, Administrator / IT Office, Accounts / Bursary, Teaching Staff, Parent Portal, and Student Tab.
          </p>
        </div>
        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('students')}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[40px] whitespace-nowrap shrink-0"
          >
            <ShieldAlert className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            Student Restrictions ({activeRestrictionsCount} active)
          </button>
        )}
      </div>

      {/* 7 Main Section Selector Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        {SCHOOL_SECTION_ROLES.map((sec, idx) => {
          const isSelected = selectedSection === sec.role;
          const count = countForSection(sec.role);
          return (
            <button
              key={sec.role}
              type="button"
              onClick={() => setSelectedSection(sec.role)}
              style={
                isSelected
                  ? {borderColor: 'var(--brand-primary)', backgroundColor: 'var(--brand-surface)'}
                  : undefined
              }
              className={`rounded-xl border p-4 text-left transition-colors ${
                isSelected ? 'shadow-xs' : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] hover:border-slate-300 dark:border-slate-700'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  SECTION 0{idx + 1}
                </span>
                <span className="font-mono text-xs font-bold text-slate-800 dark:text-slate-100 tabular-nums">
                  {count} account{count === 1 ? '' : 's'}
                </span>
              </div>
              <div className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">{sec.label}</div>
              <p className="mt-1 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{sec.description}</p>
            </button>
          );
        })}
      </div>

      {/* Active Accounts in Selected Section */}
      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-slate-50/70 dark:bg-[#161F33]">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-slate-600 dark:text-slate-300" aria-hidden="true" />
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {formatRoleLabel(selectedSection)} Accounts
            </h2>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500 tabular-nums">{sectionUsers.length} active</span>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {sectionUsers.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">
              No accounts provisioned in the {formatRoleLabel(selectedSection)} section yet.
            </div>
          ) : (
            sectionUsers.map((member) => {
              const memberHolds = restrictions.filter(
                (r) => r.isActive && member.linkedStudentIds.includes(r.studentId),
              );
              return (
                <div key={member.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-slate-900 dark:text-white text-sm">{member.fullName}</span>
                      {member.status === 'suspended' && (
                        <span className="rounded border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-1.5 py-0.5 text-[10px] font-mono font-bold text-red-800 dark:text-red-300">
                          SUSPENDED
                        </span>
                      )}
                      {member.role === 'student' && memberHolds.length > 0 && (
                        <span className="inline-flex items-center gap-1 rounded border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-2 py-0.5 text-[11px] font-semibold text-red-800 dark:text-red-300 whitespace-nowrap">
                          Restricted ({memberHolds[0].category.replace('_', ' ')})
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-300 font-mono mt-0.5 truncate">
                      {member.email} · {member.phone}
                    </div>
                  </div>

                  <div className="text-xs text-slate-600 dark:text-slate-300 shrink-0">
                    {member.assignedClassIds.length > 0 && (
                      <span className="font-medium">
                        {member.assignedClassIds.length} class{member.assignedClassIds.length === 1 ? '' : 'es'}
                      </span>
                    )}
                    {member.linkedStudentIds.length > 0 && (
                      <span className="font-medium">
                        {member.linkedStudentIds.length} linked pupil{member.linkedStudentIds.length === 1 ? '' : 's'}
                      </span>
                    )}
                    {member.assignedClassIds.length === 0 && member.linkedStudentIds.length === 0 && (
                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        <UserCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        School-wide access
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>

      {/* Hierarchical Role Governance & Assignment Workspace */}
      <RoleHierarchyWorkspace
        user={user}
        school={school}
        users={users}
        students={students}
        classes={classes}
        onChanged={loadData}
        onSchoolUpdated={onSchoolUpdated}
      />
    </div>
  );
};
