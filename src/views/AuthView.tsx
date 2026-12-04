import React, {useEffect, useState} from 'react';
import {
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  Layers,
  Lock,
  ShieldCheck,
  Upload,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  SCHOOL_LEVEL_OPTIONS,
  formatRoleLabel,
  type AuthUser,
  type CurriculumTrack,
  type GradingPreset,
  type School,
  type SchoolLevel,
  type UserRole,
} from '../../shared/types';
import {GHANA_REGIONS, getDistrictsForRegion} from '../../shared/ghanaRegions';
import {apiJson, setAuthToken} from '../lib/api';
import {saveCredentialsToBrowserPasswordManager} from '../lib/credentialManager';
import {ToneToggle} from '../lib/interfaceTheme';
import {SchoolLogo} from '../components/SchoolLogo';

const CURRICULUM_TRACKS: CurriculumTrack[] = [
  'Cambridge International (Checkpoint / IGCSE / A-Level)',
  'British National (EYFS / Key Stages)',
  'IB Continuum (PYP / MYP / DP)',
  'American / AP Curriculum',
  'Dual Track (Ghana + International)',
  'Ghana National (NaCCA / BECE / WASSCE)',
  'TVET / Technical & Vocational',
];

const DEFAULT_PRESET_FOR_TRACK: Record<CurriculumTrack, Exclude<GradingPreset, 'custom'>> = {
  'Cambridge International (Checkpoint / IGCSE / A-Level)': 'cambridge_igcse',
  'British National (EYFS / Key Stages)': 'british_eyfs',
  'IB Continuum (PYP / MYP / DP)': 'ib_myp',
  'American / AP Curriculum': 'american_gpa',
  'Dual Track (Ghana + International)': 'cambridge_igcse',
  'Ghana National (NaCCA / BECE / WASSCE)': 'nacca',
  'TVET / Technical & Vocational': 'tvet_cbt',
};

export interface OnboardingSuiteUser {
  id: string;
  schoolId: string;
  schoolCode: string;
  fullName: string;
  email: string;
  phone: string;
  role: string;
  testPassword: string;
}

export interface OnboardingSuite {
  curriculumType: 'GES' | 'International' | 'TVET/Vocational';
  curriculumLabel: string;
  school: {
    id: string;
    code: string;
    name: string;
    motto: string;
    levels: SchoolLevel[];
    curriculumTrack: string;
    region: string;
    district: string;
    classCount: number;
  };
  users: OnboardingSuiteUser[];
}

interface SandboxData {
  schools: Array<{
    id: string;
    code: string;
    name: string;
    motto: string;
    levels: SchoolLevel[];
    curriculumTrack?: string;
    region: string;
    logoUrl: string;
  }>;
  users: Array<{
    id: string;
    schoolId: string;
    fullName: string;
    email: string;
    role: string;
    hasActiveRestriction?: boolean;
  }>;
  onboardingSuites?: OnboardingSuite[];
}

type AuthMode = 'sandbox' | 'login' | 'register';

