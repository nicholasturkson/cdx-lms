import React, {useCallback, useEffect, useState} from 'react';
import {CalendarDays, CheckCircle2, ClipboardList, ExternalLink, FileText, Lock, Plus, Radio, Video} from 'lucide-react';
import {
  formatConferenceProviderLabel,
  isLeadershipRole,
  sanitizeSafeExternalConferenceUrl,
  type AuthUser,
  type ConferenceRoomSummary,
  type HomeworkAssignment,
  type LessonNote,
  type School,
  type SchoolClass,
  type StudentRestriction,
  type TimetableSlot,
} from '../../shared/types';
import {apiJson, subscribeSchoolEvents} from '../lib/api';
import {LiveConferenceRoom} from '../components/LiveConferenceRoom';

export const P2AcademicsView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  restrictions?: StudentRestriction[];
}> = ({user, school, classes, restrictions = []}) => {
  const [tab, setTab] = useState<'timetable' | 'homework' | 'live_classes' | 'lessons'>('timetable');
  const [timetable, setTimetable] = useState<TimetableSlot[]>([]);
  const [homework, setHomework] = useState<HomeworkAssignment[]>([]);
  const [lessonNotes, setLessonNotes] = useState<LessonNote[]>([]);
  const [liveRooms, setLiveRooms] = useState<ConferenceRoomSummary[]>([]);
  const [activeConferenceRoom, setActiveConferenceRoom] = useState<ConferenceRoomSummary | null>(null);

  // Forms
  const [hwTitle, setHwTitle] = useState('');
  const [hwSubject, setHwSubject] = useState('Core Mathematics');
  const [hwInstructions, setHwInstructions] = useState('');
  const [hwClassId, setHwClassId] = useState(classes[0]?.id ?? '');

  const [lnSubject, setLnSubject] = useState('Core Mathematics');
  const [lnWeek, setLnWeek] = useState(9);
  const [lnStrand, setLnStrand] = useState('');
  const [lnSubStrand, setLnSubStrand] = useState('');
  const [lnContent, setLnContent] = useState('');

  const isLeader = isLeadershipRole(user.role);
  const canTeach = isLeader || user.role === 'teacher';

  const homeworkBlocked =
    user.role === 'student' &&
    restrictions.some(
      (r) => r.isActive && user.linkedStudentIds.includes(r.studentId) && (r.blockHomework || r.blockPortal),
    );
  const portalBlocked =
    user.role === 'student' &&
    restrictions.some((r) => r.isActive && user.linkedStudentIds.includes(r.studentId) && r.blockPortal);

  const loadAll = useCallback(async () => {
    const ttPromise = portalBlocked
      ? Promise.resolve({data: [] as TimetableSlot[]})
      : apiJson<TimetableSlot[]>('/api/p2/timetable', {schoolId: school.id, cacheKey: 'p2_timetable'}).catch(() => ({
          data: [] as TimetableSlot[],
        }));
    const hwPromise = homeworkBlocked
      ? Promise.resolve({data: [] as HomeworkAssignment[]})
      : apiJson<HomeworkAssignment[]>('/api/p2/homework', {schoolId: school.id, cacheKey: 'p2_homework'}).catch(() => ({
          data: [] as HomeworkAssignment[],
        }));
    const lnPromise = canTeach
      ? apiJson<LessonNote[]>('/api/p2/lesson-notes', {schoolId: school.id, cacheKey: 'p2_lesson_notes'}).catch(() => ({
          data: [] as LessonNote[],
        }))
      : Promise.resolve({data: [] as LessonNote[]});

    const roomsPromise = apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id}).catch(() => ({
      data: [] as ConferenceRoomSummary[],
    }));

    const [tt, hw, ln, rms] = await Promise.all([ttPromise, hwPromise, lnPromise, roomsPromise]);
    setTimetable(tt.data);
    setHomework(hw.data);
    setLessonNotes(ln.data);
    setLiveRooms(rms.data);
  }, [school.id, canTeach, portalBlocked, homeworkBlocked]);

  useEffect(() => {
    loadAll().catch(() => {});
    return subscribeSchoolEvents((eventName) => {
      if (eventName === 'conference_live' || eventName === 'conference_ended') {
        apiJson<ConferenceRoomSummary[]>('/api/conference/rooms', {schoolId: school.id})
          .then(({data}) => setLiveRooms(data))
          .catch(() => {});
      }
    });
  }, [loadAll, school.id]);

  const handleAddHomework = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiJson('/api/p2/homework', {
      method: 'POST',
      body: {
        classId: hwClassId || classes[0]?.id,
        subject: hwSubject,
        title: hwTitle,
        instructions: hwInstructions,
        dueDate: new Date(Date.now() + 86400000 * 3).toISOString().slice(0, 10),
      },
    });
    setHwTitle('');
    setHwInstructions('');
    await loadAll();
  };

  const handleAddLessonNote = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiJson('/api/p2/lesson-notes', {
      method: 'POST',
      body: {
        classId: classes[0]?.id,
        subject: lnSubject,
        weekNumber: lnWeek,
        strand: lnStrand,
        subStrand: lnSubStrand,
        content: lnContent,
        status: 'submitted',
      },
    });
    setLnStrand('');
    setLnSubStrand('');
    setLnContent('');
    await loadAll();
  };

  const handleApproveLesson = async (id: string) => {
    await apiJson(`/api/p2/lesson-notes/${id}/status`, {
      method: 'PATCH',
      body: {status: 'approved'},
    });
    await loadAll();
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Timetable, Homework & Lesson Notes</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Class timetables, homework assignments, and Head / Principal lesson note approvals.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setTab('timetable')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'timetable' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
            Timetable
          </button>
          <button
            type="button"
            onClick={() => setTab('homework')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'homework' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5" aria-hidden="true" />
            Homework
          </button>
          <button
            type="button"
            onClick={() => setTab('live_classes')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
              tab === 'live_classes' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
            }`}
          >
            <Video className="w-3.5 h-3.5" aria-hidden="true" />
            Live Classes
          </button>
          {canTeach && (
            <button
              type="button"
              onClick={() => setTab('lessons')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md min-h-[36px] ${
                tab === 'lessons' ? 'bg-white dark:bg-[#0F172A] text-slate-900 dark:text-white shadow-xs' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FileText className="w-3.5 h-3.5" aria-hidden="true" />
              Lesson Notes
            </button>
          )}
        </div>
      </div>

      {tab === 'timetable' && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] overflow-hidden">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] text-left text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="px-4 py-3">Day</th>
                <th className="px-4 py-3">Time</th>
                <th className="px-4 py-3">Class</th>
                <th className="px-4 py-3">Subject</th>
                <th className="px-4 py-3">Teacher</th>
                <th className="px-4 py-3">Room</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {timetable.map((slot) => (
                <tr key={slot.id} className="hover:bg-slate-50 dark:bg-[#161F33]">
                  <td className="px-4 py-3 font-semibold text-slate-900 dark:text-white">{slot.dayOfWeek}</td>
                  <td className="px-4 py-3 font-mono text-xs">{slot.startTime} – {slot.endTime}</td>
                  <td className="px-4 py-3">{slot.className}</td>
                  <td className="px-4 py-3 font-medium text-slate-900 dark:text-white">{slot.subject}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{slot.teacherName}</td>
                  <td className="px-4 py-3 text-slate-600 dark:text-slate-300">{slot.room}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'homework' && (
        homeworkBlocked ? (
          <div className="rounded-xl border border-red-200 dark:border-red-800/80 bg-red-50 dark:bg-red-950/40 p-6 flex items-start gap-3 text-red-900 dark:text-red-200">
            <Lock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h2 className="text-base font-bold">Homework Access Restricted</h2>
              <p className="text-sm text-red-800 dark:text-red-300 mt-1">
                {restrictions.find((r) => r.isActive && (r.blockHomework || r.blockPortal))?.reason}
              </p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className={`${canTeach ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-3`}>
              {homework.map((hw) => (
                <div key={hw.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                    <span>{hw.className} · {hw.subject}</span>
                    <span className="font-mono">Due {hw.dueDate}</span>
                  </div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">{hw.title}</h3>
                  <p className="text-sm text-slate-700 dark:text-slate-200">{hw.instructions}</p>
                  <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Assigned by {hw.createdBy}</div>
                </div>
              ))}
            </div>

            {canTeach && (
              <form onSubmit={handleAddHomework} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
                <h2 className="text-base font-bold text-slate-900 dark:text-white">Post Homework Assignment</h2>
                <select
                  value={hwClassId || classes[0]?.id}
                  onChange={(e) => setHwClassId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm bg-white dark:bg-[#0F172A] min-h-[42px]"
                >
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  value={hwSubject}
                  onChange={(e) => setHwSubject(e.target.value)}
                  placeholder="Subject"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
                <input
                  type="text"
                  required
                  value={hwTitle}
                  onChange={(e) => setHwTitle(e.target.value)}
                  placeholder="Assignment Title"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
                />
                <textarea
                  required
                  rows={3}
                  value={hwInstructions}
                  onChange={(e) => setHwInstructions(e.target.value)}
                  placeholder="Instructions for learners..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
                />
                <button
                  type="submit"
                  style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                  className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
                >
                  <Plus className="w-4 h-4" aria-hidden="true" />
                  Publish Homework
                </button>
              </form>
            )}
          </div>
        )
      )}

      {tab === 'live_classes' && (
        <div className="space-y-4">
          {activeConferenceRoom && (
            <LiveConferenceRoom
              user={user}
              session={activeConferenceRoom}
              onClose={() => setActiveConferenceRoom(null)}
              onSessionEnded={() => {
                setActiveConferenceRoom(null);
                void loadAll();
              }}
            />
          )}

          {liveRooms.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center text-sm text-slate-500 dark:text-slate-400">
              No live audio &amp; video classroom sessions available right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {liveRooms.map((room) => {
                const safeExternalUrl =
                  room.canJoin && room.externalUrl
                    ? sanitizeSafeExternalConferenceUrl(room.externalUrl).normalizedUrl
                    : null;
                const providerLabel = formatConferenceProviderLabel(room.externalProvider);

                return (
                  <div
                    key={room.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3"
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
                    <h3 className="text-base font-bold text-slate-900 dark:text-white">{room.title}</h3>
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {room.subject} · {room.className} · Host: {room.hostName}
                    </p>
                    {room.canJoin ? (
                      <div className="space-y-2">
                        <button
                          type="button"
                          onClick={() => setActiveConferenceRoom(room)}
                          style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
                          className="w-full inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold min-h-[40px]"
                        >
                          <Video className="w-4 h-4" aria-hidden="true" />
                          Join Live Audio &amp; Video Room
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
        </div>
      )}

      {tab === 'lessons' && canTeach && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-3">
            {lessonNotes.map((ln) => (
              <div key={ln.id} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">
                  <span>Week {ln.weekNumber} · {ln.className} · {ln.subject}</span>
                  <span
                    className={`font-semibold capitalize ${
                      ln.status === 'approved' ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {ln.status}
                  </span>
                </div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {ln.strand} — {ln.subStrand}
                </h3>
                <p className="text-sm text-slate-700 dark:text-slate-200">{ln.content}</p>
                <div className="flex items-center justify-between pt-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500">Prepared by {ln.authorName}</span>
                  {isLeader && ln.status !== 'approved' && (
                    <button
                      type="button"
                      onClick={() => handleApproveLesson(ln.id)}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-300 hover:underline"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                      Approve Lesson Note
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddLessonNote} className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-5 space-y-3 self-start">
            <h2 className="text-base font-bold text-slate-900 dark:text-white">Submit Lesson Note</h2>
            <div className="grid grid-cols-2 gap-2">
              <input
                type="text"
                required
                value={lnSubject}
                onChange={(e) => setLnSubject(e.target.value)}
                placeholder="Subject"
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px]"
              />
              <input
                type="number"
                min={1}
                max={20}
                value={lnWeek}
                onChange={(e) => setLnWeek(Number(e.target.value))}
                placeholder="Week"
                className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm font-mono min-h-[42px]"
              />
            </div>
            <input
              type="text"
              required
              value={lnStrand}
              onChange={(e) => setLnStrand(e.target.value)}
              placeholder="Strand (e.g. Number)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
            />
            <input
              type="text"
              required
              value={lnSubStrand}
              onChange={(e) => setLnSubStrand(e.target.value)}
              placeholder="Sub-strand (e.g. Fractions & Ratios)"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm min-h-[42px] dark:bg-slate-900 dark:text-white"
            />
            <textarea
              required
              rows={3}
              value={lnContent}
              onChange={(e) => setLnContent(e.target.value)}
              placeholder="Learning objectives, starter activity, and assessment..."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-sm dark:bg-slate-900 dark:text-white"
            />
            <button
              type="submit"
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
            >
              Submit for Head Approval
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

