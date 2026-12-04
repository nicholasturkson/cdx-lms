import React, {useState} from 'react';
import {
  ArrowRight,
  BookOpen,
  Briefcase,
  Building2,
  Calculator,
  CheckCircle2,
  ChevronDown,
  FileText,
  Library,
  Lock,
  ShieldCheck,
  Smartphone,
  UserCheck,
  Users,
  WifiOff,
} from 'lucide-react';
import {PWAInstallButton} from '../components/PWAControls';
import {ToneToggle} from '../lib/interfaceTheme';

export type PortalEntryMode = 'sandbox' | 'login' | 'register';

type FaqCategory = 'All' | 'MoMo Reconciliation' | 'Offline Reliability' | 'International Curricula';

interface FaqItem {
  id: string;
  category: Exclude<FaqCategory, 'All'>;
  question: string;
  answer: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'momo-screenshots',
    category: 'MoMo Reconciliation',
    question: 'How does automatic MoMo reconciliation prevent fake screenshots and misapplied fees?',
    answer:
      'Every pupil is assigned a unique term payment reference (such as CDX-AKS-0104-T1). Incoming MTN MoMo, Telecel Cash, and AT Money alerts match directly against that reference and deduplicate by external transaction ID, so your bursar reconciles verified ledger entries rather than checking WhatsApp screenshots.',
  },
  {
    id: 'momo-partial',
    category: 'MoMo Reconciliation',
    question: 'What happens if a parent pays in installments or forgets the pupil reference?',
    answer:
      'Installments automatically update the pupil’s term invoice to Partial and recalculate the remaining GHS balance in real time. Any transfer sent without a valid reference lands in an Unmatched Suspense queue where the bursar links it to the right pupil in one click, with every change recorded in an immutable SHA-256 audit log.',
  },
  {
    id: 'offline-sync',
    category: 'Offline Reliability',
    question: 'Will teachers lose attendance rolls or exam scores during dumsor or weak 2G?',
    answer:
      'No. Every attendance tap and assessment score saves immediately to IndexedDB on the teacher’s phone or tablet. When electricity or mobile data returns, queued changes sync automatically using idempotent replay keys—and if two staff edit the same pupil offline, a conflict resolver lets you inspect and choose the right record.',
  },
  {
    id: 'offline-data',
    category: 'Offline Reliability',
    question: 'Does Codex LMS run fast on budget Android devices without draining staff data bundles?',
    answer:
      'Yes. Codex LMS installs as a lightweight Progressive Web App (PWA) that caches class rosters locally, keeps study library summaries in kilobytes instead of heavy media, and generates crisp PDF report cards directly in the browser.',
  },
  {
    id: 'intl-curricula',
    category: 'International Curricula',
    question: 'Can we run Cambridge IGCSE or British EYFS alongside Ghana NaCCA / BECE / TVET in one school?',
    answer:
      'Yes. Codex LMS supports Dual-Track campuses and ships with built-in grading scales, lesson builders, and programme pathways for Cambridge International, British National (EYFS & Key Stages), IB Continuum (PYP/MYP/DP), American / AP, Ghana NaCCA/BECE/WASSCE, and CTVET Competency-Based Training.',
  },
  {
    id: 'intl-onboarding',
    category: 'International Curricula',
    question: 'How quickly can we migrate from Excel and comply with Ghana’s Data Protection Act (Act 843)?',
    answer:
      'You can upload your existing Excel or CSV pupil roster in minutes to auto-create student profiles, guardian contacts, and MoMo fee references. Each school sits in a strictly isolated tenant with per-pupil SMS/photo consent controls and one-click Act 843 DSAR data export.',
  },
];

