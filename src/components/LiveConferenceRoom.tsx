import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  Copy,
  ExternalLink,
  Hand,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Radio,
  Send,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  VolumeX,
} from 'lucide-react';
import {
  formatConferenceProviderLabel,
  sanitizeSafeExternalConferenceUrl,
  type AuthUser,
  type ConferenceChatMessage,
  type ConferenceParticipant,
  type ConferenceParticipantRole,
  type LiveClassSession,
} from '../../shared/types';
import {apiJson, getAuthToken, subscribeSchoolEvents} from '../lib/api';

interface JoinRoomResponse {
  participant: ConferenceParticipant;
  room: LiveClassSession;
  participants: ConferenceParticipant[];
  chat: ConferenceChatMessage[];
  accessNotice: string;
  iceServers: RTCIceServer[];
}

function formatParticipantRole(role: ConferenceParticipantRole): string {
  switch (role) {
    case 'teacher_host':
      return 'Teacher Host';
    case 'staff_observer':
      return 'Leadership';
    case 'learner_12_plus':
      return 'Learner 12+';
    case 'parent_guardian':
      return 'Parent Guardian';
    default:
      return 'Participant';
  }
}

const RemoteVideoTile: React.FC<{
  participant: ConferenceParticipant;
  stream: MediaStream | undefined;
  canModerate: boolean;
  onMuteParticipant: (targetId: string) => void;
}> = ({participant, stream, canModerate, onMuteParticipant}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (el.srcObject !== (stream ?? null)) {
      el.srcObject = stream ?? null;
    }
  }, [stream]);

  const hasLiveVideoTrack = Boolean(
    stream && stream.getVideoTracks().some((t) => t.readyState === 'live' && t.enabled),
  );
  const showVideo = (participant.videoEnabled || participant.screenSharing) && hasLiveVideoTrack;

  return (
    <div className="relative rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden aspect-video flex flex-col justify-between">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`absolute inset-0 w-full h-full object-cover ${showVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {!showVideo && (
        <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-200 p-4 text-center">
          <div className="w-14 h-14 rounded-full bg-blue-700/30 border border-blue-500/40 flex items-center justify-center text-lg font-bold text-white mb-2">
            {participant.displayName
              .split(/\s+/)
              .slice(0, 2)
              .map((w) => w[0]?.toUpperCase() ?? '')
              .join('')}
          </div>
          <span className="text-xs font-semibold text-slate-300">
            {participant.audioEnabled ? 'Audio Connected · Camera Off' : 'Mic & Camera Off'}
          </span>
        </div>
      )}

      {/* Top Overlay */}
      <div className="relative z-10 flex items-center justify-between gap-2 p-2.5 bg-gradient-to-b from-slate-950/80 to-transparent">
        <span
          className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide whitespace-nowrap ${
            participant.role === 'teacher_host'
              ? 'bg-blue-600 text-white'
              : participant.role === 'parent_guardian'
                ? 'bg-amber-600 text-white'
                : 'bg-emerald-700 text-white'
          }`}
        >
          {formatParticipantRole(participant.role)}
        </span>

        <div className="flex items-center gap-1.5">
          {participant.handRaised && (
            <span className="inline-flex items-center gap-1 rounded bg-amber-500 text-slate-950 px-1.5 py-0.5 text-[10px] font-bold">
              <Hand className="w-3 h-3" aria-hidden="true" />
              Hand Raised
            </span>
          )}
          {participant.screenSharing && (
            <span className="rounded bg-indigo-600 text-white px-1.5 py-0.5 text-[10px] font-bold">Screen</span>
          )}
          {canModerate &&
            participant.role !== 'teacher_host' &&
            participant.role !== 'staff_observer' &&
            participant.audioEnabled && (
              <button
                type="button"
                onClick={() => onMuteParticipant(participant.id)}
                title="Mute participant"
                className="inline-flex items-center gap-1 rounded bg-slate-900/90 hover:bg-red-700 text-white px-2 py-0.5 text-[10px] font-semibold border border-slate-700"
              >
                <VolumeX className="w-3 h-3" aria-hidden="true" />
                Mute
              </button>
            )}
        </div>
      </div>

      {/* Bottom Nameplate */}
      <div className="relative z-10 flex items-center justify-between gap-2 p-2.5 bg-gradient-to-t from-slate-950/90 to-transparent">
        <span className="text-xs font-semibold text-white truncate">{participant.displayName}</span>
        <span className="inline-flex items-center gap-1 text-[11px] text-slate-200 shrink-0">
          {participant.audioEnabled ? (
            <Mic className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <MicOff className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
          )}
          {participant.videoEnabled ? (
            <Video className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
          ) : (
            <VideoOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
          )}
        </span>
      </div>
    </div>
  );
};

