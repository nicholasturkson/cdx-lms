import React, {useEffect, useState} from 'react';
import {AlertTriangle, CheckCircle2, CloudUpload, HardDrive, RefreshCw} from 'lucide-react';
import {
  type AttendanceConflict,
  type AttendanceRecord,
  type AttendanceStatus,
  type AuthUser,
  type School,
  type SchoolClass,
  type Student,
  isLeadershipRole,
} from '../../shared/types';
import {apiJson} from '../lib/api';
import {draftGet, draftSave} from '../lib/offlineStore';

interface LocalRollEntry {
  status: AttendanceStatus;
  note: string;
  version: number;
  clientUpdatedAt: string;
}

export const AttendanceView: React.FC<{
  user: AuthUser;
  school: School;
  classes: SchoolClass[];
  onOutboxChanged: () => void;
}> = ({user, school, classes, onOutboxChanged}) => {
  const [classId, setClassId] = useState(classes[0]?.id ?? '');
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [students, setStudents] = useState<Student[]>([]);
  const [entries, setEntries] = useState<Record<string, LocalRollEntry>>({});
  const [lastSavedLocal, setLastSavedLocal] = useState<string>('');
  const [syncMessage, setSyncMessage] = useState<string>('');
  const [conflicts, setConflicts] = useState<AttendanceConflict[]>([]);
  const [syncing, setSyncing] = useState(false);

  const activeClassId = classId || classes[0]?.id || '';
  const draftKey = `attendance:${activeClassId}:${date}`;
  const canEdit = isLeadershipRole(user.role) || user.role === 'teacher';

  const loadRoll = async () => {
    if (!activeClassId) return;
    const [stuRes, attRes, localDraft] = await Promise.all([
      apiJson<Student[]>(`/api/students?classId=${encodeURIComponent(activeClassId)}`, {
        schoolId: school.id,
        cacheKey: `students:${activeClassId}`,
      }),
      apiJson<AttendanceRecord[]>(
        `/api/attendance?classId=${encodeURIComponent(activeClassId)}&date=${encodeURIComponent(date)}`,
        {
          schoolId: school.id,
          cacheKey: `attendance:${activeClassId}:${date}`,
        },
      ),
      draftGet<Record<string, LocalRollEntry>>(school.id, draftKey),
    ]);

    setStudents(stuRes.data);

    const merged: Record<string, LocalRollEntry> = {};
    for (const s of stuRes.data) {
      const serverRec = attRes.data.find((a) => a.studentId === s.id);
      merged[s.id] = {
        status: serverRec?.status ?? 'present',
        note: serverRec?.note ?? '',
        version: serverRec?.version ?? 0,
        clientUpdatedAt: serverRec?.clientUpdatedAt ?? new Date().toISOString(),
      };
    }

    if (localDraft) {
      for (const [sid, draftVal] of Object.entries(localDraft.data)) {
        merged[sid] = draftVal;
      }
      setLastSavedLocal(localDraft.savedAt);
    } else {
      setLastSavedLocal('');
    }
    setEntries(merged);
  };

  useEffect(() => {
    loadRoll().catch(() => {});
  }, [school.id, activeClassId, date]);

  const updateStatus = async (studentId: string, status: AttendanceStatus) => {
    if (!canEdit) return;
    const prev = entries[studentId] ?? {status: 'present', note: '', version: 0, clientUpdatedAt: ''};
    const next: Record<string, LocalRollEntry> = {
      ...entries,
      [studentId]: {
        ...prev,
        status,
        clientUpdatedAt: new Date().toISOString(),
      },
    };
    setEntries(next);
    const savedAt = await draftSave(school.id, draftKey, next);
    setLastSavedLocal(savedAt);
  };

  const updateNote = async (studentId: string, note: string) => {
    if (!canEdit) return;
    const prev = entries[studentId] ?? {status: 'present', note: '', version: 0, clientUpdatedAt: ''};
    const next: Record<string, LocalRollEntry> = {
      ...entries,
      [studentId]: {
        ...prev,
        note,
        clientUpdatedAt: new Date().toISOString(),
      },
    };
    setEntries(next);
    const savedAt = await draftSave(school.id, draftKey, next);
    setLastSavedLocal(savedAt);
  };

  const handleSync = async (forceOverwrite = false) => {
    if (!activeClassId || students.length === 0) return;
    setSyncing(true);
    setSyncMessage('');
    setConflicts([]);

    const records = students.map((s) => {
      const e = entries[s.id] ?? {status: 'present', note: '', version: 0, clientUpdatedAt: new Date().toISOString()};
      return {
        studentId: s.id,
        classId: activeClassId,
        date,
        status: e.status,
        note: e.note,
        expectedVersion: e.version,
        clientUpdatedAt: e.clientUpdatedAt,
        forceOverwrite,
      };
    });

    try {
      const res = await apiJson<{applied?: number; conflicts?: AttendanceConflict[]; queuedOffline?: boolean}>(
        '/api/attendance/sync',
        {
          method: 'POST',
          schoolId: school.id,
          idempotencyKey: crypto.randomUUID(),
          offlineLabel: `Attendance ${date} (${students.length} pupils)`,
          body: {records},
        },
      );

      if (res.queuedOffline) {
        setSyncMessage('Offline: Roll call saved locally & queued in outbox. It will sync automatically when connection returns.');
        onOutboxChanged();
      } else {
        setSyncMessage(`Synced ${res.data.applied ?? students.length} attendance records safely.`);
        await loadRoll();
      }
    } catch (err) {
      const e = err as Error & {status?: number; payload?: {applied?: number; conflicts?: AttendanceConflict[]}};
      if (e.status === 409 && e.payload?.conflicts) {
        setConflicts(e.payload.conflicts);
        setSyncMessage('Concurrent edit conflict detected. Choose whether to keep your offline draft or accept server records.');
      } else {
        setSyncMessage(e.message);
      }
    } finally {
      setSyncing(false);
    }
  };

  const counts = students.reduce(
    (acc, s) => {
      const st = entries[s.id]?.status ?? 'present';
      acc[st]++;
      return acc;
    },
    {present: 0, absent: 0, late: 0, excused: 0},
  );

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">Offline-First Attendance Roll Call</h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
            Every tap auto-saves locally to IndexedDB for power cuts and weak 2G/3G networks, then syncs idempotently.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {lastSavedLocal && (
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <HardDrive className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
              Saved locally {new Date(lastSavedLocal).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})}
            </span>
          )}
          {canEdit && (
            <button
              type="button"
              disabled={syncing || students.length === 0}
              onClick={() => handleSync(false)}
              style={{backgroundColor: 'var(--brand-primary)', color: 'var(--brand-primary-text)'}}
              className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold min-h-[44px]"
            >
              <CloudUpload className="w-4 h-4" aria-hidden="true" />
              {syncing ? 'Syncing...' : 'Sync Roll Call'}
            </button>
          )}
        </div>
      </div>

      {/* Filters & Live Tally */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white dark:bg-[#0F172A] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
        <div className="flex flex-wrap gap-3">
          <select
            value={activeClassId}
            onChange={(e) => setClassId(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm font-medium min-h-[44px]"
          >
            {classes.map((c) => (
              <option key={c.id} value={c.id}>{c.name} ({c.level})</option>
            ))}
          </select>
          <input
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F172A] px-3 py-2 text-sm font-mono min-h-[44px]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-700 dark:text-slate-200 font-mono tabular-nums">
          <span>Present: <strong className="text-emerald-700 dark:text-emerald-400">{counts.present}</strong></span>
          <span>·</span>
          <span>Late: <strong className="text-amber-700 dark:text-amber-400">{counts.late}</strong></span>
          <span>·</span>
          <span>Absent: <strong className="text-red-700 dark:text-red-400">{counts.absent}</strong></span>
          <span>·</span>
          <span>Excused: <strong className="text-slate-700 dark:text-slate-200">{counts.excused}</strong></span>
        </div>
      </div>

      {syncMessage && (
        <div className="rounded-lg border border-emerald-200 dark:border-emerald-800/80 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{syncMessage}</span>
        </div>
      )}

      {conflicts.length > 0 && (
        <div className="rounded-xl border border-amber-300 dark:border-amber-700/80 bg-amber-50 dark:bg-amber-950/40 p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm font-bold text-amber-900 dark:text-amber-200">
            <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{conflicts.length} Sync Conflict(s) Detected</span>
          </div>
          <p className="text-xs text-amber-900 dark:text-amber-200">
            Another device updated this class roll while you were offline. Review below:
          </p>
          <div className="space-y-1 text-xs text-amber-950 dark:text-amber-200 font-mono">
            {conflicts.map((c) => (
              <div key={c.studentId}>
                Pupil {c.studentId}: Server has "{c.serverStatus}" (v{c.serverVersion}) vs Your draft "{c.clientStatus}"
              </div>
            ))}
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => handleSync(true)}
              className="rounded-lg bg-amber-800 text-white px-3.5 py-2 text-xs font-semibold min-h-[40px]"
            >
              Keep My Offline Draft (Overwrite)
            </button>
            <button
              type="button"
              onClick={() => {
                setConflicts([]);
                loadRoll();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-amber-700 bg-white dark:bg-[#0F172A] text-amber-900 dark:text-amber-200 px-3.5 py-2 text-xs font-semibold min-h-[40px]"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              Accept Server Records
            </button>
          </div>
        </div>
      )}

      {/* Touch-First Roll Call List */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] divide-y divide-slate-100 dark:divide-slate-800">
        {students.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400 dark:text-slate-500">No active pupils in this class yet.</div>
        ) : (
          students.map((s) => {
            const entry = entries[s.id] ?? {status: 'present', note: '', version: 0, clientUpdatedAt: ''};
            return (
              <div key={s.id} className="p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 dark:text-white text-sm sm:text-base">
                    {s.firstName} {s.lastName}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 dark:text-slate-500 font-mono">
                    {s.studentCode} · {s.guardianName} ({s.guardianPhone})
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                  <div className="grid grid-cols-4 gap-1.5">
                    {(['present', 'late', 'absent', 'excused'] as AttendanceStatus[]).map((st) => {
                      const active = entry.status === st;
                      const activeStyle =
                        st === 'present'
                          ? 'bg-emerald-800 text-white border-emerald-800'
                          : st === 'late'
                            ? 'bg-amber-700 text-white border-amber-700'
                            : st === 'absent'
                              ? 'bg-red-700 text-white border-red-700'
                              : 'bg-slate-800 text-white border-slate-800';
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={!canEdit}
                          onClick={() => updateStatus(s.id, st)}
                          className={`px-3 py-2 rounded-lg border text-xs font-semibold capitalize min-h-[44px] transition-colors ${
                            active ? activeStyle : 'bg-white dark:bg-[#0F172A] text-slate-700 dark:text-slate-200 border-slate-300 dark:border-slate-700 hover:bg-slate-50 dark:bg-[#161F33]'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={entry.note}
                    onChange={(e) => updateNote(s.id, e.target.value)}
                    placeholder="Optional note (e.g. sick)"
                    className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-2 text-xs min-h-[44px] sm:w-48"
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
