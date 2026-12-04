import React, {useEffect, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Lock,
  Radio,
  ShieldCheck,
  Smartphone,
  Users,
  Video,
} from 'lucide-react';
import {
  type AuthUser,
  type BackgroundJob,
  type ConferenceRoomSummary,
  type School,
  type StudentRestriction,
  formatConferenceProviderLabel,
  formatSchoolLevel,
  isLeadershipRole,
  isProprietorRole,
  sanitizeSafeExternalConferenceUrl,
} from '../../shared/types';
import {apiJson, subscribeSchoolEvents} from '../lib/api';
import {LiveConferenceRoom} from '../components/LiveConferenceRoom';

interface DashboardData {
  totalStudents: number;
  feeDueGhs: number;
  feePaidGhs: number;
  feeBalanceGhs: number;
  collectionRate: number;
  momoByProvider: Array<{provider: string; tx_count: number; total_ghs: number}>;
  suspenseCount: number;
  todayAttendanceRate: number;
  todayMarkedCount: number;
  averageGradeScore: number;
  gradedEntriesCount: number;
  recentJobs: BackgroundJob[];
}

export const DashboardView: React.FC<{
  user: AuthUser;
  school: School;
  restrictions?: StudentRestriction[];
  onNavigate: (tab: string) => void;
}> = ({user, school, restrictions = [], onNavigate}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [studentLiveRooms, setStudentLiveRooms] = useState<ConferenceRoomSummary[]>([]);
  const [activeStudentConference, setActiveStudentConference] = useState<ConferenceRoomSummary | null>(null);

  useEffect(() => {
    apiJson<DashboardData>('/api/dashboard', {schoolId: school.id, cacheKey: 'dashboard'})
      .then((res) => {
        setData(res.data);
        setFromCache(Boolean(res.fromCache));
      })
      .catch(() => {});
  }, [school.id]);

  useEffect(() => {
    if (user.role !== 'student') return;
    const loadRooms = () => {
      apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id})
        .then(({data: rooms}) => setStudentLiveRooms(rooms))
        .catch(() => {});
    };
    loadRooms();
    return subscribeSchoolEvents((eventName) => {
      if (eventName === 'conference_live' || eventName === 'conference_ended') {
        loadRooms();
      }
    });
  }, [school.id, user.role]);

  const studentHolds =
    user.role === 'student'
      ? restrictions.filter((r) => r.isActive && user.linkedStudentIds.includes(r.studentId))
      : [];

  const overviewTitle = isProprietorRole(user.role)
    ? 'Proprietor Governance Overview'
      : user.role === 'school_admin'
      ? 'Administrator / IT Office Overview'
      : user.role === 'head_principal'
        ? 'Head / Principal Academic Overview'
        : user.role === 'bursar'
          ? 'Accounts / Bursary & MoMo Treasury Overview'
          : user.role === 'proctor'
            ? 'Exam Proctor Operations Overview'
            : user.role === 'parent'
              ? 'Parent Portal Overview'
              : user.role === 'student'
                ? 'Student Tab & Clearance Status'
                : 'Teaching Staff Classroom Overview';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">{overviewTitle}</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            {school.name} · {school.curriculumTrack} · {school.activeTerm} ({school.academicYear})
            {fromCache ? ' · Showing cached offline snapshot' : ''}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(isProprietorRole(user.role) || user.role === 'school_admin') && (
            <button
              type="button"
              onClick={() => onNavigate('proprietor_hub')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[44px] whitespace-nowrap"
            >
              Proprietor Executive Hub
            </button>
          )}
          {(isProprietorRole(user.role) || user.role === 'head_principal' || user.role === 'school_admin' || user.role === 'bursar') && (
            <button
              type="button"
              onClick={() => onNavigate('payroll')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[44px] whitespace-nowrap"
            >
              Payroll &amp; SSNIT Validation
            </button>
          )}
          {isProprietorRole(user.role) && (
            <button
              type="button"
              onClick={() => onNavigate('portals')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[44px] whitespace-nowrap"
            >
              Manage 7 School Sections
            </button>
          )}
          {(isLeadershipRole(user.role) || user.role === 'teacher') && (
            <button
              type="button"
              onClick={() => onNavigate('teacher_hub')}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[44px] whitespace-nowrap"
            >
              Open Teachers Hub
            </button>
          )}
          {(isLeadershipRole(user.role) || user.role === 'teacher') && (
            <button
              type="button"
              onClick={() => onNavigate('attendance')}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-opacity hover:opacity-95 min-h-[44px] whitespace-nowrap"
            >
              Take Offline Roll Call
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {user.role === 'bursar' && (
            <button
              type="button"
              onClick={() => onNavigate('fees')}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px] whitespace-nowrap"
            >
              Open MoMo Reconciliation
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {user.role === 'parent' && (
            <button
              type="button"
              onClick={() => onNavigate('parent_hub')}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px] whitespace-nowrap"
            >
              Open Parent Hub
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}
          {user.role === 'student' && (
            <button
              type="button"
              onClick={() => onNavigate('library')}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px] whitespace-nowrap"
            >
              <BookOpen className="w-4 h-4" aria-hidden="true" />
              Open School Library
            </button>
          )}
        </div>
      </div>

      {/* Real-Time Student Clearance & Restriction Banner */}
      {user.role === 'student' && (
        <section
          aria-label="Student Tab Real-Time Status"
          className={`rounded-xl border p-5 space-y-3 ${
            studentHolds.length > 0 ? 'border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40' : 'border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              {studentHolds.length > 0 ? (
                <Lock className="w-5 h-5 text-red-800 dark:text-red-300 shrink-0" aria-hidden="true" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-emerald-800 dark:text-emerald-300 shrink-0" aria-hidden="true" />
              )}
              <h2 className={`text-base font-bold ${studentHolds.length > 0 ? 'text-red-900 dark:text-red-200' : 'text-emerald-900 dark:text-emerald-200'}`}>
                {studentHolds.length > 0
                  ? `Active Student Hold (${studentHolds.length} restriction${studentHolds.length === 1 ? '' : 's'})`
                  : 'Clearance Active — Full Student Tab Access'}
              </h2>
            </div>
            <span className="text-xs font-mono text-slate-700 dark:text-slate-200">Live-synced via Codex Realtime</span>
          </div>

          {studentHolds.length === 0 ? (
            <p className="text-sm text-emerald-900 dark:text-emerald-200">
              Your timetable, homework, terminal report cards, and school library borrowing privileges are active.
            </p>
          ) : (
            <div className="space-y-2">
              {studentHolds.map((hold) => (
                <div key={hold.id} className="rounded-lg border border-red-200 dark:border-red-800/80 bg-white dark:bg-[#0F172A] px-4 py-3 text-sm space-y-1">
                  <div className="font-bold text-red-900 dark:text-red-200 capitalize">
                    {hold.category.replace('_', ' ')} — Blocked:{' '}
                    {[
                      hold.blockPortal ? 'Full Portal' : null,
                      hold.blockGrades ? 'Grades & PDF Cards' : null,
                      hold.blockLibrary ? 'School Library' : null,
                      hold.blockHomework ? 'Homework' : null,
                    ]
                      .filter(Boolean)
                      .join(', ')}
                  </div>
                  <p className="text-slate-700 dark:text-slate-200">{hold.reason}</p>
                  <div className="text-xs font-mono text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    Issued by {hold.restrictedByName}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Live Audio & Video Conferences (Age 12+ Direct vs Under-12 Guardian Proxy) */}
      {user.role === 'student' && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Video className="w-5 h-5 text-blue-700 dark:text-blue-400" aria-hidden="true" />
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Live Audio &amp; Video Classes</h2>
            </div>
            <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
              Policy: Direct Learner Access Age 12+ Only · Under-12 via Parent Guardian
            </span>
          </div>

          {activeStudentConference && (
            <LiveConferenceRoom
              user={user}
              session={activeStudentConference}
              onClose={() => setActiveStudentConference(null)}
              onSessionEnded={() => setActiveStudentConference(null)}
            />
          )}

          {studentLiveRooms.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No live audio &amp; video classroom sessions active right now.
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {studentLiveRooms.map((room) => {
                const safeExternalUrl =
                  room.canJoin && room.externalUrl
                    ? sanitizeSafeExternalConferenceUrl(room.externalUrl).normalizedUrl
                    : null;
                const providerLabel = formatConferenceProviderLabel(room.externalProvider);

                return (
                  <div
                    key={room.id}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-4 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                            room.status === 'live'
                              ? 'bg-red-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {room.status === 'live' && <Radio className="w-3 h-3 animate-pulse" aria-hidden="true" />}
                          {room.status}
                        </span>
                        {safeExternalUrl && (
                          <span className="rounded border border-blue-200 dark:border-blue-800/80 bg-blue-50 dark:bg-blue-950/40 px-2 py-0.5 text-[10px] font-semibold text-blue-800 dark:text-blue-300 whitespace-nowrap">
                            {providerLabel}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-xs text-slate-500 dark:text-slate-400">Code {room.joinCode}</span>
                    </div>
                    <div className="font-bold text-sm text-slate-900 dark:text-white">{room.title}</div>
                    <div className="text-xs text-slate-600 dark:text-slate-300">
                      {room.subject} · {room.className} · Host: {room.hostName}
                    </div>
                    {room.canJoin ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setActiveStudentConference(room)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
                        >
                          <Video className="w-4 h-4" aria-hidden="true" />
                          Join Live Audio &amp; Video Class
                        </button>
                        {safeExternalUrl && (
                          <a
                            href={safeExternalUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full inline-flex items-center justify-center gap-2 rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 px-4 py-2 text-xs font-semibold min-h-[38px]"
                          >
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                            Open in {providerLabel}
                          </a>
                        )}
                      </div>
                    ) : (
                      <div className="rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2">
                        <Lock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{room.accessNotice}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* KPI Grid */}
      {!data ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] animate-pulse p-4" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <span>Active Pupils</span>
              <Users className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">{data.totalStudents}</div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {school.levels.map((l) => formatSchoolLevel(l)).join(' / ')}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <span>Today Attendance</span>
              <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">{data.todayAttendanceRate}%</div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">{data.todayMarkedCount} pupils marked today</div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <span>Term Fee Collection</span>
              <Smartphone className="w-4 h-4 text-amber-700 dark:text-amber-400" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">
              GHS {data.feePaidGhs.toLocaleString('en-GH', {minimumFractionDigits: 2})}
            </div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
              {data.collectionRate}% of GHS {data.feeDueGhs.toLocaleString('en-GH')}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 sm:p-5">
            <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400 dark:text-slate-500">
              <span>Mean Assessment Score</span>
              <FileText className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            </div>
            <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white font-mono tabular-nums">{data.averageGradeScore}%</div>
            <div className="mt-1 text-xs text-slate-600 dark:text-slate-300">{data.gradedEntriesCount} recorded subject grades</div>
          </div>
        </div>
      )}

      {/* Operational Split */}
      {data && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* MoMo Channels & Suspense */}
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Mobile Money Collections by Partner</h2>
              <button
                type="button"
                onClick={() => onNavigate('fees')}
                className="text-xs font-semibold hover:underline"
                style={{color: 'var(--ui-accent-link)'}}
              >
                Manage Ledger
              </button>
            </div>

            {data.suspenseCount > 0 && (isProprietorRole(user.role) || user.role === 'bursar') && (
              <div className="rounded-lg border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 text-sm text-amber-900 dark:text-amber-200">
                  <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>
                    <strong>{data.suspenseCount}</strong> MoMo payment(s) in suspense need manual pupil reference matching.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('fees')}
                  className="text-xs font-semibold text-amber-900 dark:text-amber-200 underline shrink-0"
                >
                  Match Now
                </button>
              </div>
            )}

            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    <th className="py-2.5">Partner Network</th>
                    <th className="py-2.5 text-right">Transactions</th>
                    <th className="py-2.5 text-right">Total Settled (GHS)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {data.momoByProvider.length === 0 ? (
                    <tr>
                      <td colSpan={3} className="py-6 text-center text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        No MoMo transactions recorded this term.
                      </td>
                    </tr>
                  ) : (
                    data.momoByProvider.map((row) => (
                      <tr key={row.provider} className="hover:bg-slate-50 dark:bg-[#161F33]">
                        <td className="py-3 font-medium text-slate-900 dark:text-white">{row.provider}</td>
                        <td className="py-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-200">{row.tx_count}</td>
                        <td className="py-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                          GHS {Number(row.total_ghs).toLocaleString('en-GH', {minimumFractionDigits: 2})}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Background Job Queue */}
          <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Background Worker Queue</h2>
              <Clock className="w-4 h-4 text-slate-400 dark:text-slate-500" aria-hidden="true" />
            </div>

            {data.recentJobs.length === 0 ? (
              <div className="py-6 text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500 text-center">
                No queued SMS digests or batch PDF jobs yet. Trigger a weekly parent report to inspect worker execution.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.recentJobs.map((job) => (
                  <div key={job.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {job.jobType === 'weekly_digest_sms'
                          ? 'Weekly Parent Digest Dispatch'
                          : job.jobType === 'pdf_report_batch'
                            ? 'Bulk PDF Report Cards'
                            : 'CSV / Excel Student Import'}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">{job.resultSummary}</div>
                    </div>
                    <span
                      className={`text-xs font-semibold capitalize shrink-0 ${
                        job.status === 'completed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : job.status === 'failed'
                            ? 'text-red-700 dark:text-red-400'
                            : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
