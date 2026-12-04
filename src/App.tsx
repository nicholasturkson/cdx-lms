import React, {useCallback, useEffect, useState} from 'react';
import {
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CheckSquare,
  ClipboardCheck,
  CloudUpload,
  Cog,
  CreditCard,
  Download,
  Eye,
  EyeOff,
  FileText,
  GraduationCap,
  HeartHandshake,
  KeyRound,
  LayoutDashboard,
  Library,
  Lock,
  LogOut,
  Menu,
  MessageSquare,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import {
  formatRoleLabel,
  isProprietorRole,
  type AuthUser,
  type School,
  type SchoolClass,
  type StudentRestriction,
} from '../shared/types';
import {apiJson, flushOutboxQueue, setAuthToken, subscribeSchoolEvents} from './lib/api';
import {downloadGooglePasswordManagerCsv, saveCredentialsToBrowserPasswordManager} from './lib/credentialManager';
import {ToneToggle} from './lib/interfaceTheme';
import {listOutbox} from './lib/offlineStore';
import {useOnlineStatus} from './lib/usePWAInstall';
import {OfflineIndicator, PWAInstallButton} from './components/PWAControls';
import {SchoolLogo} from './components/SchoolLogo';
import {AuthView} from './views/AuthView';
import {LandingView, type PortalEntryMode} from './views/LandingView';
import {DashboardView} from './views/DashboardView';
import {SchoolBrandingView} from './views/SchoolBrandingView';
import {StudentsImportView} from './views/StudentsImportView';
import {AttendanceView} from './views/AttendanceView';
import {FeesMomoView} from './views/FeesMomoView';
import {GradingReportView} from './views/GradingReportView';
import {WeeklyReportsView} from './views/WeeklyReportsView';
import {P2AcademicsView} from './views/P2AcademicsView';
import {P3GovernanceView} from './views/P3GovernanceView';
import {PortalsStaffView} from './views/PortalsStaffView';
import {LibraryView} from './views/LibraryView';
import {ParentHubView} from './views/ParentHubView';
import {ProprietorHubView} from './views/ProprietorHubView';
import {TeachersHubView} from './views/TeachersHubView';
import {BursaryHubView} from './views/BursaryHubView';
import {AdminHubView} from './views/AdminHubView';
import {PayrollWorkflowPanel} from './components/PayrollWorkflowPanel';

type NavTab =
  | 'proprietor_hub'
  | 'admin_hub'
  | 'parent_hub'
  | 'teacher_hub'
  | 'bursary_hub'
  | 'dashboard'
  | 'portals'
  | 'students'
  | 'attendance'
  | 'fees'
  | 'payroll'
  | 'grades'
  | 'library'
  | 'weekly'
  | 'branding'
  | 'academics'
  | 'governance';

interface NavItem {
  id: NavTab;
  label: string;
  phase: 'P1 Core' | 'P2 Academics' | 'P3 Governance';
  icon: React.ComponentType<{className?: string}>;
  roles: Array<AuthUser['role']>;
}

const NAV_ITEMS: NavItem[] = [
  {
    id: 'proprietor_hub',
    label: 'Proprietor Hub',
    phase: 'P1 Core',
    icon: Briefcase,
    roles: ['proprietor', 'school_owner', 'school_admin'],
  },
  {
    id: 'admin_hub',
    label: 'Administration Hub',
    phase: 'P1 Core',
    icon: Building2,
    roles: ['school_admin', 'head_principal', 'proprietor', 'school_owner', 'bursar'],
  },
  {
    id: 'parent_hub',
    label: 'Parent Hub',
    phase: 'P1 Core',
    icon: HeartHandshake,
    roles: ['parent'],
  },
  {
    id: 'teacher_hub',
    label: 'Teachers Hub',
    phase: 'P1 Core',
    icon: ClipboardCheck,
    roles: ['teacher', 'head_principal', 'school_admin', 'proprietor', 'school_owner'],
  },
  {
    id: 'bursary_hub',
    label: 'Accounts / Bursary',
    phase: 'P1 Core',
    icon: Wallet,
    roles: ['bursar', 'proprietor', 'school_owner', 'school_admin', 'head_principal'],
  },
  {
    id: 'dashboard',
    label: 'Dashboard',
    phase: 'P1 Core',
    icon: LayoutDashboard,
    roles: ['proprietor', 'head_principal', 'bursar', 'teacher', 'proctor', 'school_admin', 'parent', 'student', 'school_owner'],
  },
  {
    id: 'portals',
    label: '7 Sections & Staff',
    phase: 'P1 Core',
    icon: Building2,
    roles: ['proprietor', 'head_principal', 'bursar', 'school_admin', 'school_owner'],
  },
  {
    id: 'students',
    label: 'Students & Import',
    phase: 'P1 Core',
    icon: Users,
    roles: ['proprietor', 'head_principal', 'bursar', 'teacher', 'school_admin', 'parent', 'school_owner'],
  },
  {
    id: 'attendance',
    label: 'Offline Roll Call',
    phase: 'P1 Core',
    icon: CheckSquare,
    roles: ['proprietor', 'head_principal', 'teacher', 'proctor', 'school_admin', 'school_owner'],
  },
  {
    id: 'fees',
    label: 'Fees & MoMo',
    phase: 'P1 Core',
    icon: CreditCard,
    roles: ['proprietor', 'head_principal', 'bursar', 'school_admin', 'parent', 'school_owner'],
  },
  {
    id: 'payroll',
    label: 'Payroll & SSNIT',
    phase: 'P1 Core',
    icon: Calculator,
    roles: ['proprietor', 'head_principal', 'school_admin', 'bursar', 'school_owner'],
  },
  {
    id: 'grades',
    label: 'Grades & PDF Cards',
    phase: 'P1 Core',
    icon: FileText,
    roles: ['proprietor', 'head_principal', 'teacher', 'proctor', 'school_admin', 'parent', 'student', 'school_owner'],
  },
  {
    id: 'weekly',
    label: 'Weekly Reports',
    phase: 'P1 Core',
    icon: MessageSquare,
    roles: ['proprietor', 'head_principal', 'teacher', 'school_admin', 'parent', 'school_owner'],
  },
  {
    id: 'branding',
    label: 'School Profile & Classes',
    phase: 'P1 Core',
    icon: Cog,
    roles: ['proprietor', 'head_principal', 'school_admin', 'school_owner'],
  },
  {
    id: 'library',
    label: 'Library',
    phase: 'P2 Academics',
    icon: Library,
    roles: ['proprietor', 'head_principal', 'teacher', 'school_admin', 'parent', 'student', 'school_owner'],
  },
  {
    id: 'academics',
    label: 'Timetable & Homework',
    phase: 'P2 Academics',
    icon: BookOpen,
    roles: ['proprietor', 'head_principal', 'teacher', 'proctor', 'school_admin', 'parent', 'student', 'school_owner'],
  },
  {
    id: 'governance',
    label: 'Audit & Act 843',
    phase: 'P3 Governance',
    icon: ShieldCheck,
    roles: ['proprietor', 'head_principal', 'bursar', 'school_admin', 'school_owner'],
  },
];

export default function App() {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [showPortalAuth, setShowPortalAuth] = useState(false);
  const [portalEntryMode, setPortalEntryMode] = useState<PortalEntryMode>('sandbox');
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [restrictions, setRestrictions] = useState<StudentRestriction[]>([]);
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [pendingOutboxCount, setPendingOutboxCount] = useState(0);
  const [syncNotice, setSyncNotice] = useState('');
  const [sessionPasswordHint, setSessionPasswordHint] = useState('');
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [savePassInput, setSavePassInput] = useState('');
  const [currentPasswordInput, setCurrentPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showModalPasswords, setShowModalPasswords] = useState(false);
  const [saveAfterChange, setSaveAfterChange] = useState(true);
  const [passwordModalBusy, setPasswordModalBusy] = useState(false);
  const [passwordModalError, setPasswordModalError] = useState('');
  const [passwordModalSuccess, setPasswordModalSuccess] = useState('');
  const isOnline = useOnlineStatus();

  const refreshOutboxCount = useCallback(async (schoolId: string) => {
    const items = await listOutbox(schoolId);
    setPendingOutboxCount(items.length);
  }, []);

  const loadClasses = useCallback(async (schoolId: string) => {
    const {data} = await apiJson<SchoolClass[]>('/api/classes', {
      schoolId,
      cacheKey: 'classes',
    });
    setClasses(data);
  }, []);

  const loadRestrictions = useCallback(async (schoolId: string) => {
    const {data} = await apiJson<StudentRestriction[]>('/api/student-restrictions', {
      schoolId,
      cacheKey: 'student_restrictions',
    });
    setRestrictions(data);
  }, []);

  const handleAuthenticated = useCallback(
    (nextUser: AuthUser, nextSchool: School, initialTab: NavTab = 'dashboard', sessionPassword?: string) => {
      setUser(nextUser);
      setSchool(nextSchool);
      setSessionPasswordHint(sessionPassword ?? '');
      const resolvedTab =
        nextUser.role === 'parent' && initialTab === 'dashboard'
          ? 'parent_hub'
          : nextUser.role === 'teacher' && initialTab === 'dashboard'
            ? 'teacher_hub'
            : nextUser.role === 'bursar' && initialTab === 'dashboard'
              ? 'bursary_hub'
              : (nextUser.role === 'school_admin' || nextUser.role === 'head_principal') && initialTab === 'dashboard'
                ? 'admin_hub'
                : isProprietorRole(nextUser.role) && initialTab === 'dashboard'
                  ? 'proprietor_hub'
                  : initialTab;
      setActiveTab(resolvedTab);
      loadClasses(nextSchool.id).catch(() => {});
      loadRestrictions(nextSchool.id).catch(() => {});
      refreshOutboxCount(nextSchool.id).catch(() => {});
    },
    [loadClasses, loadRestrictions, refreshOutboxCount],
  );

  const openPasswordModal = () => {
    setSavePassInput(sessionPasswordHint);
    setCurrentPasswordInput(sessionPasswordHint);
    setNewPasswordInput('');
    setConfirmPasswordInput('');
    setPasswordModalError('');
    setPasswordModalSuccess('');
    setPasswordModalOpen(true);
  };

  const handleSaveCurrentToGooglePm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPasswordModalError('');
    setPasswordModalSuccess('');
    if (!savePassInput.trim()) {
      setPasswordModalError('Enter the password you want to save to Google Password Manager.');
      return;
    }
    const res = await saveCredentialsToBrowserPasswordManager({
      username: user.email,
      password: savePassInput,
      displayName: user.fullName,
    });
    setSessionPasswordHint(savePassInput);
    setPasswordModalSuccess(res.message);
  };

  const handleExportCurrentAccountCsv = () => {
    if (!user || !school) return;
    if (!savePassInput.trim()) {
      setPasswordModalError('Enter your password above before exporting the Google Password CSV.');
      return;
    }
    downloadGooglePasswordManagerCsv([
      {
        label: `${school.code} · ${user.fullName}`,
        username: user.email,
        password: savePassInput,
      },
    ]);
    setPasswordModalSuccess(
      'Downloaded codex-lms-google-passwords.csv — import into Chrome Password Manager or passwords.google.com.',
    );
  };

  const handleUpdateAccountPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setPasswordModalError('');
    setPasswordModalSuccess('');
    if (newPasswordInput.length < 6) {
      setPasswordModalError('New password must be at least 6 characters.');
      return;
    }
    if (newPasswordInput !== confirmPasswordInput) {
      setPasswordModalError('New password and confirmation do not match.');
      return;
    }
    setPasswordModalBusy(true);
    try {
      await apiJson<{updated: boolean; email: string}>('/api/auth/change-password', {
        method: 'POST',
        body: {
          currentPassword: currentPasswordInput,
          newPassword: newPasswordInput,
        },
      });
      setSessionPasswordHint(newPasswordInput);
      setSavePassInput(newPasswordInput);
      let extraMsg = '';
      if (saveAfterChange) {
        const res = await saveCredentialsToBrowserPasswordManager({
          username: user.email,
          password: newPasswordInput,
          displayName: user.fullName,
        });
        extraMsg = ` ${res.message}`;
      }
      setCurrentPasswordInput(newPasswordInput);
      setNewPasswordInput('');
      setConfirmPasswordInput('');
      setPasswordModalSuccess(`Account password updated cleanly.${extraMsg}`);
    } catch (err) {
      setPasswordModalError(err instanceof Error ? err.message : 'Unable to update password');
    } finally {
      setPasswordModalBusy(false);
    }
  };

  const handleSignOut = () => {
    setAuthToken(null);
    setUser(null);
    setSchool(null);
    setClasses([]);
    setRestrictions([]);
    setSyncNotice('');
    setSessionPasswordHint('');
    setPasswordModalOpen(false);
    setShowPortalAuth(true);
  };

  const handleSyncOutbox = useCallback(async () => {
    if (!school) return;
    const res = await flushOutboxQueue(school.id);
    await refreshOutboxCount(school.id);
    if (res.synced > 0) {
      setSyncNotice(`Synced ${res.synced} queued offline change(s) to server.`);
    } else if (res.conflicts.length > 0) {
      setSyncNotice(`${res.conflicts.length} offline edit(s) have concurrent conflicts. Open Offline Roll Call to resolve.`);
    }
  }, [school, refreshOutboxCount]);

  useEffect(() => {
    if (isOnline && school && pendingOutboxCount > 0) {
      handleSyncOutbox().catch(() => {});
    }
  }, [isOnline, school, pendingOutboxCount, handleSyncOutbox]);

  useEffect(() => {
    if (!user || !school || !isOnline) return;
    const unsubscribe = subscribeSchoolEvents((event, rawPayload) => {
      if (event === 'snapshot') {
        const payload = rawPayload as {restrictions?: StudentRestriction[]};
        if (Array.isArray(payload?.restrictions)) {
          setRestrictions(payload.restrictions);
        }
      } else if (event === 'restriction_updated') {
        loadRestrictions(school.id).catch(() => {});
        const payload = rawPayload as {studentId?: string; isActive?: boolean; reason?: string};
        if (user.role === 'student' && payload?.studentId && user.linkedStudentIds.includes(payload.studentId)) {
          setSyncNotice(
            payload.isActive
              ? `Real-time restriction placed on your Student Tab: ${payload.reason ?? 'Contact administration.'}`
              : 'Your Student Tab restriction has been lifted in real time.',
          );
        }
      }
    });
    return () => {
      unsubscribe();
    };
  }, [user, school, isOnline, loadRestrictions]);

  const handleQuickLaunchDemo = useCallback(
    async (userId: string, targetTab?: string) => {
      try {
        const {data} = await apiJson<{token: string; user: AuthUser; school: School}>('/api/auth/sandbox-switch', {
          method: 'POST',
          body: {userId},
        });
        setAuthToken(data.token);
        handleAuthenticated(data.user, data.school, (targetTab as NavTab) ?? 'dashboard');
      } catch {
        setPortalEntryMode('sandbox');
        setShowPortalAuth(true);
      }
    },
    [handleAuthenticated],
  );

  if (!user || !school) {
    if (!showPortalAuth) {
      return (
        <LandingView
          onEnterPortal={(entryMode) => {
            setPortalEntryMode(entryMode);
            setShowPortalAuth(true);
          }}
          onQuickLaunchDemo={handleQuickLaunchDemo}
        />
      );
    }
    return (
      <AuthView
        initialMode={portalEntryMode}
        onBackToHome={() => setShowPortalAuth(false)}
        onAuthenticated={handleAuthenticated}
      />
    );
  }

  const allowedNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const phases = ['P1 Core', 'P2 Academics', 'P3 Governance'] as const;
  const mobileTabs = allowedNav.slice(0, 4);

  const activeStudentRestrictions =
    user.role === 'student'
      ? restrictions.filter(
          (r) => r.isActive && (user.linkedStudentIds.length === 0 || user.linkedStudentIds.includes(r.studentId)),
        )
      : [];
  const fullPortalLock = activeStudentRestrictions.find((r) => r.blockPortal);

  return (
    <div className="min-h-screen bg-[var(--ui-bg)] text-[var(--ui-text)] flex flex-col lg:flex-row transition-colors duration-200">
      {/* Desktop Modular SIS Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] no-print">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
          <SchoolLogo
            logoUrl={school.logoUrl}
            schoolName={school.name}
            sizeClass="w-10 h-10"
            isTvet={school.levels.includes('TVET')}
          />
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-950 dark:text-white truncate">{school.name}</div>
            <div className="text-xs text-slate-500 dark:text-slate-400 truncate italic">“{school.motto}”</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto p-3 space-y-5" aria-label="Primary modules">
          {phases.map((phase) => {
            const items = allowedNav.filter((i) => i.phase === phase);
            if (items.length === 0) return null;
            return (
              <div key={phase} className="space-y-1">
                <div className="px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400 dark:text-slate-500">
                  {phase}
                </div>
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm transition-colors min-h-[42px] ${
                        active
                          ? 'bg-blue-50 text-blue-700 font-semibold dark:bg-blue-950/70 dark:text-blue-300'
                          : 'font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-slate-800/80 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </nav>

        <div className="p-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <ToneToggle compact className="w-full justify-between" />
          <div className="px-2">
            <div className="text-xs font-semibold text-slate-950 dark:text-white truncate">{user.fullName}</div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {formatRoleLabel(user.role)} · {school.code}
            </div>
          </div>
          <button
            type="button"
            onClick={openPasswordModal}
            className="w-full flex items-center gap-2 rounded-lg border border-blue-200 dark:border-blue-800/80 bg-blue-50/70 dark:bg-blue-950/40 px-3 py-2 text-xs font-semibold text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 min-h-[38px] transition-colors whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Password &amp; G-Save
          </button>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 min-h-[40px] transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            Switch School / Sign Out
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Bar (3 zones, <= 56px mobile height) */}
        <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-xs px-4 sm:px-6 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Open module menu"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
            <div className="flex items-center gap-2.5 min-w-0 lg:hidden">
              <SchoolLogo
                logoUrl={school.logoUrl}
                schoolName={school.name}
                sizeClass="w-8 h-8"
                isTvet={school.levels.includes('TVET')}
              />
              <span className="text-sm font-bold text-slate-950 dark:text-white truncate">{school.name}</span>
            </div>
            <div className="hidden lg:flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 truncate">
              <GraduationCap className="w-4 h-4 shrink-0 text-blue-700 dark:text-amber-400" aria-hidden="true" />
              <span className="font-semibold text-slate-900 dark:text-slate-100">{school.code}</span>
              <span>·</span>
              <span>{school.activeTerm}</span>
              <span>·</span>
              <span className="truncate">{school.motto}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <ToneToggle compact />
            {pendingOutboxCount > 0 && (
              <button
                type="button"
                onClick={handleSyncOutbox}
                className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white min-h-[38px]"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                Sync ({pendingOutboxCount})
              </button>
            )}
            <PWAInstallButton />
            <button
              type="button"
              onClick={openPasswordModal}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Password and Google Save"
              title="Password & Google Password Manager"
            >
              <KeyRound className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleSignOut}
              className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              aria-label="Sign out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Mobile Slide-Down Drawer */}
        {mobileMenuOpen && (
          <div className="lg:hidden border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-4 py-3 space-y-1 no-print">
            {allowedNav.map((item) => {
              const Icon = item.icon;
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveTab(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium min-h-[44px] ${
                    active
                      ? 'bg-blue-50 text-blue-700 font-semibold dark:bg-blue-950/70 dark:text-blue-300'
                      : 'text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-4 h-4" aria-hidden="true" />
                  <span>{item.label}</span>
                  <span className="ml-auto text-[11px] text-slate-400 dark:text-slate-500">{item.phase}</span>
                </button>
              );
            })}
          </div>
        )}

        <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 lg:pb-10">
          {syncNotice && (
            <div className="mb-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-4 py-2.5 text-xs font-medium text-blue-950 dark:text-blue-200 flex items-center justify-between gap-2 no-print">
              <span>{syncNotice}</span>
              <button type="button" onClick={() => setSyncNotice('')} className="underline">
                Dismiss
              </button>
            </div>
          )}

          {user.role === 'student' && activeStudentRestrictions.length > 0 && activeTab !== 'dashboard' && (
            <div className="mb-4 rounded-xl border border-amber-300 dark:border-amber-700/70 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-950 dark:text-amber-200 flex items-start gap-2.5 no-print">
              <Lock className="w-4 h-4 shrink-0 mt-0.5 text-amber-700 dark:text-amber-400" aria-hidden="true" />
              <div>
                <div className="font-bold">Real-Time Student Restriction Active</div>
                <div className="mt-0.5">{activeStudentRestrictions.map((r) => r.reason).join(' · ')}</div>
              </div>
            </div>
          )}

          {fullPortalLock && (activeTab === 'grades' || activeTab === 'library' || activeTab === 'academics') ? (
            <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 p-6 space-y-3">
              <div className="flex items-center gap-2 text-red-900 dark:text-red-200 font-bold text-base">
                <Lock className="w-5 h-5" aria-hidden="true" />
                <span>Student Tab Restricted</span>
              </div>
              <p className="text-sm text-red-900 dark:text-red-200">{fullPortalLock.reason}</p>
              <p className="text-xs text-red-800 dark:text-red-300">
                Hold category: <span className="capitalize">{fullPortalLock.category.replace('_', ' ')}</span> · Issued by{' '}
                {fullPortalLock.restrictedByName}. Contact Accounts / Bursary or the Head / Principal to lift this hold.
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('dashboard')}
                className="rounded-lg border border-red-300 dark:border-red-700 bg-white dark:bg-slate-900 px-4 py-2 text-xs font-semibold text-red-900 dark:text-red-200 min-h-[40px]"
              >
                Return to Student Dashboard
              </button>
            </div>
          ) : (
            <>
              {activeTab === 'proprietor_hub' && (
                <ProprietorHubView
                  user={user}
                  school={school}
                  classes={classes}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                  onSchoolUpdated={(updated) => setSchool(updated)}
                />
              )}
              {activeTab === 'admin_hub' && (
                <AdminHubView
                  user={user}
                  school={school}
                  classes={classes}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                />
              )}
              {activeTab === 'parent_hub' && (
                <ParentHubView user={user} school={school} restrictions={restrictions} />
              )}
              {activeTab === 'teacher_hub' && (
                <TeachersHubView
                  user={user}
                  school={school}
                  classes={classes}
                  restrictions={restrictions}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                />
              )}
              {activeTab === 'bursary_hub' && (
                <BursaryHubView
                  user={user}
                  school={school}
                  onSchoolUpdated={(updated) => setSchool(updated)}
                  onOutboxChanged={() => refreshOutboxCount(school.id)}
                />
              )}
              {activeTab === 'dashboard' && (
                <DashboardView
                  user={user}
                  school={school}
                  restrictions={restrictions}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                />
              )}
              {activeTab === 'portals' && (
                <PortalsStaffView
                  user={user}
                  school={school}
                  classes={classes}
                  restrictions={restrictions}
                  onNavigate={(t) => setActiveTab(t as NavTab)}
                  onSchoolUpdated={(updated) => setSchool(updated)}
                />
              )}
              {activeTab === 'branding' && (
                <SchoolBrandingView
                  school={school}
                  classes={classes}
                  canEdit={isProprietorRole(user.role)}
                  onSchoolUpdated={(updated) => setSchool(updated)}
                  onClassesChanged={() => loadClasses(school.id)}
                />
              )}
              {activeTab === 'students' && (
                <StudentsImportView
                  user={user}
                  school={school}
                  classes={classes}
                  restrictions={restrictions}
                  onRestrictionsChanged={() => loadRestrictions(school.id)}
                  onClassesChanged={() => loadClasses(school.id)}
                />
              )}
              {activeTab === 'attendance' && (
                <AttendanceView
                  user={user}
                  school={school}
                  classes={classes}
                  onOutboxChanged={() => refreshOutboxCount(school.id)}
                />
              )}
              {activeTab === 'fees' && <FeesMomoView user={user} school={school} />}
              {activeTab === 'payroll' && <PayrollWorkflowPanel user={user} school={school} standalone />}
              {activeTab === 'grades' && (
                <GradingReportView
                  user={user}
                  school={school}
                  classes={classes}
                  restrictions={restrictions}
                  onSchoolUpdated={(updated) => setSchool(updated)}
                  onOutboxChanged={() => refreshOutboxCount(school.id)}
                />
              )}
              {activeTab === 'library' && (
                <LibraryView user={user} school={school} restrictions={restrictions} />
              )}
              {activeTab === 'weekly' && <WeeklyReportsView user={user} school={school} />}
              {activeTab === 'academics' && (
                <P2AcademicsView user={user} school={school} classes={classes} restrictions={restrictions} />
              )}
              {activeTab === 'governance' && <P3GovernanceView school={school} />}
            </>
          )}
        </main>

        {/* Mobile Bottom Thumb Bar (<= 56px) */}
        <nav
          aria-label="Mobile quick navigation"
          className="lg:hidden fixed bottom-0 left-0 right-0 z-40 h-14 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid grid-cols-4 no-print"
        >
          {mobileTabs.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold min-h-[44px] ${
                  active ? 'text-blue-700 dark:text-blue-400' : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" aria-hidden="true" />
                <span className="truncate max-w-[72px]">{item.label.split(' ')[0]}</span>
              </button>
            );
          })}
        </nav>

        <OfflineIndicator pendingCount={pendingOutboxCount} />

        {passwordModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="password-modal-title"
            className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 no-print"
          >
            <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] shadow-2xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <KeyRound className="w-5 h-5 text-blue-700 dark:text-amber-400 shrink-0" aria-hidden="true" />
                  <div className="min-w-0">
                    <h2 id="password-modal-title" className="text-sm font-bold text-slate-950 dark:text-white truncate">
                      Password &amp; Google Password Manager
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {user.email} · {school.code}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setPasswordModalOpen(false)}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  aria-label="Close password modal"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-5 max-h-[82vh] overflow-y-auto">
                {passwordModalError && (
                  <div
                    role="alert"
                    className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:text-red-200"
                  >
                    {passwordModalError}
                  </div>
                )}
                {passwordModalSuccess && (
                  <div
                    role="status"
                    className="rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-3.5 py-2.5 text-xs font-medium text-blue-950 dark:text-blue-200"
                  >
                    {passwordModalSuccess}
                  </div>
                )}

                <form method="post" autoComplete="on" onSubmit={handleSaveCurrentToGooglePm} className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Save Current Login to G-Password
                    </h3>
                    <button
                      type="button"
                      onClick={() => setShowModalPasswords((v) => !v)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                    >
                      {showModalPasswords ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      {showModalPasswords ? 'Hide' : 'Show'}
                    </button>
                  </div>

                  <input
                    type="email"
                    name="username"
                    autoComplete="username"
                    readOnly
                    value={user.email}
                    className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/70 text-slate-700 dark:text-slate-300 px-3 py-2 text-xs font-mono"
                  />

                  <div>
                    <label
                      htmlFor="modal-save-pass"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Password to Save
                    </label>
                    <input
                      id="modal-save-pass"
                      name="password"
                      type={showModalPasswords ? 'text' : 'password'}
                      autoComplete="current-password"
                      value={savePassInput}
                      onChange={(e) => setSavePassInput(e.target.value)}
                      placeholder="Enter account password"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                    />
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="submit"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 px-3.5 py-2 text-xs font-semibold text-white min-h-[40px] whitespace-nowrap"
                    >
                      <KeyRound className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Save to Google Password
                    </button>
                    <button
                      type="button"
                      onClick={handleExportCurrentAccountCsv}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 min-h-[40px] whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Export CSV
                    </button>
                  </div>
                </form>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-4">
                  <form method="post" autoComplete="on" onSubmit={handleUpdateAccountPassword} className="space-y-3">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-400">
                      Set New Custom Password
                    </h3>
                    <input type="hidden" name="username" autoComplete="username" value={user.email} />
                    <div>
                      <label
                        htmlFor="modal-cur-pass"
                        className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                      >
                        Current Password
                      </label>
                      <input
                        id="modal-cur-pass"
                        type={showModalPasswords ? 'text' : 'password'}
                        required
                        autoComplete="current-password"
                        value={currentPasswordInput}
                        onChange={(e) => setCurrentPasswordInput(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="modal-new-pass"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          New Password (min 6)
                        </label>
                        <input
                          id="modal-new-pass"
                          name="newPassword"
                          type={showModalPasswords ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={newPasswordInput}
                          onChange={(e) => setNewPasswordInput(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="modal-conf-pass"
                          className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                        >
                          Confirm New Password
                        </label>
                        <input
                          id="modal-conf-pass"
                          type={showModalPasswords ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={confirmPasswordInput}
                          onChange={(e) => setConfirmPasswordInput(e.target.value)}
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[42px]"
                        />
                      </div>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={saveAfterChange}
                        onChange={(e) => setSaveAfterChange(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700 text-blue-700 focus:ring-blue-600"
                      />
                      <span>Update saved password in Google Password Manager</span>
                    </label>
                    <button
                      type="submit"
                      disabled={passwordModalBusy}
                      className="w-full rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 font-semibold py-2.5 px-4 text-xs transition-colors min-h-[40px]"
                    >
                      {passwordModalBusy ? 'Updating Password...' : 'Update Password'}
                    </button>
                  </form>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