export const LiveConferenceRoom: React.FC<{
  user: AuthUser;
  session: LiveClassSession;
  studentId?: string;
  onClose: () => void;
  onSessionEnded?: () => void;
}> = ({user, session, studentId, onClose, onSessionEnded}) => {
  const [joining, setJoining] = useState(true);
  const [joinError, setJoinError] = useState('');
  const [accessNotice, setAccessNotice] = useState('');
  const [me, setMe] = useState<ConferenceParticipant | null>(null);
  const [participants, setParticipants] = useState<ConferenceParticipant[]>([]);
  const [chatMessages, setChatMessages] = useState<ConferenceChatMessage[]>([]);
  const [chatInput, setChatInput] = useState('');
  const [sidePanel, setSidePanel] = useState<'chat' | 'participants'>('chat');
  const [mediaNotice, setMediaNotice] = useState('');
  const [wsConnected, setWsConnected] = useState(false);

  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [screenOn, setScreenOn] = useState(false);
  const [handRaised, setHandRaised] = useState(false);
  const [copiedJoin, setCopiedJoin] = useState(false);

  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStreams, setRemoteStreams] = useState<Record<string, MediaStream>>({});

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const meRef = useRef<ConferenceParticipant | null>(null);
  const iceServersRef = useRef<RTCIceServer[]>([{urls: 'stun:stun.l.google.com:19302'}]);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const cleanedUpRef = useRef(false);

  const canModerate = useMemo(
    () =>
      user.role === 'teacher' ||
      user.role === 'head_principal' ||
      user.role === 'school_admin' ||
      user.role === 'proprietor' ||
      user.role === 'school_owner',
    [user.role],
  );

  // Keep local preview video bound to localStream
  useEffect(() => {
    const el = localVideoRef.current;
    if (!el) return;
    if (el.srcObject !== localStream) {
      el.srcObject = localStream;
    }
  }, [localStream, camOn, screenOn]);

  const sendSignal = useCallback(
    async (toParticipantId: string, signalType: 'offer' | 'answer' | 'ice', payload: unknown) => {
      const currentMe = meRef.current;
      if (!currentMe) return;
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(
          JSON.stringify({
            type: 'webrtc:signal',
            toParticipantId,
            signalType,
            payload,
          }),
        );
        return;
      }
      await apiJson(`/api/conference/rooms/${encodeURIComponent(session.id)}/signal`, {
        method: 'POST',
        body: {
          fromParticipantId: currentMe.id,
          toParticipantId,
          signalType,
          payload,
        },
      }).catch(() => {});
    },
    [session.id],
  );

  const ensurePeerConnection = useCallback(
    (remoteId: string): RTCPeerConnection => {
      const existing = peersRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
      });

      const stream = localStreamRef.current;
      if (stream) {
        for (const track of stream.getTracks()) {
          pc.addTrack(track, stream);
        }
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          void sendSignal(remoteId, 'ice', ev.candidate.toJSON());
        }
      };

      pc.ontrack = (ev) => {
        const inbound = ev.streams[0];
        if (inbound) {
          setRemoteStreams((prev) => ({...prev, [remoteId]: inbound}));
          return;
        }
        setRemoteStreams((prev) => {
          const current = prev[remoteId] ?? new MediaStream();
          current.addTrack(ev.track);
          return {...prev, [remoteId]: current};
        });
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
          peersRef.current.delete(remoteId);
          setRemoteStreams((prev) => {
            const next = {...prev};
            delete next[remoteId];
            return next;
          });
        }
      };

      peersRef.current.set(remoteId, pc);
      return pc;
    },
    [sendSignal],
  );

  const handleIncomingSignal = useCallback(
    async (fromParticipantId: string, signalType: 'offer' | 'answer' | 'ice', payload: unknown) => {
      if (typeof RTCPeerConnection === 'undefined') return;
      const pc = ensurePeerConnection(fromParticipantId);
      try {
        if (signalType === 'offer') {
          if (pc.signalingState !== 'stable') {
            await pc.setLocalDescription({type: 'rollback'}).catch(() => {});
          }
          await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
          const queued = pendingIceRef.current.get(fromParticipantId) ?? [];
          pendingIceRef.current.delete(fromParticipantId);
          for (const ice of queued) {
            await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          await sendSignal(fromParticipantId, 'answer', answer);
        } else if (signalType === 'answer') {
          if (pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(payload as RTCSessionDescriptionInit));
            const queued = pendingIceRef.current.get(fromParticipantId) ?? [];
            pendingIceRef.current.delete(fromParticipantId);
            for (const ice of queued) {
              await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
            }
          }
        } else if (signalType === 'ice' && payload) {
          if (pc.remoteDescription) {
            await pc.addIceCandidate(new RTCIceCandidate(payload as RTCIceCandidateInit)).catch(() => {});
          } else {
            const list = pendingIceRef.current.get(fromParticipantId) ?? [];
            list.push(payload as RTCIceCandidateInit);
            pendingIceRef.current.set(fromParticipantId, list);
          }
        }
      } catch {
        // Ignore transient negotiation race
      }
    },
    [ensurePeerConnection, sendSignal],
  );

  const syncPeerConnectionsForParticipants = useCallback(
    async (currentMe: ConferenceParticipant, list: ConferenceParticipant[]) => {
      if (typeof RTCPeerConnection === 'undefined') return;
      const activeIds = new Set(list.map((p) => p.id));

      for (const [peerId, pc] of peersRef.current.entries()) {
        if (!activeIds.has(peerId)) {
          pc.close();
          peersRef.current.delete(peerId);
          setRemoteStreams((prev) => {
            const next = {...prev};
            delete next[peerId];
            return next;
          });
        }
      }

      for (const peer of list) {
        if (peer.id === currentMe.id) continue;
        const already = peersRef.current.has(peer.id);
        const pc = ensurePeerConnection(peer.id);
        if (!already && currentMe.id.localeCompare(peer.id) < 0) {
          try {
            const offer = await pc.createOffer({offerToReceiveAudio: true, offerToReceiveVideo: true});
            await pc.setLocalDescription(offer);
            await sendSignal(peer.id, 'offer', offer);
          } catch {
            // Peer will retry on ICE/track updates
          }
        }
      }
    },
    [ensurePeerConnection, sendSignal],
  );

  const appendChatUnique = useCallback((msg: ConferenceChatMessage) => {
    setChatMessages((prev) => {
      if (prev.some((m) => m.id === msg.id)) return prev;
      return [...prev, msg];
    });
  }, []);

  const teardownMediaAndRoom = useCallback(
    async (notifyServer = true) => {
      if (cleanedUpRef.current) return;
      cleanedUpRef.current = true;

      const currentMe = meRef.current;
      try {
        wsRef.current?.close();
      } catch {
        // Ignore socket close error
      }
      wsRef.current = null;

      for (const pc of peersRef.current.values()) {
        try {
          pc.close();
        } catch {
          // Ignore peer close error
        }
      }
      peersRef.current.clear();

      if (screenStreamRef.current) {
        for (const t of screenStreamRef.current.getTracks()) t.stop();
        screenStreamRef.current = null;
      }
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) t.stop();
        localStreamRef.current = null;
      }

      if (notifyServer && currentMe) {
        await apiJson(`/api/conference/rooms/${encodeURIComponent(session.id)}/leave`, {
          method: 'POST',
          body: {participantId: currentMe.id},
        }).catch(() => {});
      }
    },
    [session.id],
  );

  useEffect(() => {
    cleanedUpRef.current = false;
    let cancelled = false;
    let unsubscribeSse: (() => void) | null = null;

    const init = async () => {
      setJoining(true);
      setJoinError('');

      // 1. Acquire local mic & camera with graceful audio-only / listen-only fallbacks
      let acquiredStream: MediaStream | null = null;
      let initialAudio = true;
      let initialVideo = true;
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
        try {
          acquiredStream = await navigator.mediaDevices.getUserMedia({audio: true, video: true});
        } catch {
          try {
            acquiredStream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
            initialVideo = false;
            setMediaNotice('Camera unavailable or blocked — connected with live microphone audio.');
          } catch {
            initialAudio = false;
            initialVideo = false;
            setMediaNotice('Browser microphone/camera permissions are disabled — connected in Listen & Chat mode.');
          }
        }
      } else {
        initialAudio = false;
        initialVideo = false;
        setMediaNotice('Media capture API unavailable in this browser frame — connected in Listen & Chat mode.');
      }

      if (cancelled) {
        acquiredStream?.getTracks().forEach((t) => t.stop());
        return;
      }

      localStreamRef.current = acquiredStream;
      setLocalStream(acquiredStream);
      setMicOn(initialAudio);
      setCamOn(initialVideo);

      // 2. Join room via server-authoritative age 12+ & role verification
      try {
        const {data} = await apiJson<JoinRoomResponse>(
          `/api/conference/rooms/${encodeURIComponent(session.id)}/join`,
          {
            method: 'POST',
            body: {
              studentId,
              audioEnabled: initialAudio,
              videoEnabled: initialVideo,
            },
          },
        );

        if (cancelled) {
          acquiredStream?.getTracks().forEach((t) => t.stop());
          return;
        }

        meRef.current = data.participant;
        iceServersRef.current = data.iceServers?.length
          ? data.iceServers
          : [{urls: 'stun:stun.l.google.com:19302'}];
        setMe(data.participant);
        setAccessNotice(data.accessNotice);
        setParticipants(data.participants);
        setChatMessages(data.chat);
        setJoining(false);

        await syncPeerConnectionsForParticipants(data.participant, data.participants);

        // 3. Open WebSocket signaling channel
        const token = getAuthToken();
        if (token && typeof WebSocket !== 'undefined') {
          const wsProto = window.location.protocol === 'https:' ? 'wss' : 'ws';
          const wsUrl = `${wsProto}://${window.location.host}/ws/conference?token=${encodeURIComponent(
            token,
          )}&sessionId=${encodeURIComponent(session.id)}&participantId=${encodeURIComponent(data.participant.id)}`;
          const ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onopen = () => {
            if (!cancelled) setWsConnected(true);
          };
          ws.onclose = () => {
            if (!cancelled) setWsConnected(false);
          };
          ws.onerror = () => {
            if (!cancelled) setWsConnected(false);
          };
          ws.onmessage = (ev) => {
            try {
              const payload = JSON.parse(String(ev.data)) as {
                type?: string;
                sessionId?: string;
                participants?: ConferenceParticipant[];
                chat?: ConferenceChatMessage[];
                message?: ConferenceChatMessage;
                fromParticipantId?: string;
                toParticipantId?: string;
                signalType?: 'offer' | 'answer' | 'ice';
                payload?: unknown;
              };
              if (payload.sessionId && payload.sessionId !== session.id) return;

              if (payload.type === 'room:state' && payload.participants) {
                setParticipants(payload.participants);
                const selfUpdated = payload.participants.find((p) => p.id === data.participant.id);
                if (selfUpdated) {
                  // Enforce host remote mute immediately on local audio track
                  if (!selfUpdated.audioEnabled && localStreamRef.current) {
                    localStreamRef.current.getAudioTracks().forEach((t) => {
                      t.enabled = false;
                    });
                    setMicOn(false);
                  }
                }
                void syncPeerConnectionsForParticipants(data.participant, payload.participants);
              } else if (payload.type === 'chat:message' && payload.message) {
                appendChatUnique(payload.message);
              } else if (
                payload.type === 'webrtc:signal' &&
                payload.fromParticipantId &&
                payload.signalType &&
                payload.toParticipantId === data.participant.id
              ) {
                void handleIncomingSignal(payload.fromParticipantId, payload.signalType, payload.payload);
              } else if (payload.type === 'room:ended') {
                setJoinError('The teacher has ended this live audio & video class session.');
                onSessionEnded?.();
              }
            } catch {
              // Ignore malformed socket message
            }
          };
        }

        // 4. Subscribe to SSE school events fallback so WebRTC signaling & room updates remain resilient
        unsubscribeSse = subscribeSchoolEvents((eventName, evData) => {
          if (evData.sessionId !== session.id) return;
          if (eventName === 'conference_room_updated' && Array.isArray(evData.participants)) {
            const list = evData.participants as ConferenceParticipant[];
            setParticipants(list);
            const selfUpdated = list.find((p) => p.id === data.participant.id);
            if (selfUpdated && !selfUpdated.audioEnabled && localStreamRef.current) {
              localStreamRef.current.getAudioTracks().forEach((t) => {
                t.enabled = false;
              });
              setMicOn(false);
            }
            void syncPeerConnectionsForParticipants(data.participant, list);
          } else if (eventName === 'conference_chat_message' && evData.message) {
            appendChatUnique(evData.message as ConferenceChatMessage);
          } else if (
            eventName === 'conference_signal' &&
            evData.toParticipantId === data.participant.id &&
            typeof evData.fromParticipantId === 'string' &&
            typeof evData.signalType === 'string'
          ) {
            // Avoid double processing when WebSocket is already connected
            if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
              void handleIncomingSignal(
                evData.fromParticipantId,
                evData.signalType as 'offer' | 'answer' | 'ice',
                evData.payload,
              );
            }
          } else if (eventName === 'conference_ended') {
            setJoinError('The teacher has ended this live audio & video class session.');
            onSessionEnded?.();
          }
        });
      } catch (err) {
        acquiredStream?.getTracks().forEach((t) => t.stop());
        localStreamRef.current = null;
        setLocalStream(null);
        setJoinError(err instanceof Error ? err.message : 'Unable to join live conference room.');
        setJoining(false);
      }
    };

    void init();

    return () => {
      cancelled = true;
      unsubscribeSse?.();
      void teardownMediaAndRoom(true);
    };
  }, [
    appendChatUnique,
    handleIncomingSignal,
    onSessionEnded,
    session.id,
    studentId,
    syncPeerConnectionsForParticipants,
    teardownMediaAndRoom,
  ]);

  const pushMediaUpdate = async (patch: {
    audioEnabled?: boolean;
    videoEnabled?: boolean;
    screenSharing?: boolean;
    handRaised?: boolean;
  }) => {
    const currentMe = meRef.current;
    if (!currentMe) return;
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({type: 'peer:media', ...patch}));
    } else {
      await apiJson(`/api/conference/rooms/${encodeURIComponent(session.id)}/media`, {
        method: 'POST',
        body: {participantId: currentMe.id, ...patch},
      }).catch(() => {});
    }
  };

  const handleToggleMic = async () => {
    const next = !micOn;
    if (localStreamRef.current && localStreamRef.current.getAudioTracks().length > 0) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
      setMicOn(next);
      await pushMediaUpdate({audioEnabled: next});
      return;
    }
    if (next && navigator.mediaDevices?.getUserMedia) {
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({audio: true, video: false});
        const merged = localStreamRef.current ?? new MediaStream();
        audioStream.getAudioTracks().forEach((t) => merged.addTrack(t));
        localStreamRef.current = merged;
        setLocalStream(merged);
        setMicOn(true);
        await pushMediaUpdate({audioEnabled: true});
      } catch {
        setMediaNotice('Microphone access blocked by browser settings.');
      }
    }
  };

  const handleToggleCam = async () => {
    const next = !camOn;
    if (localStreamRef.current && localStreamRef.current.getVideoTracks().length > 0) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
      setCamOn(next);
      await pushMediaUpdate({videoEnabled: next});
      return;
    }
    if (next && navigator.mediaDevices?.getUserMedia) {
      try {
        const vidStream = await navigator.mediaDevices.getUserMedia({audio: false, video: true});
        const merged = localStreamRef.current ?? new MediaStream();
        vidStream.getVideoTracks().forEach((t) => merged.addTrack(t));
        localStreamRef.current = merged;
        setLocalStream(merged);
        setCamOn(true);
        await pushMediaUpdate({videoEnabled: true});
      } catch {
        setMediaNotice('Camera device unavailable or permission denied.');
      }
    }
  };

  const handleToggleScreenShare = async () => {
    if (!canModerate) return;
    if (screenOn) {
      screenStreamRef.current?.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenOn(false);
      const camTrack = localStreamRef.current?.getVideoTracks()[0];
      if (camTrack) {
        for (const pc of peersRef.current.values()) {
          const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(camTrack).catch(() => {});
        }
        if (localVideoRef.current) localVideoRef.current.srcObject = localStreamRef.current;
      }
      await pushMediaUpdate({screenSharing: false, videoEnabled: camOn});
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaNotice('Screen sharing is not supported in this browser frame.');
      return;
    }
    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({video: true, audio: false});
      const screenTrack = displayStream.getVideoTracks()[0];
      screenStreamRef.current = displayStream;
      setScreenOn(true);

      for (const pc of peersRef.current.values()) {
        const sender = pc.getSenders().find((s) => s.track?.kind === 'video');
        if (sender && screenTrack) {
          await sender.replaceTrack(screenTrack).catch(() => {});
        }
      }
      if (localVideoRef.current) localVideoRef.current.srcObject = displayStream;

      screenTrack.onended = () => {
        void handleToggleScreenShare();
      };
      await pushMediaUpdate({screenSharing: true, videoEnabled: true});
    } catch {
      setMediaNotice('Screen sharing canceled or blocked.');
    }
  };

  const handleToggleHand = async () => {
    const next = !handRaised;
    setHandRaised(next);
    await pushMediaUpdate({handRaised: next});
  };

  const handleMuteAllLearners = async () => {
    const currentMe = meRef.current;
    if (!currentMe || !canModerate) return;
    await apiJson(`/api/conference/rooms/${encodeURIComponent(session.id)}/media`, {
      method: 'POST',
      body: {participantId: currentMe.id, muteAll: true},
    }).catch(() => {});
  };

  const handleMuteParticipant = async (targetId: string) => {
    const currentMe = meRef.current;
    if (!currentMe || !canModerate) return;
    await apiJson(`/api/conference/rooms/${encodeURIComponent(session.id)}/media`, {
      method: 'POST',
      body: {participantId: currentMe.id, muteParticipantId: targetId},
    }).catch(() => {});
  };

  const handleEndClassForAll = async () => {
    if (!canModerate) return;
    await apiJson(`/api/teacher/live-classes/${encodeURIComponent(session.id)}/status`, {
      method: 'PATCH',
      body: {status: 'ended'},
    }).catch(() => {});
    await teardownMediaAndRoom(false);
    onSessionEnded?.();
    onClose();
  };

  const handleSendChat = async (e: React.FormEvent) => {
    e.preventDefault();
    const currentMe = meRef.current;
    const trimmed = chatInput.trim();
    if (!currentMe || !trimmed) return;
    setChatInput('');
    try {
      const {data} = await apiJson<ConferenceChatMessage>(
        `/api/conference/rooms/${encodeURIComponent(session.id)}/chat`,
        {
          method: 'POST',
          body: {participantId: currentMe.id, message: trimmed},
        },
      );
      appendChatUnique(data);
    } catch {
      // Silent retry failure
    }
  };

  const handleLeave = async () => {
    await teardownMediaAndRoom(true);
    onClose();
  };

  const remoteParticipants = useMemo(
    () => participants.filter((p) => p.id !== me?.id),
    [participants, me?.id],
  );

  if (joining) {
    return (
      <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] p-8 text-center space-y-3">
        <Radio className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto animate-pulse" aria-hidden="true" />
        <h3 className="text-base font-bold text-slate-900 dark:text-white">
          Connecting to Live Audio &amp; Video Studio...
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          Verifying age 12+ learner / parent guardian policy &amp; initializing encrypted media tracks for {session.title}.
        </p>
      </div>
    );
  }

  if (joinError) {
    return (
      <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <Lock className="w-6 h-6 text-red-700 dark:text-red-300 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <h3 className="text-base font-bold text-red-900 dark:text-red-100">
              Live Conference Access Restricted
            </h3>
            <p className="text-sm text-red-800 dark:text-red-200 leading-relaxed">{joinError}</p>
          </div>
        </div>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg bg-slate-900 dark:bg-slate-800 text-white px-4 py-2 text-xs font-semibold min-h-[40px]"
          >
            Return to Portal
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1120] overflow-hidden shadow-sm">
      {/* Studio Top Bar */}
      <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#111827] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded bg-red-600 text-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider whitespace-nowrap">
              <Radio className="w-3 h-3 animate-pulse" aria-hidden="true" />
              LIVE A/V
            </span>
            <h3 className="text-sm sm:text-base font-bold text-slate-950 dark:text-white truncate">{session.title}</h3>
            <span className="font-mono text-xs text-slate-500 dark:text-slate-400 whitespace-nowrap">
              Code {session.joinCode}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
            {session.className ?? 'Class'} · {session.subject} · Host: {session.hostName}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/60 px-2.5 py-1 text-[11px] font-semibold text-blue-800 dark:text-blue-200 whitespace-nowrap">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            Age 12+ Direct · Under-12 Guardian
          </span>
          <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {wsConnected ? 'WebSocket Synced' : 'SSE Synced'} · {participants.length} in room
          </span>
          {(() => {
            const safeExternalUrl = session.externalUrl
              ? sanitizeSafeExternalConferenceUrl(session.externalUrl).normalizedUrl
              : null;
            if (!safeExternalUrl) return null;
            return (
              <a
                href={safeExternalUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-blue-300 dark:border-blue-700 bg-blue-50 dark:bg-blue-950/50 px-2.5 py-1.5 text-xs font-semibold text-blue-800 dark:text-blue-200 hover:bg-blue-100 dark:hover:bg-blue-900/50 min-h-[34px] whitespace-nowrap"
              >
                <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                Open in {formatConferenceProviderLabel(session.externalProvider)}
              </a>
            );
          })()}
          <button
            type="button"
            onClick={() => {
              const safeExternalUrl = session.externalUrl
                ? sanitizeSafeExternalConferenceUrl(session.externalUrl).normalizedUrl
                : null;
              navigator.clipboard?.writeText(`${safeExternalUrl ?? session.meetingLink} (Code: ${session.joinCode})`).catch(() => {});
              setCopiedJoin(true);
              setTimeout(() => setCopiedJoin(false), 1800);
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[34px] whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
            {copiedJoin ? 'Copied' : 'Copy Code'}
          </button>
        </div>
      </div>

      {/* Policy & Media Notice Strip */}
      {(accessNotice || mediaNotice) && (
        <div className="border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/70 px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="text-emerald-800 dark:text-emerald-300 font-medium">{accessNotice}</span>
          {mediaNotice && (
            <span className="inline-flex items-center gap-1 text-amber-800 dark:text-amber-300 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              {mediaNotice}
            </span>
          )}
        </div>
      )}

      {/* Main Stage + Side Drawer */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Video Grid */}
        <div className="lg:col-span-8 p-4 space-y-4 bg-slate-100 dark:bg-[#090E1A]">
          <div
            className={`grid gap-3 ${
              remoteParticipants.length === 0
                ? 'grid-cols-1 max-w-2xl mx-auto'
                : remoteParticipants.length <= 2
                  ? 'grid-cols-1 sm:grid-cols-2'
                  : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
            }`}
          >
            {/* Local Self Preview Tile */}
            <div className="relative rounded-xl border-2 border-blue-600/80 dark:border-amber-500/80 bg-slate-950 overflow-hidden aspect-video flex flex-col justify-between">
              <video
                ref={localVideoRef}
                autoPlay
                muted
                playsInline
                className={`absolute inset-0 w-full h-full object-cover ${
                  (camOn || screenOn) && localStream ? 'opacity-100' : 'opacity-0 pointer-events-none'
                }`}
              />
              {!((camOn || screenOn) && localStream) && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-900 text-slate-200 p-4 text-center">
                  <div className="w-14 h-14 rounded-full bg-blue-700 text-white flex items-center justify-center text-lg font-bold mb-2">
                    {user.fullName
                      .split(/\s+/)
                      .slice(0, 2)
                      .map((w) => w[0]?.toUpperCase() ?? '')
                      .join('')}
                  </div>
                  <span className="text-xs font-semibold text-slate-300">
                    {micOn ? 'Your Microphone Live · Camera Off' : 'Listen & Chat Mode'}
                  </span>
                </div>
              )}

              <div className="relative z-10 flex items-center justify-between gap-2 p-2.5 bg-gradient-to-b from-slate-950/80 to-transparent">
                <span className="rounded bg-blue-700 text-white px-2 py-0.5 text-[10px] font-bold uppercase whitespace-nowrap">
                  You · {me ? formatParticipantRole(me.role) : 'Connected'}
                </span>
                {handRaised && (
                  <span className="inline-flex items-center gap-1 rounded bg-amber-500 text-slate-950 px-1.5 py-0.5 text-[10px] font-bold">
                    <Hand className="w-3 h-3" aria-hidden="true" />
                    Hand Raised
                  </span>
                )}
              </div>

              <div className="relative z-10 flex items-center justify-between gap-2 p-2.5 bg-gradient-to-t from-slate-950/90 to-transparent">
                <span className="text-xs font-semibold text-white truncate">{me?.displayName ?? user.fullName}</span>
                <span className="inline-flex items-center gap-1 text-[11px] shrink-0">
                  {micOn ? (
                    <Mic className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5 text-red-400" aria-hidden="true" />
                  )}
                  {camOn ? (
                    <Video className="w-3.5 h-3.5 text-emerald-400" aria-hidden="true" />
                  ) : (
                    <VideoOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  )}
                </span>
              </div>
            </div>

            {/* Remote Participants */}
            {remoteParticipants.map((peer) => (
              <RemoteVideoTile
                key={peer.id}
                participant={peer}
                stream={remoteStreams[peer.id]}
                canModerate={canModerate}
                onMuteParticipant={handleMuteParticipant}
              />
            ))}
          </div>

          {remoteParticipants.length === 0 && (
            <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-900/60 p-4 text-center text-xs text-slate-600 dark:text-slate-300">
              Waiting for {canModerate ? 'eligible Age 12+ learners or Under-12 Parent Guardians' : 'the teacher or classmates'} to join room{' '}
              <span className="font-mono font-bold text-slate-900 dark:text-white">{session.joinCode}</span>.
            </div>
          )}

          {/* Media Control Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleToggleMic}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                  micOn
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {micOn ? <Mic className="w-4 h-4" aria-hidden="true" /> : <MicOff className="w-4 h-4" aria-hidden="true" />}
                {micOn ? 'Mute Mic' : 'Unmute Mic'}
              </button>

              <button
                type="button"
                onClick={handleToggleCam}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                  camOn
                    ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                    : 'bg-red-600 text-white'
                }`}
              >
                {camOn ? (
                  <Video className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <VideoOff className="w-4 h-4" aria-hidden="true" />
                )}
                {camOn ? 'Stop Video' : 'Start Video'}
              </button>

              {canModerate && (
                <button
                  type="button"
                  onClick={handleToggleScreenShare}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                    screenOn
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                  }`}
                >
                  <MonitorUp className="w-4 h-4" aria-hidden="true" />
                  {screenOn ? 'Stop Share' : 'Share Screen'}
                </button>
              )}

              <button
                type="button"
                onClick={handleToggleHand}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap ${
                  handRaised
                    ? 'bg-amber-500 text-slate-950'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white'
                }`}
              >
                <Hand className="w-4 h-4" aria-hidden="true" />
                {handRaised ? 'Lower Hand' : 'Raise Hand'}
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {canModerate && (
                <button
                  type="button"
                  onClick={handleMuteAllLearners}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-800 dark:text-slate-100 min-h-[40px] whitespace-nowrap"
                >
                  <VolumeX className="w-4 h-4" aria-hidden="true" />
                  Mute All
                </button>
              )}
              {canModerate && (
                <button
                  type="button"
                  onClick={handleEndClassForAll}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/60 px-3 py-2 text-xs font-semibold text-red-800 dark:text-red-200 min-h-[40px] whitespace-nowrap"
                >
                  End Class for All
                </button>
              )}
              <button
                type="button"
                onClick={handleLeave}
                className="inline-flex items-center gap-1.5 rounded-lg bg-red-700 hover:bg-red-800 text-white px-3.5 py-2 text-xs font-semibold min-h-[40px] whitespace-nowrap"
              >
                <PhoneOff className="w-4 h-4" aria-hidden="true" />
                Leave Room
              </button>
            </div>
          </div>
        </div>

        {/* Right Side Panel: Live Chat & Participants */}
        <div className="lg:col-span-4 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F172A] flex flex-col min-h-[360px] max-h-[540px]">
          <div className="border-b border-slate-200 dark:border-slate-800 p-2 flex items-center gap-1 bg-slate-50 dark:bg-[#111827]">
            <button
              type="button"
              onClick={() => setSidePanel('chat')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] ${
                sidePanel === 'chat'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5" aria-hidden="true" />
              Class Chat ({chatMessages.length})
            </button>
            <button
              type="button"
              onClick={() => setSidePanel('participants')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold min-h-[36px] ${
                sidePanel === 'participants'
                  ? 'bg-white dark:bg-slate-800 text-slate-950 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Users className="w-3.5 h-3.5" aria-hidden="true" />
              Roster ({participants.length})
            </button>
          </div>

          {sidePanel === 'chat' ? (
            <>
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
                {chatMessages.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-8">
                    No classroom chat messages yet. Ask a question or share lesson notes below.
                  </p>
                ) : (
                  chatMessages.map((msg) => (
                    <div
                      key={msg.id}
                      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#161F33] p-2.5 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-900 dark:text-white truncate">{msg.senderName}</span>
                        <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                          {formatParticipantRole(msg.senderRole)} · {msg.sentAt.slice(11, 16)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">{msg.message}</p>
                    </div>
                  ))
                )}
              </div>
              <form
                onSubmit={handleSendChat}
                className="border-t border-slate-200 dark:border-slate-800 p-2.5 flex items-center gap-2"
              >
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="Send message to class room..."
                  className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs text-slate-900 dark:text-white min-h-[38px]"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-lg bg-blue-700 hover:bg-blue-800 text-white px-3 py-2 text-xs font-semibold min-h-[38px]"
                  aria-label="Send chat message"
                >
                  <Send className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </form>
            </>
          ) : (
            <div className="flex-1 overflow-y-auto p-3 divide-y divide-slate-100 dark:divide-slate-800">
              {participants.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.displayName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatParticipantRole(p.role)}
                      {p.representingStudentName ? ` · ${p.representingStudentName}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    {p.handRaised && <Hand className="w-3.5 h-3.5 text-amber-500" aria-hidden="true" />}
                    {p.audioEnabled ? (
                      <Mic className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <MicOff className="w-3.5 h-3.5 text-red-500" aria-hidden="true" />
                    )}
                    {p.videoEnabled ? (
                      <Video className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    ) : (
                      <VideoOff className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