export const LandingView: React.FC<{
  onEnterPortal: (mode: PortalEntryMode) => void;
  onQuickLaunchDemo?: (userId: string, targetTab?: string) => void;
}> = ({onEnterPortal, onQuickLaunchDemo}) => {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [bursarImgFailed, setBursarImgFailed] = useState(false);

  // FAQ state
  const [faqFilter, setFaqFilter] = useState<FaqCategory>('All');
  const [openFaqId, setOpenFaqId] = useState<string>(FAQ_ITEMS[0].id);

  // Campus Demo / Onboarding Request Form
  const [leadSchool, setLeadSchool] = useState('');
  const [leadName, setLeadName] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadLevel, setLeadLevel] = useState('Cambridge / British International');
  const [leadSubmitted, setLeadSubmitted] = useState(false);
  const [leadError, setLeadError] = useState('');

  const handleLeadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setLeadError('');
    if (leadSchool.trim().length < 3 || leadName.trim().length < 2) {
      setLeadError('Please enter your school name and contact person.');
      return;
    }
    const cleanPhone = leadPhone.replace(/\s+/g, '');
    if (!/^(\+?233|0)\d{9}$/.test(cleanPhone)) {
      setLeadError('Enter a valid Ghanaian phone number (e.g. 0244123456).');
      return;
    }
    setLeadSubmitted(true);
  };

  return (
    <div className="min-h-screen bg-[var(--ui-bg)] text-[var(--ui-text)] flex flex-col transition-colors duration-200">
      {/* Top Bar Contract: Strict 3 zones separated by gap-8 */}
      <header className="sticky top-0 z-40 border-b border-slate-200/90 dark:border-slate-800 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="flex items-center gap-2.5 text-lg sm:text-xl font-extrabold tracking-tight text-slate-950 dark:text-white whitespace-nowrap shrink-0"
          >
            <img
              src="/assets/aistudio/Codex_Logo_91788357.png"
              alt="Codex LMS — The Next Generation Matters"
              className="w-9 h-9 rounded-lg object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
            <span>Codex LMS</span>
          </a>

          <nav
            aria-label="Primary navigation"
            className="hidden md:flex items-center gap-8 text-sm font-medium text-slate-600 dark:text-slate-300"
          >
            <a
              href="#capabilities"
              className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              Capabilities
            </a>
            <a
              href="#sections"
              className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              7 Portals
            </a>
            <a
              href="#levels"
              className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              Curricula
            </a>
            <a
              href="#faq"
              className="hover:text-blue-700 dark:hover:text-blue-400 transition-colors whitespace-nowrap shrink-0"
            >
              FAQ
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={() => onEnterPortal('sandbox')}
              className="rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 px-4 py-2 text-xs sm:text-sm font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
            >
              Launch School Portal
            </button>
          </div>
        </div>
      </header>

      <main id="top" className="flex-1">
        {/* Hero Split Section */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-10 lg:pt-14 lg:pb-14">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs font-bold tracking-wider uppercase text-blue-700 dark:text-amber-400">
                  Private · International · TVET · Ghana National
                </div>
                <ToneToggle />
              </div>

              <h1
                className="font-extrabold tracking-tight text-slate-950 dark:text-white text-balance leading-[1.08]"
                style={{fontSize: 'clamp(2.25rem, 4.1vw, 3.55rem)'}}
              >
                Run every classroom, fee ledger, and report card —{' '}
                <span className="text-blue-700 dark:text-blue-400">even offline</span>
              </h1>

              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                Codex LMS unifies proprietor finance &amp; academic oversight, three-stage SSNIT payroll governance, offline classroom roll calls, automated MTN MoMo matching, and curriculum-native report cards across Nursery to SHS 3 and TVET.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onEnterPortal('register')}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 px-5 py-3 text-sm font-semibold text-white transition-colors whitespace-nowrap min-h-[46px]"
                >
                  Register Your School
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterPortal('sandbox')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-5 py-3 text-sm font-semibold text-slate-900 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap min-h-[46px]"
                >
                  Try Live School Demo
                </button>
                <PWAInstallButton />
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  IndexedDB offline roll call &amp; gradebook
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  Act 843 privacy &amp; SHA-256 audit chain
                </span>
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-2">
                {heroImgFailed ? (
                  <div className="min-h-[320px] rounded-xl bg-blue-700 dark:bg-slate-900 p-8 flex flex-col justify-end text-white">
                    <div className="text-lg font-bold">Built for Proprietors, Principals, Bursars &amp; Teachers</div>
                    <p className="text-sm text-blue-100 dark:text-slate-300 mt-1">
                      Accra · Kumasi · Takoradi · Tamale · Cape Coast
                    </p>
                  </div>
                ) : (
                  <img
                    src="/src/assets/images/hero_ghana_classroom_1796092629608.jpg"
                    alt="Ghanaian headmistress and teacher reviewing pupil attendance and grades on a tablet"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full aspect-[16/11] object-cover rounded-xl"
                  />
                )}
                <div className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-400">
                  <span className="font-semibold text-slate-900 dark:text-slate-200">
                    Live Dual-Campus Sandbox Ready
                  </span>
                  <span className="font-mono tabular-nums text-amber-700 dark:text-amber-400 font-semibold">
                    7 Curricula · 16 Regions
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Architectural 4-Column Proof Strip */}
          <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] rounded-2xl divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-slate-800 overflow-hidden">
            <div className="p-5 sm:p-6">
              <div className="text-2xl font-bold text-slate-950 dark:text-white font-mono tabular-nums">7 Curricula</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Cambridge, British, IB, US, NaCCA, WASSCE &amp; CTVET
              </div>
            </div>
            <div className="p-5 sm:p-6">
              <div className="text-2xl font-bold text-slate-950 dark:text-white font-mono tabular-nums">3 Networks</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                MTN MoMo, Telecel Cash &amp; AT Money matching
              </div>
            </div>
            <div className="p-5 sm:p-6">
              <div className="text-2xl font-bold text-slate-950 dark:text-white font-mono tabular-nums">0 Lost Rolls</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                IndexedDB local saves during power &amp; data drops
              </div>
            </div>
            <div className="p-5 sm:p-6">
              <div className="text-2xl font-bold text-slate-950 dark:text-white font-mono tabular-nums">7 Portals</div>
              <div className="text-xs text-slate-600 dark:text-slate-400 mt-1">
                Role-scoped access + real-time student tab holds
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Bento Section */}
        <section id="capabilities" className="max-w-7xl mx-auto px-4 sm:px-6 py-10 lg:py-14 space-y-8">
          <div className="max-w-2xl space-y-2">
            <div className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-amber-400">
              Platform Capabilities
            </div>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
              Everything your school runs daily, engineered for Ghanaian realities
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-300">
              Replace scattered paper registers, unverified MoMo screenshots, and late-night Excel report formatting with one unified operating system.
            </p>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Marquee Feature Card */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden grid grid-cols-1 md:grid-cols-12">
              <div className="md:col-span-6 p-6 flex flex-col justify-between space-y-4">
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                    <Smartphone className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>01. Unique Pupil MoMo Reconciliation</span>
                  </div>
                  <h3 className="text-xl font-bold text-slate-950 dark:text-white">
                    End MoMo screenshot guesswork for your bursar
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    Every pupil receives a unique term reference (<span className="font-mono text-slate-900 dark:text-slate-100">CDX-AKS-0104-T1</span>). Incoming MTN MoMo, Telecel Cash, and AT Money payments match automatically—handling installments and unmatched suspense cleanly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onEnterPortal('sandbox')}
                  className="inline-flex items-center gap-1.5 text-sm font-semibold text-blue-700 dark:text-amber-400 hover:underline self-start"
                >
                  Inspect MoMo Ledger Demo
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
              <div className="md:col-span-6 bg-slate-100 dark:bg-slate-800">
                {bursarImgFailed ? (
                  <div className="h-full min-h-[240px] flex items-center justify-center p-6 text-center text-sm text-slate-600 dark:text-slate-300">
                    MTN MoMo · Telecel Cash · AT Money Automated Reconciliation
                  </div>
                ) : (
                  <img
                    src="/src/assets/images/bento_momo_bursar_1796092629709.jpg"
                    alt="School bursar verifying mobile money fee payments against ledger"
                    referrerPolicy="no-referrer"
                    onError={() => setBursarImgFailed(true)}
                    className="w-full h-full min-h-[240px] object-cover"
                  />
                )}
              </div>
            </div>

            {/* Offline Attendance & Grading Card */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 flex flex-col justify-between space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <WifiOff className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>02. Offline-First Classroom Tools</span>
                </div>
                <h3 className="text-xl font-bold text-slate-950 dark:text-white">
                  Keep marking attendance during power cuts and weak 2G
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Teachers mark Present, Late, Absent, or Excused on budget Android devices. Every entry saves locally to IndexedDB in milliseconds and syncs with conflict resolution as soon as data returns.
                </p>
              </div>
              <div className="border-t border-slate-200/70 dark:border-slate-800 pt-4 grid grid-cols-2 gap-3 text-xs text-slate-600 dark:text-slate-400">
                <div>
                  <strong className="block text-slate-950 dark:text-white font-mono">44px+ Hitboxes</strong>
                  Fast thumb-friendly roll call
                </div>
                <div>
                  <strong className="block text-slate-950 dark:text-white font-mono">Idempotent Sync</strong>
                  Zero duplicate records on retry
                </div>
              </div>
            </div>

            {/* 3-Stage Payroll & SSNIT Governance Card */}
            <div className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-400">
                <Calculator className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>03. 3-Stage Payroll, SSNIT &amp; Hierarchy</span>
              </div>
              <h3 className="text-lg font-bold text-slate-950 dark:text-white">
                Accounts computes, Head &amp; Admin/IT validate, Proprietor releases funds
              </h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Eliminate single-person payroll risk. Accounts computes SSNIT (5.5%/13%), Tier 3 pension, PAYE, and insurance deductions; Head and Admin/IT co-validate; and the Proprietor authorizes fund release with immutable audit logs.
              </p>
            </div>

            {/* Report Cards & Weekly Parent Digests */}
            <div className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 grid grid-cols-1 sm:grid-cols-2 gap-6">
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <FileText className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>04. One-Click PDF Report Cards</span>
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">Terminal reports in minutes</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Configure curriculum weights (40/60, 50/50, or 30/70), auto-calculate grades and remarks, and export crisp PDF report cards with headteacher signature lines.
                </p>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-blue-700 dark:text-blue-400">
                  <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>05. Weekly Parent Digests &amp; Audit Trail</span>
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">Parents informed, ledgers locked</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Dispatch weekly SMS/WhatsApp attendance and fee balance summaries while safeguarding gradebooks and fee ledgers with SHA-256 hash-chained audit logs.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Live 7 School Sections & Interactive Sandbox Showcase */}
        <section id="sections" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 lg:py-12">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 sm:p-8 space-y-6">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-1.5 max-w-2xl">
                <div className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-amber-400">
                  Live Interactive School Architecture
                </div>
                <h2 className="text-xl sm:text-2xl font-bold text-slate-950 dark:text-white">
                  Explore all 7 school portals, Student Tab holds &amp; Library live
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  Every campus provisions seven role-scoped portals plus a dedicated Library module. Click any section card below to step straight into the live Accra Ridge demo workspace.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterPortal('sandbox')}
                className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline self-start md:self-auto whitespace-nowrap shrink-0"
              >
                View all demo workspaces →
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {(
                [
                  {
                    num: '01',
                    title: 'Proprietor Hub',
                    desc: 'Combined financial + academic KPIs, final payroll fund-release approval, fee structures, GES reports & governance.',
                    userId: 'usr_aks_owner',
                    tab: 'proprietor_hub',
                    icon: Building2,
                    cta: 'Launch Proprietor Hub',
                  },
                  {
                    num: '02',
                    title: 'Head / Principal',
                    desc: 'Academic oversight, payroll & SSNIT co-validation, lesson-note approval, student holds, and staff management.',
                    userId: 'usr_aks_principal',
                    tab: 'payroll',
                    icon: UserCheck,
                    cta: 'Launch Principal Portal',
                  },
                  {
                    num: '03',
                    title: 'Administrator / IT Office',
                    desc: 'School operations & IT administration; co-validates SSNIT, Tier 3 pension, PAYE & insurance with Head & Accounts.',
                    userId: 'usr_aks_admin',
                    tab: 'payroll',
                    icon: ShieldCheck,
                    cta: 'Launch Admin & IT Office',
                  },
                  {
                    num: '04',
                    title: 'Accounts / Bursary',
                    desc: '24/7 revenue collection, aging, bank/MoMo recon, budgets, procurement, GRA compliance, payroll & AI receipt OCR.',
                    userId: 'usr_aks_bursar',
                    tab: 'bursary_hub',
                    icon: Briefcase,
                    cta: 'Launch Accounts / Bursary Hub',
                  },
                  {
                    num: '05',
                    title: 'Teaching Staff Hub',
                    desc: 'Nursery–SHS 3 & TVET class switcher, curriculum-native lesson plans, offline attendance, grading & payslips.',
                    userId: 'usr_aks_teacher',
                    tab: 'teacher_hub',
                    icon: BookOpen,
                    cta: 'Launch Teachers Hub',
                  },
                  {
                    num: '06',
                    title: 'Parent Hub',
                    desc: 'Multi-child switcher, term trajectory charts, conference booking, digital slips, homework, chat & online MoMo pay.',
                    userId: 'usr_aks_parent',
                    tab: 'parent_hub',
                    icon: Users,
                    cta: 'Launch Parent Hub',
                  },
                ] as const
              ).map((sec) => {
                const Icon = sec.icon;
                return (
                  <div
                    key={sec.num}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161F33] p-4 flex flex-col justify-between gap-4 hover:border-blue-300 dark:hover:border-blue-700 transition-colors"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                          SECTION {sec.num}
                        </span>
                        <Icon className="w-4 h-4 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                      </div>
                      <h3 className="text-base font-bold text-slate-950 dark:text-white">{sec.title}</h3>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{sec.desc}</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-700/70">
                      <button
                        type="button"
                        onClick={() =>
                          onQuickLaunchDemo ? onQuickLaunchDemo(sec.userId, sec.tab) : onEnterPortal('sandbox')
                        }
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                      >
                        {sec.cta}
                        <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}

              {/* Section 07: Full-width Showcase Card for Real-Time Student Tab Restrictions */}
              <div className="sm:col-span-2 lg:col-span-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-[#161F33] p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                      SECTION 07
                    </span>
                    <Lock className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" aria-hidden="true" />
                    <span className="text-base font-bold text-slate-950 dark:text-white">
                      Student Tab (Real-Time Restrictions)
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 max-w-2xl">
                    Pupil timetable, homework, grades &amp; PDF report cards with instant server-side + live-streamed fee or disciplinary holds.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      onQuickLaunchDemo
                        ? onQuickLaunchDemo('usr_aks_student_esi', 'grades')
                        : onEnterPortal('sandbox')
                    }
                    className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
                  >
                    Inspect Restricted Student
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onQuickLaunchDemo
                        ? onQuickLaunchDemo('usr_aks_student_ama', 'dashboard')
                        : onEnterPortal('sandbox')
                    }
                    className="text-xs font-semibold text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white underline whitespace-nowrap"
                  >
                    Cleared Student (Ama)
                  </button>
                </div>
              </div>
            </div>

            <div className="rounded-xl border border-blue-200 dark:border-blue-900/60 bg-blue-50/70 dark:bg-blue-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-lg flex items-center justify-center shrink-0 bg-blue-700 dark:bg-blue-600 text-white">
                  <Library className="w-4 h-4" aria-hidden="true" />
                </div>
                <div>
                  <div className="text-sm font-bold text-slate-950 dark:text-white">
                    Dedicated School Library · GES &amp; International Book Catalog + Borrowing Desk
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    Manage Cambridge &amp; NaCCA physical textbooks, track pupil loans &amp; returns, block borrowing automatically for restricted pupils, and serve compact offline study sheets.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  onQuickLaunchDemo
                    ? onQuickLaunchDemo('usr_aks_principal', 'library')
                    : onEnterPortal('sandbox')
                }
                className="rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 px-4 py-2 text-xs font-semibold text-white transition-colors whitespace-nowrap shrink-0 min-h-[40px]"
              >
                Open Live Library Module
              </button>
            </div>
          </div>
        </section>

        {/* Curriculum & International Standards */}
        <section id="levels" className="bg-white dark:bg-[#0F172A] border-y border-slate-200 dark:border-slate-800 py-12 lg:py-16">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-8">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div className="space-y-2 max-w-2xl">
                <div className="text-xs font-bold uppercase tracking-wider text-blue-700 dark:text-amber-400">
                  Curriculum-Native Intelligence
                </div>
                <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
                  Built for international, dual-track, TVET &amp; Ghanaian schools
                </h2>
                <p className="text-base text-slate-600 dark:text-slate-300">
                  Switch seamlessly between Cambridge IGCSE, British EYFS, IB, American GPA, Ghana NaCCA/BECE/WASSCE, and CTVET Competency-Based assessment frameworks.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onEnterPortal('register')}
                className="text-sm font-semibold text-blue-700 dark:text-blue-400 hover:underline self-start md:self-auto whitespace-nowrap"
              >
                Configure your school curriculum →
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-5">
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-5 space-y-2">
                <div className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                  CAMBRIDGE INTERNATIONAL
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">Checkpoint, IGCSE (A*–U) &amp; A-Level</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  40/60 coursework &amp; exam weighting, ICE Group pathways, and Cambridge-ready terminal transcripts.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-5 space-y-2">
                <div className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                  BRITISH NATIONAL
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">EYFS &amp; Key Stages (GDS–BLW)</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  60/40 continuous teacher assessment covering Early Years through KS3–KS5 specialist pathways.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-5 space-y-2">
                <div className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                  IB &amp; AMERICAN / AP
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">IB 1–7 &amp; US 4.0 GPA</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  8 MYP Subject Groups, DP Core (TOK/EE/CAS), and US High School AP/CTE GPA transcripts.
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#161F33] p-5 space-y-2">
                <div className="text-xs font-mono font-semibold text-blue-700 dark:text-amber-400">
                  GHANA NATIONAL &amp; TVET
                </div>
                <h3 className="text-lg font-bold text-slate-950 dark:text-white">NaCCA, BECE, WASSCE &amp; CTVET</h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">
                  7 official SHS programmes and 8 TVET trade specializations from Nursery through SHS 3 &amp; Workshop levels.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Proof of Impact */}
        <section id="impact" className="max-w-7xl mx-auto px-4 sm:px-6 py-12 lg:py-16 space-y-8">
          <div className="max-w-2xl space-y-2">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white">
              Measurable results for Proprietors, Bursars &amp; Teachers
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-300">
              Explore live sample campuses inside the portal to see both Dual-Track Private/International and SHS workflows in action.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="/src/assets/images/crest_accra_ridge_1796091395014.jpg"
                  alt="Accra Ridge Preparatory & JHS crest"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">Accra Ridge Preparatory &amp; JHS</h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Greater Accra · Dual Track (Ghana + International) · Cambridge &amp; BECE
                  </div>
                </div>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                “Before Codex LMS, our bursar spent every Monday morning matching parent MoMo screenshots to paper ledgers. Unique pupil references cut fee reconciliation time by over 80% in Term 1.”
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-600 dark:text-slate-400 font-medium">
                  Mrs. Akosua Mensah · School Proprietor
                </span>
                <button
                  type="button"
                  onClick={() => onEnterPortal('sandbox')}
                  className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  Open Accra Ridge Demo →
                </button>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-6 space-y-4">
              <div className="flex items-center gap-3.5">
                <img
                  src="/src/assets/images/crest_kumasi_royal_1796091396549.jpg"
                  alt="Kumasi Royal Senior High crest"
                  referrerPolicy="no-referrer"
                  className="w-12 h-12 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                />
                <div>
                  <h3 className="text-base font-bold text-slate-950 dark:text-white">Kumasi Royal Senior High</h3>
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    Ashanti Region · SHS Boarding &amp; Day · WASSCE Track
                  </div>
                </div>
              </div>
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                “Teachers enter continuous assessment scores offline during lab sessions and compile WASSCE A1–F9 terminal report cards across General Science, Business, and TVET tracks.”
              </p>
              <div className="flex items-center justify-between pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
                <span className="text-slate-600 dark:text-slate-400 font-medium">
                  Dr. Yaw Adu-Gyamfi · Headmaster
                </span>
                <button
                  type="button"
                  onClick={() => onEnterPortal('sandbox')}
                  className="font-semibold text-blue-700 dark:text-blue-400 hover:underline"
                >
                  Open Kumasi Royal Demo →
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* Frequently Asked Questions */}
        <section id="faq" className="max-w-7xl mx-auto px-4 sm:px-6 pb-12 lg:pb-16 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-950 dark:text-white text-balance">
                Frequently Asked Questions
              </h2>
              <p className="text-base text-slate-600 dark:text-slate-300">
                Direct answers for Ghanaian private and international school proprietors on MoMo reconciliation, offline reliability, and global grading tracks.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/80 dark:bg-slate-800/90 rounded-lg self-start">
              {(['All', 'MoMo Reconciliation', 'Offline Reliability', 'International Curricula'] as FaqCategory[]).map(
                (cat) => {
                  const active = faqFilter === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => {
                        setFaqFilter(cat);
                        const firstMatch =
                          cat === 'All' ? FAQ_ITEMS[0] : FAQ_ITEMS.find((item) => item.category === cat);
                        if (firstMatch) setOpenFaqId(firstMatch.id);
                      }}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 min-h-[36px] ${
                        active
                          ? 'bg-white dark:bg-slate-950 text-slate-950 dark:text-white shadow-xs'
                          : 'text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white'
                      }`}
                    >
                      {cat}
                    </button>
                  );
                },
              )}
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-200 dark:divide-slate-800">
            {FAQ_ITEMS.filter((item) => faqFilter === 'All' || item.category === faqFilter).map((item) => {
              const isOpen = openFaqId === item.id;
              return (
                <div key={item.id} className="px-5 sm:px-6">
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaqId(isOpen ? '' : item.id)}
                    className="w-full py-5 flex items-center justify-between gap-4 text-left min-h-[56px]"
                  >
                    <div className="space-y-1">
                      <div className="text-xs font-semibold text-blue-700 dark:text-amber-400">{item.category}</div>
                      <div className="text-base font-bold text-slate-950 dark:text-white">{item.question}</div>
                    </div>
                    <ChevronDown
                      className={`w-5 h-5 text-slate-500 dark:text-slate-400 shrink-0 transition-transform duration-200 ${
                        isOpen ? 'rotate-180' : ''
                      }`}
                      aria-hidden="true"
                    />
                  </button>
                  {isOpen && (
                    <div className="pb-5 pr-8 text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-3xl">
                      {item.answer}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>

        {/* Onboarding & Conversion Section */}
        <section
          id="onboarding"
          className="bg-[#0B1221] dark:bg-[#0F172A] border-t border-slate-800 text-white py-12 lg:py-16"
        >
          <div className="max-w-7xl mx-auto px-4 sm:px-6 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-6 space-y-4">
              <div className="text-xs font-bold uppercase tracking-wider text-amber-400">
                15-Minute Campus Deployment
              </div>
              <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-balance">
                Bring your school onto Codex LMS in under 15 minutes
              </h2>
              <p className="text-slate-300 text-base leading-relaxed">
                Import your existing pupil roster from Excel or CSV, configure your curriculum programmes and grading scales, and issue unique MoMo payment references before next term opens.
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => onEnterPortal('register')}
                  className="inline-flex items-center gap-2 rounded-lg bg-blue-600 hover:bg-blue-500 px-5 py-3 text-sm font-semibold text-white transition-colors min-h-[46px]"
                >
                  Create School Workspace Now
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => onEnterPortal('login')}
                  className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-800/90 px-5 py-3 text-sm font-semibold text-white hover:bg-slate-700 transition-colors min-h-[46px]"
                >
                  Existing Staff / Parent Sign In
                </button>
              </div>
            </div>

            <div className="lg:col-span-6 rounded-2xl bg-white dark:bg-[#161F33] text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 p-6 sm:p-7">
              {leadSubmitted ? (
                <div className="py-6 space-y-3">
                  <div className="flex items-center gap-2 font-bold text-lg text-blue-700 dark:text-blue-400">
                    <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
                    <span>Onboarding Request Received</span>
                  </div>
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Thank you, <strong>{leadName}</strong>. Our Accra onboarding desk has logged{' '}
                    <strong>{leadSchool}</strong> ({leadLevel}) and will reach out on{' '}
                    <span className="font-mono">{leadPhone}</span>. Want to start right now?
                  </p>
                  <button
                    type="button"
                    onClick={() => onEnterPortal('register')}
                    className="rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white px-4 py-2.5 text-sm font-semibold min-h-[44px]"
                  >
                    Provision Your School Immediately
                  </button>
                </div>
              ) : (
                <form onSubmit={handleLeadSubmit} className="space-y-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-950 dark:text-white">Request a Campus Walkthrough</h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      For private, international, TVET, and national school proprietors across all 16 regions of Ghana.
                    </p>
                  </div>
                  {leadError && (
                    <div className="rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs text-red-800 dark:text-red-200">
                      {leadError}
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        School Name
                      </label>
                      <input
                        type="text"
                        required
                        value={leadSchool}
                        onChange={(e) => setLeadSchool(e.target.value)}
                        placeholder="e.g. East Legon International"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Your Name &amp; Role
                      </label>
                      <input
                        type="text"
                        required
                        value={leadName}
                        onChange={(e) => setLeadName(e.target.value)}
                        placeholder="e.g. Mrs. Efua Mensah (Head)"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Phone / WhatsApp
                      </label>
                      <input
                        type="tel"
                        required
                        value={leadPhone}
                        onChange={(e) => setLeadPhone(e.target.value)}
                        placeholder="0244 123 456"
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm font-mono min-h-[44px]"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                        Curriculum &amp; Track
                      </label>
                      <select
                        value={leadLevel}
                        onChange={(e) => setLeadLevel(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white px-3 py-2 text-sm min-h-[44px]"
                      >
                        <option value="Cambridge / British International">Cambridge / British International</option>
                        <option value="Dual Track (Ghana + International)">Dual Track (Ghana + International)</option>
                        <option value="IB / American Curriculum">IB / American Curriculum</option>
                        <option value="Ghana National Private (KG–SHS)">Ghana National Private (KG–SHS)</option>
                        <option value="TVET / Technical & Vocational">TVET / Technical &amp; Vocational</option>
                      </select>
                    </div>
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white font-semibold py-2.5 px-4 text-sm transition-colors min-h-[44px]"
                  >
                    Schedule Campus Onboarding Call
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Codex_Logo_91788357.png"
              alt="Codex LMS"
              className="w-7 h-7 rounded-md object-contain bg-white border border-slate-200 dark:border-slate-700 p-0.5 shrink-0"
            />
            <span className="font-bold text-slate-900 dark:text-white">Codex LMS</span>
            <span>·</span>
            <span>The Next Generation Matters · Modular School Information &amp; Learning System for Ghana</span>
          </div>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => onEnterPortal('sandbox')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Demo Workspaces
            </button>
            <button
              type="button"
              onClick={() => onEnterPortal('login')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Staff Sign In
            </button>
            <button
              type="button"
              onClick={() => onEnterPortal('register')}
              className="hover:text-slate-900 dark:hover:text-white transition-colors"
            >
              Register School
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
};
