import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import type {WebSocket} from 'ws';
import {
  inferConferenceProviderFromUrl,
  type AuthUser,
  type ConferenceAccessStatus,
  type ConferenceChatMessage,
  type ConferenceEligibleStudent,
  type ConferenceParticipant,
  type ConferenceParticipantRole,
  type ConferenceRoomSummary,
  type ExternalConferenceProvider,
  type LiveClassMode,
  type LiveClassSession,
  type LiveClassStatus,
} from '../shared/types.ts';

export const MIN_LEARNER_DIRECT_AGE = 12;

export function computeAgeYearsFromDob(dob: string | null | undefined, refDate = new Date()): number | null {
  if (!dob || typeof dob !== 'string') return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;

  const refYear = refDate.getUTCFullYear();
  const refMonth = refDate.getUTCMonth() + 1;
  const refDay = refDate.getUTCDate();

  let age = refYear - year;
  if (refMonth < month || (refMonth === month && refDay < day)) {
    age -= 1;
  }
  return age >= 0 ? age : null;
}

export function mapLiveSessionRow(r: Record<string, unknown>): LiveClassSession {
  const externalUrl = r.external_url ? String(r.external_url) : null;
  const rawProvider = r.external_provider ? String(r.external_provider) : '';
  const externalProvider = (
    rawProvider && rawProvider !== 'custom_av'
      ? rawProvider
      : externalUrl
        ? inferConferenceProviderFromUrl(externalUrl)
        : 'custom_av'
  ) as ExternalConferenceProvider;

  return {
    id: String(r.id),
    schoolId: String(r.school_id),
    classId: String(r.class_id),
    className: r.class_name ? String(r.class_name) : undefined,
    subject: String(r.subject),
    title: String(r.title),
    topic: String(r.topic),
    mode: String(r.mode) as LiveClassMode,
    meetingLink: String(r.meeting_link),
    externalProvider,
    externalUrl,
    joinCode: String(r.join_code),
    scheduledStart: String(r.scheduled_start),
    status: String(r.status) as LiveClassStatus,
    hostUserId: String(r.host_user_id),
    hostName: String(r.host_name),
    attendeeCount: Number(r.attendee_count),
    notes: String(r.notes),
    startedAt: r.started_at ? String(r.started_at) : null,
    endedAt: r.ended_at ? String(r.ended_at) : null,
    minLearnerAge: Number(r.min_learner_age ?? MIN_LEARNER_DIRECT_AGE),
    allowParentGuardian: Boolean(r.allow_parent_guardian ?? 1),
    avEnabled: Boolean(r.av_enabled ?? 1),
  };
}

interface StudentDbRow {
  id: string;
  school_id: string;
  class_id: string;
  class_name: string | null;
  first_name: string;
  last_name: string;
  dob: string;
  guardian_phone: string;
  guardian_email: string;
}

function getLinkedStudentsForUser(db: Database.Database, user: AuthUser): StudentDbRow[] {
  const baseQuery = `
    SELECT s.id, s.school_id, s.class_id, c.name as class_name, s.first_name, s.last_name, s.dob, s.guardian_phone, s.guardian_email
    FROM students s
    LEFT JOIN classes c ON s.class_id = c.id AND c.school_id = s.school_id
    WHERE s.school_id = ?
  `;
  const linkedIds = Array.isArray(user.linkedStudentIds) ? user.linkedStudentIds.filter(Boolean) : [];
  if (linkedIds.length > 0) {
    const placeholders = linkedIds.map(() => '?').join(', ');
    return db.prepare(`${baseQuery} AND s.id IN (${placeholders})`).all(user.schoolId, ...linkedIds) as StudentDbRow[];
  }
  if (user.role === 'parent') {
    return db
      .prepare(`${baseQuery} AND (LOWER(s.guardian_email) = LOWER(?) OR s.guardian_phone = ?)`)
      .all(user.schoolId, user.email, user.phone) as StudentDbRow[];
  }
  return [];
}