export const AuthView: React.FC<{
  initialMode?: AuthMode;
  onBackToHome?: () => void;
  onAuthenticated: (user: AuthUser, school: School, initialTab?: undefined, sessionPassword?: string) => void;
}> = ({initialMode = 'sandbox', onBackToHome, onAuthenticated}) => {
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [sandbox, setSandbox] = useState<SandboxData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [credentialNotice, setCredentialNotice] = useState('');

  // Login form
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [schoolCode, setSchoolCode] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);
  const [saveLoginToGooglePm, setSaveLoginToGooglePm] = useState(true);

  // Register School form
  const [schoolName, setSchoolName] = useState('');
  const [regCode, setRegCode] = useState('');
  const [motto, setMotto] = useState('');
  const [levels, setLevels] = useState<SchoolLevel[]>(['KG', 'Primary', 'JHS']);
  const [curriculumTrack, setCurriculumTrack] = useState<CurriculumTrack>(
    'Cambridge International (Checkpoint / IGCSE / A-Level)',
  );
  const [gradingPreset, setGradingPreset] = useState<Exclude<GradingPreset, 'custom'>>('cambridge_igcse');
  const [region, setRegion] = useState('Greater Accra');
  const [district, setDistrict] = useState('Accra Metropolitan');
  const [schoolLogoUrl, setSchoolLogoUrl] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [ownerEmail, setOwnerEmail] = useState('');
  const [ownerPhone, setOwnerPhone] = useState('');
  const [bankName, setBankName] = useState('');
  const [bankAccountName, setBankAccountName] = useState('');
  const [bankAccountNumber, setBankAccountNumber] = useState('');
  const [bankBranch, setBankBranch] = useState('');
  const [regMomoCode, setRegMomoCode] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [saveRegToGooglePm, setSaveRegToGooglePm] = useState(true);

  useEffect(() => {
    setMode(initialMode);
  }, [initialMode]);

  useEffect(() => {
    apiJson<SandboxData>('/api/auth/sandbox-profiles')
      .then(({data}) => setSandbox(data))
      .catch(() => setMode((prev) => (prev === 'sandbox' ? 'login' : prev)));
  }, []);

  const handleSandboxLogin = async (userId: string) => {
    setError('');
    setCredentialNotice('');
    setLoading(true);
    try {
      const {data} = await apiJson<{token: string; user: AuthUser; school: School}>('/api/auth/sandbox-switch', {
        method: 'POST',
        body: {userId},
      });
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to switch workspace');
    } finally {
      setLoading(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCredentialNotice('');
    setLoading(true);
    try {
      const {data} = await apiJson<{token: string; user: AuthUser; school: School}>('/api/auth/login', {
        method: 'POST',
        body: {identifier, password, schoolCode: schoolCode || undefined},
      });
      if (saveLoginToGooglePm) {
        await saveCredentialsToBrowserPasswordManager({
          username: identifier.trim(),
          password,
          displayName: data.user.fullName,
        });
      }
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school, undefined, password);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign in failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setCredentialNotice('');
    if (levels.length === 0) {
      setError('Select at least one school level');
      return;
    }
    setLoading(true);
    try {
      const {data} = await apiJson<{token: string; user: AuthUser; school: School}>('/api/auth/register-school', {
        method: 'POST',
        body: {
          schoolName,
          schoolCode: regCode,
          motto,
          levels,
          curriculumTrack,
          gradingPreset,
          region,
          district,
          logoUrl: schoolLogoUrl || undefined,
          primaryColor: '#1D4ED8',
          secondaryColor: '#D97706',
          ownerName,
          ownerEmail,
          ownerPhone,
          password: regPassword,
          ...(bankName.trim() ? {bankName: bankName.trim()} : {}),
          ...(bankAccountName.trim() ? {bankAccountName: bankAccountName.trim()} : {}),
          ...(bankAccountNumber.trim() ? {bankAccountNumber: bankAccountNumber.trim()} : {}),
          ...(bankBranch.trim() ? {bankBranch: bankBranch.trim()} : {}),
          ...(regMomoCode.trim() ? {momoMerchantCode: regMomoCode.trim()} : {}),
        },
      });
      if (saveRegToGooglePm) {
        await saveCredentialsToBrowserPasswordManager({
          username: ownerEmail.trim(),
          password: regPassword,
          displayName: ownerName.trim(),
        });
      }
      setAuthToken(data.token);
      onAuthenticated(data.user, data.school, undefined, regPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  const handleOnboardingLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1_200_000) {
      setError('School crest file must be under 1.2 MB.');
      return;
    }
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      setSchoolLogoUrl(String(reader.result));
    };
    reader.readAsDataURL(file);
  };

  const toggleLevel = (lvl: SchoolLevel) => {
    setLevels((prev) => (prev.includes(lvl) ? prev.filter((x) => x !== lvl) : [...prev, lvl]));
  };

  const availableDistricts = getDistrictsForRegion(region);

  return (
    <div className="min-h-screen bg-[var(--ui-bg)] text-[var(--ui-text)] flex flex-col justify-between transition-colors duration-200">
      <header className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 min-h-16 py-2 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBackToHome}
            className="flex items-center gap-3 whitespace-nowrap shrink-0 text-left hover:opacity-80 transition-opacity"
          >
            <img
              src="/assets/aistudio/Codex_Logo_91788357.png"
              alt="Codex LMS — The Next Generation Matters"
              className="w-9 h-9 rounded-lg object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
            <span className="text-lg font-bold tracking-tight text-slate-950 dark:text-white">Codex LMS</span>
          </button>

          <div className="flex items-center gap-2.5 flex-wrap shrink-0">
            <ToneToggle compact className="hidden sm:inline-flex" />
            <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg overflow-x-auto max-w-full">
              {sandbox && (
                <button
                  type="button"
                  onClick={() => setMode('sandbox')}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                    mode === 'sandbox'
                      ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                  }`}
                >
                  School Workspaces
                </button>
              )}
              <button
                type="button"
                onClick={() => setMode('login')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  mode === 'login'
                    ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => setMode('register')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                  mode === 'register'
                    ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                }`}
              >
                Register School
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-5 space-y-5">
            <div className="flex items-center justify-between gap-2 sm:hidden">
              <ToneToggle compact />
            </div>
            <div className="inline-flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] px-3.5 py-2.5">
              <img
                src="/assets/aistudio/Codex_Logo_91788357.png"
                alt="Codex LMS"
                className="w-10 h-10 rounded-lg object-contain bg-white p-0.5 shrink-0"
              />
              <div>
                <div className="text-xs font-extrabold tracking-wide text-slate-950 dark:text-white">CODEX LMS</div>
                <div className="text-[11px] font-semibold text-blue-700 dark:text-amber-400">
                  THE NEXT GENERATION MATTERS
                </div>
              </div>
            </div>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              Built for Private, International &amp; Ghanaian Schools
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              Manage Cambridge IGCSE, British EYFS, IB, American, Ghana NaCCA/BECE/WASSCE, and TVET academics alongside offline attendance roll calls, MoMo fee reconciliation, and curriculum-aligned report cards.
            </p>
            <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-3 text-sm text-slate-700 dark:text-slate-300">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 mt-0.5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>Strict multi-school tenant isolation with hash-chained audit logs</span>
              </div>
              <div className="flex items-start gap-2.5">
                <CheckCircle2 className="w-4 h-4 mt-0.5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>MTN MoMo, Telecel Cash, and AT Money matching by pupil reference</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Lock className="w-4 h-4 mt-0.5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>Ghana Data Protection Act (Act 843) consent and export controls</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Layers className="w-4 h-4 mt-0.5 text-blue-700 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span>
                  7 structured portals (Proprietor, Head/Principal, Admin/IT Office, Bursary, Teaching Staff, Parent, Student Tab with holds) &amp; Library
                </span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-5 sm:p-7">
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-4 py-3 text-sm text-red-800 dark:text-red-200"
              >
                {error}
              </div>
            )}

            {credentialNotice && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/50 px-4 py-3 text-xs font-medium text-blue-950 dark:text-blue-200 flex items-start justify-between gap-3"
              >
                <span>{credentialNotice}</span>
                <button
                  type="button"
                  onClick={() => setCredentialNotice('')}
                  className="underline shrink-0"
                >
                  Dismiss
                </button>
              </div>
            )}

            {mode === 'sandbox' && sandbox && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white">Select a School Workspace</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                    Choose a school and role below to inspect tenant-isolated records, 7-section workflows, and role permissions.
                  </p>
                </div>

                <div className="space-y-5">
                  {sandbox.schools.map((sch) => {
                    const schUsers = sandbox.users.filter((u) => u.schoolId === sch.id);
                    return (
                      <div
                        key={sch.id}
                        className="border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 bg-slate-50/80 dark:bg-[#161F33]"
                      >
                        <div className="flex items-center gap-3.5">
                          <SchoolLogo logoUrl={sch.logoUrl} schoolName={sch.name} sizeClass="w-12 h-12" />
                          <div className="min-w-0">
                            <h3 className="text-base font-bold text-slate-950 dark:text-white truncate">{sch.name}</h3>
                            <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                              {sch.code} · {sch.curriculumTrack ?? sch.levels.join(' / ')} · {sch.region}
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-4">
                          {schUsers.map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              disabled={loading}
                              onClick={() => handleSandboxLogin(u.id)}
                              className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3.5 py-2.5 text-left hover:border-blue-400 dark:hover:border-blue-500 transition-colors min-h-[44px]"
                            >
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-sm font-semibold text-slate-950 dark:text-white truncate">
                                    {u.fullName}
                                  </span>
                                  {u.hasActiveRestriction && (
                                    <span className="inline-flex items-center gap-1 rounded bg-amber-100 dark:bg-amber-900/60 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900 dark:text-amber-200 shrink-0 whitespace-nowrap">
                                      <Lock className="w-2.5 h-2.5" aria-hidden="true" />
                                      Hold Active
                                    </span>
                                  )}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                                  {formatRoleLabel(u.role as UserRole)} · {u.email}
                                </div>
                              </div>
                              <UserCheck className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {mode === 'login' && (
              <form method="post" action="/api/auth/login" autoComplete="on" onSubmit={handleLogin} className="space-y-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white">Sign in to your school</h2>
                  <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
                    Enter your staff or guardian credentials. Standard browser &amp; Google Password Manager autofill enabled.
                  </p>
                </div>
                <div>
                  <label
                    htmlFor="login-school-code"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    School Code (optional)
                  </label>
                  <input
                    id="login-school-code"
                    name="schoolCode"
                    type="text"
                    autoComplete="organization"
                    value={schoolCode}
                    onChange={(e) => setSchoolCode(e.target.value)}
                    placeholder="e.g. OGES, OINT, OTVT, AKS, or KRS"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="login-username"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Email or Phone Number
                  </label>
                  <input
                    id="login-username"
                    name="username"
                    type="text"
                    required
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder="ges.owner@codexlms.edu.gh or 0244..."
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
                  >
                    Password
                  </label>
                  <div className="relative">
                    <input
                      id="login-password"
                      name="password"
                      type={showLoginPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white pl-3.5 pr-11 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600 min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                      aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                    >
                      {showLoginPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveLoginToGooglePm}
                    onChange={(e) => setSaveLoginToGooglePm(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Save credentials to browser / Google Password Manager upon sign in</span>
                </label>
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-2.5 px-4 text-sm transition-colors min-h-[44px]"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}

            {mode === 'register' && (
              <form method="post" autoComplete="on" onSubmit={handleRegister} className="space-y-4">
                <div className="flex items-center gap-2">
                  <Building2 className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                  <h2 className="text-lg font-bold text-slate-950 dark:text-white">
                    Register a Private or International School
                  </h2>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      School Name
                    </label>
                    <input
                      type="text"
                      required
                      value={schoolName}
                      onChange={(e) => setSchoolName(e.target.value)}
                      placeholder="East Legon International Academy"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Short Code
                    </label>
                    <input
                      type="text"
                      required
                      maxLength={6}
                      value={regCode}
                      onChange={(e) => setRegCode(e.target.value.toUpperCase())}
                      placeholder="ELIA"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono uppercase min-h-[44px]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                    School Motto / Slogan
                  </label>
                  <input
                    type="text"
                    required
                    value={motto}
                    onChange={(e) => setMotto(e.target.value)}
                    placeholder="Perseverance Conquers All"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                  />
                </div>

                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161F33] p-3.5 flex flex-wrap items-center gap-4">
                  <SchoolLogo
                    logoUrl={schoolLogoUrl}
                    schoolName={schoolName || 'New School'}
                    isTvet={levels.includes('TVET')}
                    sizeClass="w-14 h-14"
                  />
                  <div className="flex-1 min-w-[200px] space-y-1.5">
                    <div className="text-xs font-semibold text-slate-950 dark:text-white">
                      School Crest / Logo (Private to Your School Only)
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-snug">
                      Upload your school crest for your campus header and printable PDF report cards.
                    </p>
                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer min-h-[36px]">
                        <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                        {schoolLogoUrl ? 'Change Crest' : 'Upload School Crest'}
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,image/svg+xml"
                          onChange={handleOnboardingLogoUpload}
                          className="hidden"
                        />
                      </label>
                      {schoolLogoUrl && (
                        <button
                          type="button"
                          onClick={() => setSchoolLogoUrl('')}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white min-h-[36px]"
                        >
                          <X className="w-3.5 h-3.5" aria-hidden="true" />
                          Remove
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Curriculum Track
                    </label>
                    <select
                      value={curriculumTrack}
                      onChange={(e) => {
                        const track = e.target.value as CurriculumTrack;
                        setCurriculumTrack(track);
                        setGradingPreset(DEFAULT_PRESET_FOR_TRACK[track]);
                      }}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    >
                      {CURRICULUM_TRACKS.map((track) => (
                        <option key={track} value={track}>
                          {track}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Default Grading Scale
                    </label>
                    <select
                      value={gradingPreset}
                      onChange={(e) => setGradingPreset(e.target.value as Exclude<GradingPreset, 'custom'>)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    >
                      <option value="cambridge_igcse">Cambridge IGCSE / Checkpoint (A*–U)</option>
                      <option value="british_eyfs">British National (EYFS / Key Stages)</option>
                      <option value="ib_myp">IB Continuum (1–7 Scale)</option>
                      <option value="american_gpa">American / AP (4.0 GPA)</option>
                      <option value="nacca">Ghana NaCCA (HP–E)</option>
                      <option value="bece">Ghana BECE (1–9 Stanine)</option>
                      <option value="wassce">Ghana WASSCE (A1–F9)</option>
                      <option value="tvet_cbt">CTVET / TVET Competency-Based (CM–NYC)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5">
                    School Levels
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SCHOOL_LEVEL_OPTIONS.map((opt) => {
                      const active = levels.includes(opt.value);
                      const isTvetOpt = opt.value === 'TVET';
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => toggleLevel(opt.value)}
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border text-xs font-semibold min-h-[40px] transition-colors whitespace-nowrap shrink-0 ${
                            active
                              ? isTvetOpt
                                ? 'bg-amber-600 text-white border-amber-600'
                                : 'bg-blue-700 dark:bg-blue-600 text-white border-blue-700 dark:border-blue-600'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          {isTvetOpt && <Wrench className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="reg-region"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      Region (Ghana)
                    </label>
                    <select
                      id="reg-region"
                      required
                      value={region}
                      onChange={(e) => {
                        const nextRegion = e.target.value;
                        setRegion(nextRegion);
                        const nextDistricts = getDistrictsForRegion(nextRegion);
                        setDistrict(nextDistricts[0] ?? '');
                      }}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    >
                      {GHANA_REGIONS.map((reg) => (
                        <option key={reg} value={reg}>
                          {reg} Region
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="reg-district"
                      className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1"
                    >
                      District / Municipal / Metro ({availableDistricts.length})
                    </label>
                    <select
                      id="reg-district"
                      required
                      value={district}
                      onChange={(e) => setDistrict(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    >
                      {availableDistricts.map((mmda) => (
                        <option key={mmda} value={mmda}>
                          {mmda}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-white">
                      School Receiving Bank Account &amp; MoMo (Optional — Editable Later)
                    </div>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">
                      Private to this school for direct fee deposits
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Bank Name
                      </label>
                      <input
                        type="text"
                        list="ghana-banks-list"
                        value={bankName}
                        onChange={(e) => setBankName(e.target.value)}
                        placeholder="e.g. GCB Bank PLC, Ecobank Ghana"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Account Name
                      </label>
                      <input
                        type="text"
                        value={bankAccountName}
                        onChange={(e) => setBankAccountName(e.target.value)}
                        placeholder={schoolName || 'School Account Name'}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Bank Account Number
                      </label>
                      <input
                        type="text"
                        value={bankAccountNumber}
                        onChange={(e) => setBankAccountNumber(e.target.value)}
                        placeholder="e.g. 1041130048921"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono tabular-nums min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Branch &amp; MoMo Merchant ID
                      </label>
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={bankBranch}
                          onChange={(e) => setBankBranch(e.target.value)}
                          placeholder="Branch"
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2.5 py-2 text-sm min-h-[44px]"
                        />
                        <input
                          type="text"
                          value={regMomoCode}
                          onChange={(e) => setRegMomoCode(e.target.value.toUpperCase())}
                          placeholder="MTN-..."
                          className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-2.5 py-2 text-sm font-mono min-h-[44px]"
                        />
                      </div>
                    </div>
                  </div>
                  <datalist id="ghana-banks-list">
                    <option value="GCB Bank PLC" />
                    <option value="Ecobank Ghana PLC" />
                    <option value="Stanbic Bank Ghana" />
                    <option value="Fidelity Bank Ghana" />
                    <option value="Consolidated Bank Ghana" />
                    <option value="Absa Bank Ghana" />
                    <option value="CalBank PLC" />
                    <option value="Zenith Bank Ghana" />
                    <option value="Access Bank Ghana" />
                    <option value="Republic Bank Ghana" />
                  </datalist>
                </div>

                <div className="border-t border-slate-200 dark:border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Owner / Head Name
                    </label>
                    <input
                      type="text"
                      name="name"
                      autoComplete="name"
                      required
                      value={ownerName}
                      onChange={(e) => setOwnerName(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Owner Phone
                    </label>
                    <input
                      type="text"
                      name="tel"
                      autoComplete="tel"
                      required
                      value={ownerPhone}
                      onChange={(e) => setOwnerPhone(e.target.value)}
                      placeholder="0244..."
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Owner Email
                    </label>
                    <input
                      type="email"
                      name="username"
                      autoComplete="username"
                      required
                      value={ownerEmail}
                      onChange={(e) => setOwnerEmail(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <input
                        type={showRegPassword ? 'text' : 'password'}
                        name="password"
                        autoComplete="new-password"
                        required
                        minLength={6}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white pl-3 pr-10 py-2 text-sm min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPassword((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100"
                        aria-label={showRegPassword ? 'Hide password' : 'Show password'}
                      >
                        {showRegPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={saveRegToGooglePm}
                    onChange={(e) => setSaveRegToGooglePm(e.target.checked)}
                    className="rounded border-slate-300 dark:border-slate-700 text-blue-700 focus:ring-blue-600"
                  />
                  <span>Save proprietor credentials to browser / Google Password Manager</span>
                </label>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-2.5 px-4 text-sm transition-colors min-h-[44px]"
                >
                  {loading ? 'Provisioning School...' : 'Create School Workspace'}
                </button>
              </form>
            )}
          </div>
        </div>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] py-4">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center justify-between gap-2">
          <span>Codex LMS · Ghanaian School Information &amp; Learning Platform</span>
          <span>Offline-First IndexedDB · Act 843 Privacy Compliant</span>
        </div>
      </footer>
    </div>
  );
};
