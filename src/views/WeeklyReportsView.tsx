import React, {useCallback, useEffect, useState} from 'react';
import {CalendarDays, CheckCircle2, Megaphone, MessageSquare, Send, ShieldAlert} from 'lucide-react';
import {
  type AnnouncementCategory,
  type AnnouncementScope,
  type AuthUser,
  type CalendarEventType,
  type ParentMessage,
  type School,
  type SchoolAnnouncement,
  type SchoolCalendarEvent,
  type SchoolClass,
  type Student,
  type WeeklyReport,
  formatRoleLabel,
  isLeadershipRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';

type CommTab = 'digests' | 'newsletters' | 'inbox';

export const WeeklyReportsView: React.FC<{
  user: AuthUser;
  school: School;
}> = ({user, school}) => {
  const [tab, setTab] = useState<CommTab>('digests');
  const [reports, setReports] = useState<WeeklyReport[]>([]);
  const [weekLabel, setWeekLabel] = useState('Week 9 · Term 1');
  const [channel, setChannel] = useState<'WhatsApp' | 'SMS' | 'Portal'>('WhatsApp');
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Newsletters & Calendar
  const [announcements, setAnnouncements] = useState<SchoolAnnouncement[]>([]);
  const [calendarEvents, setCalendarEvents] = useState<SchoolCalendarEvent[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [annScope, setAnnScope] = useState<AnnouncementScope>('school');
  const [annClassId, setAnnClassId] = useState('');
  const [annCategory, setAnnCategory] = useState<AnnouncementCategory>('Newsletter');
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);

  const [calTitle, setCalTitle] = useState('');
  const [calType, setCalType] = useState<CalendarEventType>('pta');
  const [calStart, setCalStart] = useState(new Date().toISOString().slice(0, 10));
  const [calEnd, setCalEnd] = useState(new Date().toISOString().slice(0, 10));
  const [calLevel, setCalLevel] = useState('All School');
  const [calDesc, setCalDesc] = useState('');

  // Parent Inbox & Behavior
  const [messages, setMessages] = useState<ParentMessage[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [replyStudentId, setReplyStudentId] = useState('');
  const [replySubject, setReplySubject] = useState('');
  const [replyBody, setReplyBody] = useState('');

  const [behStudentId, setBehStudentId] = useState('');
  const [behCategory, setBehCategory] = useState<'commendation' | 'behavior' | 'academic' | 'pastoral'>('commendation');
  const [behTitle, setBehTitle] = useState('');
  const [behNote, setBehNote] = useState('');

  const canSend = isLeadershipRole(user.role) || user.role === 'teacher';
  const canManageCalendar = isLeadershipRole(user.role);

  const loadReports = useCallback(async () => {
    const {data} = await apiJson<WeeklyReport[]>('/api/weekly-reports', {
      schoolId: school.id,
      cacheKey: 'weekly_reports',
    });
    setReports(data);
  }, [school.id]);

  const loadCommsData = useCallback(async () => {
    const [annRes, calRes, clsRes, msgRes, stuRes] = await Promise.all([
      apiJson<SchoolAnnouncement[]>('/api/announcements', {schoolId: school.id, cacheKey: 'announcements'}).catch(() => ({
        data: [] as SchoolAnnouncement[],
      })),
      apiJson<SchoolCalendarEvent[]>('/api/calendar', {schoolId: school.id, cacheKey: 'calendar'}).catch(() => ({
        data: [] as SchoolCalendarEvent[],
      })),
      apiJson<SchoolClass[]>('/api/classes', {schoolId: school.id, cacheKey: 'classes'}).catch(() => ({
        data: [] as SchoolClass[],
      })),
      apiJson<ParentMessage[]>('/api/parent/messages', {schoolId: school.id, cacheKey: 'parent_messages_all'}).catch(() => ({
        data: [] as ParentMessage[],
      })),
      apiJson<Student[]>('/api/students', {schoolId: school.id, cacheKey: 'students_all'}).catch(() => ({
        data: [] as Student[],
      })),
    ]);
    setAnnouncements(annRes.data);
    setCalendarEvents(calRes.data);
    setClasses(clsRes.data);
    if (clsRes.data.length > 0) setAnnClassId((prev) => prev || clsRes.data[0].id);
    setMessages(msgRes.data);
    setStudents(stuRes.data);
    if (stuRes.data.length > 0) {
      setReplyStudentId((prev) => prev || stuRes.data[0].id);
      setBehStudentId((prev) => prev || stuRes.data[0].id);
    }
  }, [school.id]);

  useEffect(() => {
    loadReports().catch(() => {});
    loadCommsData().catch(() => {});
  }, [loadReports, loadCommsData]);

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      const {data} = await apiJson<{queuedCount: number; channel: string}>('/api/weekly-reports/generate', {
        method: 'POST',
        idempotencyKey: crypto.randomUUID(),
        body: {weekLabel, channel},
      });
      setStatusMsg(`Queued ${data.queuedCount} parent digests for ${data.channel} delivery via background worker.`);
      await loadReports();
      setTimeout(() => {
        loadReports().catch(() => {});
      }, 2400);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to queue weekly digests');
    }
  };

  const handlePublishAnnouncement = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/announcements', {
        method: 'POST',
        body: {
          scope: annScope,
          classId: annScope === 'class' ? annClassId : null,
          title: annTitle,
          category: annCategory,
          body: annBody,
          pinned: annPinned,
        },
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      setStatusMsg('Announcement published to Parent Hub & school portal.');
      await loadCommsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to publish announcement');
    }
  };

  const handleAddCalendarEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/calendar', {
        method: 'POST',
        body: {
          title: calTitle,
          eventType: calType,
          startDate: calStart,
          endDate: calEnd,
          description: calDesc,
          level: calLevel,
        },
      });
      setCalTitle('');
      setCalDesc('');
      setStatusMsg('Calendar event added and synced to Parent Hub.');
      await loadCommsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to add calendar event');
    }
  };

  const handleSendParentMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyStudentId) return;
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/parent/messages', {
        method: 'POST',
        body: {
          studentId: replyStudentId,
          teacherUserId: user.id,
          subject: replySubject,
          body: replyBody,
        },
      });
      setReplySubject('');
      setReplyBody('');
      setStatusMsg('Message delivered to parent thread.');
      await loadCommsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to send message');
    }
  };

  const handleLogBehaviorNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!behStudentId) return;
    setStatusMsg('');
    setErrorMsg('');
    try {
      await apiJson('/api/behavior-notes', {
        method: 'POST',
        body: {
          studentId: behStudentId,
          category: behCategory,
          title: behTitle,
          note: behNote,
        },
      });
      setBehTitle('');
      setBehNote('');
      setStatusMsg('Pastoral / behavior note recorded and surfaced to parent alerts.');
      await loadCommsData();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save behavior note');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Parent Engagement &amp; Weekly Digests</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Dispatch low-data SMS/WhatsApp weekly summaries, publish newsletters &amp; calendar dates, and reply to Parent Hub threads.
          </p>
        </div>

        <div className="flex flex-wrap gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          {(
            [
              {id: 'digests', label: 'Weekly Digests'},
              {id: 'newsletters', label: 'Newsletters & Calendar'},
              {id: 'inbox', label: `Parent Inbox (${messages.length})`},
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] whitespace-nowrap ${
                tab === t.id ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-lg border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-900 dark:text-red-200">
          {errorMsg}
        </div>
      )}

      {tab === 'digests' && (
        <>
          {canSend && (
            <form onSubmit={handleGenerate} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 flex flex-col sm:flex-row gap-3 sm:items-end">
              <div className="flex-1">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Week Label</label>
                <input
                  type="text"
                  required
                  value={weekLabel}
                  onChange={(e) => setWeekLabel(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[44px] dark:bg-slate-900 dark:text-white"
                />
              </div>
              <div className="sm:w-44">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Channel</label>
                <select
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as 'WhatsApp' | 'SMS' | 'Portal')}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[44px]"
                >
                  <option value="WhatsApp">WhatsApp</option>
                  <option value="SMS">SMS (Low-Data)</option>
                  <option value="Portal">Parent Portal</option>
                </select>
              </div>
              <button
                type="submit"
                style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                className="inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px] whitespace-nowrap"
              >
                <Send className="w-4 h-4" aria-hidden="true" />
                Queue Weekly Digests
              </button>
            </form>
          )}

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-100 dark:divide-slate-800">
            {reports.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">No weekly parent reports dispatched yet.</div>
            ) : (
              reports.map((r) => (
                <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                      <MessageSquare className="w-4 h-4 text-slate-400 dark:text-slate-500 shrink-0" aria-hidden="true" />
                      <span>{r.studentName}</span>
                      <span className="text-xs font-normal text-slate-500 dark:text-slate-400 dark:text-slate-500">
                        · {r.guardianName} ({r.guardianPhone})
                      </span>
                    </div>
                    <p className="text-sm text-slate-700 dark:text-slate-200">{r.summaryText}</p>
                    <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">
                      {r.weekLabel} · {r.channel} · Attendance {r.attendanceRate}% · Avg {r.avgScore}% · Bal GHS {r.feeBalanceGhs.toFixed(2)}
                    </div>
                  </div>
                  <span
                    className={`text-xs font-semibold capitalize shrink-0 ${
                      r.deliveryStatus === 'delivered' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {r.deliveryStatus}
                  </span>
                </div>
              ))
            )}
          </div>
        </>
      )}

      {tab === 'newsletters' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            {canSend && (
              <form onSubmit={handlePublishAnnouncement} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <Megaphone className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Publish Newsletter or Class Announcement</h2>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Audience</label>
                    <select
                      value={annScope}
                      onChange={(e) => setAnnScope(e.target.value as AnnouncementScope)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                    >
                      <option value="school">All School</option>
                      <option value="class">Specific Class</option>
                    </select>
                  </div>
                  {annScope === 'class' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Class</label>
                      <select
                        value={annClassId}
                        onChange={(e) => setAnnClassId(e.target.value)}
                        className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                      >
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">Category</label>
                    <select
                      value={annCategory}
                      onChange={(e) => setAnnCategory(e.target.value as AnnouncementCategory)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                    >
                      <option value="Newsletter">Newsletter</option>
                      <option value="PTA">PTA</option>
                      <option value="Academic">Academic</option>
                      <option value="Class Update">Class Update</option>
                      <option value="Urgent">Urgent</option>
                    </select>
                  </div>
                </div>
                <input
                  type="text"
                  required
                  value={annTitle}
                  onChange={(e) => setAnnTitle(e.target.value)}
                  placeholder="Headline (e.g. Mid-Term Open Day & PTA Forum)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
                <textarea
                  rows={3}
                  required
                  value={annBody}
                  onChange={(e) => setAnnBody(e.target.value)}
                  placeholder="Announcement details for parents and guardians..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
                />
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={annPinned}
                      onChange={(e) => setAnnPinned(e.target.checked)}
                    />
                    Pin to top of Parent Hub
                  </label>
                  <button
                    type="submit"
                    style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                    className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[42px]"
                  >
                    <Send className="w-4 h-4" aria-hidden="true" />
                    Publish Update
                  </button>
                </div>
              </form>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-100 dark:divide-slate-800">
              {announcements.map((a) => (
                <div key={a.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    <span>
                      {a.category} · {a.scope === 'class' ? a.className ?? 'Class' : 'All School'}
                      {a.pinned ? ' · Pinned' : ''}
                    </span>
                    <span className="font-mono">{a.publishedAt.slice(0, 10)}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{a.title}</div>
                  <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{a.body}</p>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    {a.authorName} ({formatRoleLabel(a.authorRole)})
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            {canManageCalendar && (
              <form onSubmit={handleAddCalendarEvent} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Add Academic Calendar Event</h2>
                </div>
                <input
                  type="text"
                  required
                  value={calTitle}
                  onChange={(e) => setCalTitle(e.target.value)}
                  placeholder="Event title (e.g. Speech & Prize-Giving Day)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
                <div className="grid grid-cols-2 gap-3">
                  <select
                    value={calType}
                    onChange={(e) => setCalType(e.target.value as CalendarEventType)}
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                  >
                    <option value="pta">PTA Meeting</option>
                    <option value="exam">Examination</option>
                    <option value="holiday">Mid-Term Break / Holiday</option>
                    <option value="sports">Sports / Inter-House</option>
                    <option value="term_date">Term Date</option>
                  </select>
                  <input
                    type="text"
                    value={calLevel}
                    onChange={(e) => setCalLevel(e.target.value)}
                    placeholder="Scope (e.g. All School)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[40px]"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">Start Date</label>
                    <input
                      type="date"
                      required
                      value={calStart}
                      onChange={(e) => setCalStart(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300 mb-1">End Date</label>
                    <input
                      type="date"
                      required
                      value={calEnd}
                      onChange={(e) => setCalEnd(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[40px] dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <textarea
                  rows={2}
                  required
                  value={calDesc}
                  onChange={(e) => setCalDesc(e.target.value)}
                  placeholder="Schedule details for families..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="w-full rounded-lg px-4 py-2 text-sm font-semibold min-h-[42px]"
                >
                  Save Calendar Event
                </button>
              </form>
            )}

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-100 dark:divide-slate-800">
              {calendarEvents.map((ev) => (
                <div key={ev.id} className="p-4 space-y-1">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    <span className="capitalize font-semibold">{ev.eventType.replace('_', ' ')} · {ev.level}</span>
                    <span className="font-mono">{ev.startDate}</span>
                  </div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{ev.title}</div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{ev.description}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === 'inbox' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33]">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">Direct Parent-Teacher Threads</h2>
            </div>
            {messages.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">No parent messages yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {messages.map((m) => (
                  <div key={m.id} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                      <span>
                        <strong className="text-slate-900 dark:text-white">{m.senderName}</strong> ({formatRoleLabel(m.senderRole)}) ·{' '}
                        {m.studentName ?? 'Pupil'}
                      </span>
                      <span className="font-mono">{m.createdAt.slice(0, 10)}</span>
                    </div>
                    <div className="text-sm font-bold text-slate-900 dark:text-white">{m.subject}</div>
                    <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{m.body}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          {canSend && (
            <div className="lg:col-span-5 space-y-4">
              <form onSubmit={handleSendParentMessage} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Reply / Message Guardian</h2>
                <select
                  value={replyStudentId}
                  onChange={(e) => setReplyStudentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} · Guardian: {s.guardianName}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={replySubject}
                  onChange={(e) => setReplySubject(e.target.value)}
                  placeholder="Subject"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[40px] dark:bg-slate-900 dark:text-white"
                />
                <textarea
                  rows={3}
                  required
                  value={replyBody}
                  onChange={(e) => setReplyBody(e.target.value)}
                  placeholder="Write your reply to the parent..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="w-full rounded-lg px-4 py-2 text-sm font-semibold min-h-[42px]"
                >
                  Send to Parent Hub
                </button>
              </form>

              <form onSubmit={handleLogBehaviorNote} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-slate-700 dark:text-slate-200" aria-hidden="true" />
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">Log Behavior / Pastoral Alert</h2>
                </div>
                <select
                  value={behStudentId}
                  onChange={(e) => setBehStudentId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.firstName} {s.lastName} ({s.className})
                    </option>
                  ))}
                </select>
                <select
                  value={behCategory}
                  onChange={(e) => setBehCategory(e.target.value as typeof behCategory)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[40px]"
                >
                  <option value="commendation">Commendation</option>
                  <option value="academic">Academic Alert</option>
                  <option value="behavior">Conduct / Behavior Note</option>
                  <option value="pastoral">Pastoral Check-In</option>
                </select>
                <input
                  type="text"
                  required
                  value={behTitle}
                  onChange={(e) => setBehTitle(e.target.value)}
                  placeholder="Headline (e.g. Science Club Leadership)"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[40px] dark:bg-slate-900 dark:text-white"
                />
                <textarea
                  rows={2}
                  required
                  value={behNote}
                  onChange={(e) => setBehNote(e.target.value)}
                  placeholder="Details visible in parent alert feed..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-4 py-2 text-sm font-semibold text-slate-800 dark:text-slate-100 hover:bg-slate-50 dark:bg-[#161F33] min-h-[42px]"
                >
                  Record Note
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