function hasPortalHold(db: Database.Database, schoolId: string, studentId: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 FROM student_restrictions WHERE school_id = ? AND student_id = ? AND is_active = 1 AND block_portal = 1 LIMIT 1`,
    )
    .get(schoolId, studentId);
  return Boolean(row);
}

export interface ConferenceAccessDecision {
  allowed: boolean;
  httpStatus: number;
  accessStatus: ConferenceAccessStatus;
  participantRole: ConferenceParticipantRole;
  notice: string;
  code?: string;
  representingStudent?: ConferenceEligibleStudent;
  eligibleStudents: ConferenceEligibleStudent[];
}

export function evaluateConferenceAccess(
  db: Database.Database,
  user: AuthUser,
  session: LiveClassSession,
  requestedStudentId?: string,
): ConferenceAccessDecision {
  const minAge = session.minLearnerAge ?? MIN_LEARNER_DIRECT_AGE;

  if (session.schoolId !== user.schoolId) {
    return {
      allowed: false,
      httpStatus: 403,
      accessStatus: 'blocked_not_enrolled',
      participantRole: 'learner_12_plus',
      notice: 'Cross-school conference access denied.',
      eligibleStudents: [],
    };
  }

  // Staff / Teacher / Leadership access
  if (
    user.role === 'teacher' ||
    user.role === 'head_principal' ||
    user.role === 'school_admin' ||
    user.role === 'proprietor' ||
    user.role === 'school_owner'
  ) {
    const isHost = user.id === session.hostUserId || user.role === 'teacher';
    return {
      allowed: true,
      httpStatus: 200,
      accessStatus: 'allowed_host',
      participantRole: isHost ? 'teacher_host' : 'staff_observer',
      notice: isHost ? 'Host Controls & Full A/V Active' : 'School Leadership Observer Access',
      eligibleStudents: [],
    };
  }

  const linkedStudents = getLinkedStudentsForUser(db, user);
  const eligibleStudents: ConferenceEligibleStudent[] = linkedStudents.map((s) => {
    const ageYears = computeAgeYearsFromDob(s.dob);
    const meetsLearnerAge12 = ageYears !== null && ageYears >= minAge;
    return {
      id: s.id,
      fullName: `${s.first_name} ${s.last_name}`.trim(),
      ageYears,
      classId: s.class_id,
      className: s.class_name ?? 'Assigned Class',
      meetsLearnerAge12,
      requiresGuardianProxy: !meetsLearnerAge12,
    };
  });

  // Student self-join rule: strictly Age 12+ only
  if (user.role === 'student') {
    const chosen = requestedStudentId
      ? eligibleStudents.find((s) => s.id === requestedStudentId)
      : eligibleStudents.find((s) => s.classId === session.classId) ?? eligibleStudents[0];

    if (!chosen || chosen.classId !== session.classId) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_not_enrolled',
        participantRole: 'learner_12_plus',
        notice: 'This live conference is restricted to learners enrolled in this class.',
        code: 'NOT_ENROLLED',
        eligibleStudents,
      };
    }

    if (hasPortalHold(db, user.schoolId, chosen.id)) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_portal_hold',
        participantRole: 'learner_12_plus',
        notice: 'Your Student Tab has an active administrative or fee portal hold.',
        code: 'PORTAL_HOLD',
        representingStudent: chosen,
        eligibleStudents,
      };
    }

    if (!chosen.meetsLearnerAge12) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_under_12_requires_guardian',
        participantRole: 'learner_12_plus',
        notice: `Age ${minAge}+ required for direct learner access${chosen.ageYears !== null ? ` (${chosen.fullName} is age ${chosen.ageYears})` : ''}. A Parent / Guardian must join on your behalf from the Parent Hub.`,
        code: 'AGE_GUARDIAN_REQUIRED',
        representingStudent: chosen,
        eligibleStudents,
      };
    }

    return {
      allowed: true,
      httpStatus: 200,
      accessStatus: 'allowed_learner_12_plus',
      participantRole: 'learner_12_plus',
      notice: `Direct learner A/V access verified (Age ${chosen.ageYears} · ${minAge}+ eligible).`,
      representingStudent: chosen,
      eligibleStudents,
    };
  }

  // Parent Guardian proxy rule: represents learners under 12 in this class
  if (user.role === 'parent') {
    const classChildren = eligibleStudents.filter((s) => s.classId === session.classId);
    if (classChildren.length === 0) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_not_enrolled',
        participantRole: 'parent_guardian',
        notice: 'None of your linked children are enrolled in this class.',
        code: 'NOT_ENROLLED',
        eligibleStudents,
      };
    }

    if (!session.allowParentGuardian) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_not_enrolled',
        participantRole: 'parent_guardian',
        notice: 'Parent guardian entry is disabled for this session.',
        eligibleStudents,
      };
    }

    const under12Children = classChildren.filter((s) => s.requiresGuardianProxy);
    const chosen = requestedStudentId
      ? classChildren.find((s) => s.id === requestedStudentId)
      : under12Children[0] ?? classChildren[0];

    if (!chosen) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_not_enrolled',
        participantRole: 'parent_guardian',
        notice: 'Selected learner is not enrolled in this class.',
        eligibleStudents,
      };
    }

    if (chosen.meetsLearnerAge12) {
      return {
        allowed: false,
        httpStatus: 403,
        accessStatus: 'blocked_not_enrolled',
        participantRole: 'parent_guardian',
        notice: `${chosen.fullName} is age ${chosen.ageYears} (${minAge}+) and joins directly via the Student portal. Parent Guardian conference access is reserved for learners under ${minAge}.`,
        code: 'LEARNER_DIRECT_ONLY',
        representingStudent: chosen,
        eligibleStudents,
      };
    }

    return {
      allowed: true,
      httpStatus: 200,
      accessStatus: 'allowed_parent_guardian',
      participantRole: 'parent_guardian',
      notice: `Joining as Parent Guardian for ${chosen.fullName}${chosen.ageYears !== null ? ` (Age ${chosen.ageYears}, under ${minAge})` : ''}.`,
      representingStudent: chosen,
      eligibleStudents,
    };
  }

  return {
    allowed: false,
    httpStatus: 403,
    accessStatus: 'blocked_not_enrolled',
    participantRole: 'learner_12_plus',
    notice: 'Role not permitted in live classroom conferences.',
    eligibleStudents,
  };
}

export function buildConferenceSummaryForUser(
  db: Database.Database,
  user: AuthUser,
  session: LiveClassSession,
): ConferenceRoomSummary {
  const decision = evaluateConferenceAccess(db, user, session);
  const activeCount = conferenceRoomManager.getParticipantCount(session.id);
  const canExposeLinks = decision.allowed;
  return {
    ...session,
    meetingLink: canExposeLinks ? session.meetingLink : '',
    externalUrl: canExposeLinks ? (session.externalUrl ?? null) : null,
    activeParticipants: activeCount,
    accessStatus: decision.accessStatus,
    canJoin: decision.allowed && session.status === 'live',
    accessNotice:
      session.status !== 'live' && decision.allowed
        ? `Session is ${session.status}. ${decision.notice}`
        : decision.notice,
    eligibleStudents: decision.eligibleStudents,
  };
}

interface RoomState {
  sessionId: string;
  schoolId: string;
  participants: Map<string, ConferenceParticipant>;
  sockets: Map<string, WebSocket>;
  chat: ConferenceChatMessage[];
}

class ConferenceRoomManager {
  private rooms = new Map<string, RoomState>();

  private getOrCreateRoom(sessionId: string, schoolId: string): RoomState {
    let room = this.rooms.get(sessionId);
    if (!room) {
      room = {
        sessionId,
        schoolId,
        participants: new Map(),
        sockets: new Map(),
        chat: [],
      };
      this.rooms.set(sessionId, room);
    }
    return room;
  }

  getParticipantCount(sessionId: string): number {
    return this.rooms.get(sessionId)?.participants.size ?? 0;
  }

  getRoomSnapshot(sessionId: string): {
    participants: ConferenceParticipant[];
    chat: ConferenceChatMessage[];
  } {
    const room = this.rooms.get(sessionId);
    if (!room) {
      return {participants: [], chat: []};
    }
    return {
      participants: Array.from(room.participants.values()),
      chat: [...room.chat],
    };
  }

  getParticipant(sessionId: string, participantId: string): ConferenceParticipant | undefined {
    return this.rooms.get(sessionId)?.participants.get(participantId);
  }

  joinParticipant(params: {
    db: Database.Database;
    sessionId: string;
    schoolId: string;
    userId: string;
    displayName: string;
    role: ConferenceParticipantRole;
    representingStudentId?: string;
    representingStudentName?: string;
    representingStudentAge?: number | null;
    audioEnabled?: boolean;
    videoEnabled?: boolean;
  }): {participant: ConferenceParticipant; snapshot: {participants: ConferenceParticipant[]; chat: ConferenceChatMessage[]}} {
    const room = this.getOrCreateRoom(params.sessionId, params.schoolId);

    // Deduplicate existing session participant for same user + student
    for (const [existingId, existing] of room.participants.entries()) {
      if (
        existing.userId === params.userId &&
        (existing.representingStudentId ?? '') === (params.representingStudentId ?? '')
      ) {
        room.participants.delete(existingId);
        const existingSock = room.sockets.get(existingId);
        if (existingSock) {
          room.sockets.delete(existingId);
          try {
            existingSock.close();
          } catch {
            // Ignore close failure
          }
        }
      }
    }

    const participantId = `conf_${crypto.randomUUID().slice(0, 10)}`;
    const participant: ConferenceParticipant = {
      id: participantId,
      sessionId: params.sessionId,
      schoolId: params.schoolId,
      userId: params.userId,
      displayName: params.displayName,
      role: params.role,
      representingStudentId: params.representingStudentId,
      representingStudentName: params.representingStudentName,
      representingStudentAge: params.representingStudentAge,
      audioEnabled: params.audioEnabled ?? true,
      videoEnabled: params.videoEnabled ?? true,
      screenSharing: false,
      handRaised: false,
      joinedAt: new Date().toISOString(),
    };

    room.participants.set(participantId, participant);
    params.db
      .prepare('UPDATE live_class_sessions SET attendee_count = ? WHERE id = ? AND school_id = ?')
      .run(room.participants.size, params.sessionId, params.schoolId);

    const snapshot = this.getRoomSnapshot(params.sessionId);
    this.broadcastWs(params.sessionId, {
      type: 'room:state',
      sessionId: params.sessionId,
      ...snapshot,
    });

    return {participant, snapshot};
  }

  attachWebSocket(sessionId: string, schoolId: string, participantId: string, ws: WebSocket): void {
    const room = this.getOrCreateRoom(sessionId, schoolId);
    room.sockets.set(participantId, ws);
    this.sendWs(ws, {
      type: 'room:state',
      sessionId,
      ...this.getRoomSnapshot(sessionId),
    });
  }

  leaveParticipant(db: Database.Database, sessionId: string, schoolId: string, participantId: string): void {
    const room = this.rooms.get(sessionId);
    if (!room) return;
    room.participants.delete(participantId);
    const sock = room.sockets.get(participantId);
    if (sock) {
      room.sockets.delete(participantId);
    }
    db.prepare('UPDATE live_class_sessions SET attendee_count = ? WHERE id = ? AND school_id = ?').run(
      room.participants.size,
      sessionId,
      schoolId,
    );
    const snapshot = this.getRoomSnapshot(sessionId);
    this.broadcastWs(sessionId, {
      type: 'room:state',
      sessionId,
      ...snapshot,
    });
  }

  updateMedia(params: {
    sessionId: string;
    participantId: string;
    audioEnabled?: boolean;
    videoEnabled?: boolean;
    screenSharing?: boolean;
    handRaised?: boolean;
  }): ConferenceParticipant | null {
    const room = this.rooms.get(params.sessionId);
    const p = room?.participants.get(params.participantId);
    if (!room || !p) return null;

    if (params.audioEnabled !== undefined) p.audioEnabled = params.audioEnabled;
    if (params.videoEnabled !== undefined) p.videoEnabled = params.videoEnabled;
    if (params.screenSharing !== undefined) p.screenSharing = params.screenSharing;
    if (params.handRaised !== undefined) p.handRaised = params.handRaised;

    this.broadcastWs(params.sessionId, {
      type: 'room:state',
      sessionId: params.sessionId,
      ...this.getRoomSnapshot(params.sessionId),
    });
    return p;
  }

  muteAllLearners(sessionId: string): void {
    const room = this.rooms.get(sessionId);
    if (!room) return;
    for (const p of room.participants.values()) {
      if (p.role === 'learner_12_plus' || p.role === 'parent_guardian') {
        p.audioEnabled = false;
      }
    }
    this.broadcastWs(sessionId, {
      type: 'room:state',
      sessionId,
      ...this.getRoomSnapshot(sessionId),
    });
  }

  addChatMessage(params: {
    sessionId: string;
    senderParticipantId: string;
    senderName: string;
    senderRole: ConferenceParticipantRole;
    message: string;
  }): ConferenceChatMessage | null {
    const room = this.rooms.get(params.sessionId);
    if (!room) return null;
    const msg: ConferenceChatMessage = {
      id: `cmsg_${crypto.randomUUID().slice(0, 8)}`,
      sessionId: params.sessionId,
      senderParticipantId: params.senderParticipantId,
      senderName: params.senderName,
      senderRole: params.senderRole,
      message: params.message.trim(),
      sentAt: new Date().toISOString(),
    };
    room.chat.push(msg);
    if (room.chat.length > 100) {
      room.chat = room.chat.slice(-100);
    }
    this.broadcastWs(params.sessionId, {
      type: 'chat:message',
      sessionId: params.sessionId,
      message: msg,
    });
    return msg;
  }

  relayWebRtcSignal(params: {
    sessionId: string;
    fromParticipantId: string;
    toParticipantId: string;
    signalType: 'offer' | 'answer' | 'ice';
    payload: unknown;
  }): boolean {
    const room = this.rooms.get(params.sessionId);
    if (!room) return false;
    if (!room.participants.has(params.fromParticipantId) || !room.participants.has(params.toParticipantId)) {
      return false;
    }
    const targetSocket = room.sockets.get(params.toParticipantId);
    if (targetSocket && targetSocket.readyState === 1) {
      this.sendWs(targetSocket, {
        type: 'webrtc:signal',
        sessionId: params.sessionId,
        fromParticipantId: params.fromParticipantId,
        toParticipantId: params.toParticipantId,
        signalType: params.signalType,
        payload: params.payload,
      });
    }
    return true;
  }

  closeRoom(db: Database.Database, sessionId: string, schoolId: string): void {
    const room = this.rooms.get(sessionId);
    if (room) {
      this.broadcastWs(sessionId, {
        type: 'room:ended',
        sessionId,
      });
      for (const sock of room.sockets.values()) {
        try {
          sock.close();
        } catch {
          // Ignore close error
        }
      }
      this.rooms.delete(sessionId);
    }
    db.prepare('UPDATE live_class_sessions SET attendee_count = 0 WHERE id = ? AND school_id = ?').run(sessionId, schoolId);
  }

  private sendWs(ws: WebSocket, data: unknown): void {
    if (ws.readyState === 1) {
      ws.send(JSON.stringify(data));
    }
  }

  private broadcastWs(sessionId: string, data: unknown): void {
    const room = this.rooms.get(sessionId);
    if (!room) return;
    const serialized = JSON.stringify(data);
    for (const [pid, sock] of room.sockets.entries()) {
      if (sock.readyState === 1) {
        sock.send(serialized);
      } else if (sock.readyState > 1) {
        room.sockets.delete(pid);
      }
    }
  }
}

export const conferenceRoomManager = new ConferenceRoomManager();
