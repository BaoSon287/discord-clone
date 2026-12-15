import { DisconnectReason, Room, RoomEvent, Track, type Participant, type TrackPublication } from "livekit-client";
import { useEffect, useRef, useState } from "react";
import { joinVoice, leaveVoice } from "./voice.api";

const reconnectGrace = 30_000;
const microphonePreference = "voice:self-muted";
// One transition queue per tab, including when navigation remounts the panel.
let transition = Promise.resolve();
type Phase = "connecting" | "connected" | "reconnecting" | "disconnected" | "error";

function snapshot(room: Room) {
  return [room.localParticipant, ...room.remoteParticipants.values()].map((participant: Participant) => ({
    id: participant.identity,
    name: participant.name,
    local: participant === room.localParticipant,
    microphone: participant.isMicrophoneEnabled,
    camera: participant.isCameraEnabled ? participant.getTrackPublication(Track.Source.Camera)?.track : undefined,
    audio: participant === room.localParticipant ? [] : [...participant.audioTrackPublications.values()]
      .map((publication: TrackPublication) => publication.track).filter((track) => track !== undefined),
  }));
}

export function useVoiceRoom(token: string, serverId: string, channelId: string) {
  const [attempt, setAttempt] = useState(0);
  const [phase, setPhase] = useState<Phase>("connecting");
  const [watchSessionId, setWatchSessionId] = useState<string>();
  const [people, setPeople] = useState<ReturnType<typeof snapshot>>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [audioBlocked, setAudioBlocked] = useState(false);
  const controls = useRef<{ stop: () => Promise<void>; room: Room } | null>(null);

  useEffect(() => {
    const room = new Room({ adaptiveStream: true, dynacast: true });
    let closed = false;
    let sessionId: string | undefined;
    let initialReady = false;
    let resumed = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
    let cleaned: Promise<void> | undefined;

    function close() {
      if (cleaned) return cleaned;
      closed = true;
      clearTimeout(reconnectTimer);
      room.removeAllListeners();
      cleaned = room.disconnect().catch(() => undefined);
      if (sessionId) {
        const id = sessionId;
        sessionId = undefined;
        cleaned = cleaned.then(async () => { await leaveVoice(token, id); });
      }
      return cleaned;
    }

    function stop() {
      if (closed) return;
      setPhase("disconnected");
      setWatchSessionId(undefined);
      setPeople([]);
      void close().catch(() => {
        if (controls.current?.room === room) setNotice("Chưa xác nhận được thao tác rời phòng. Máy chủ sẽ thử lại.");
      });
    }

    function refresh() {
      if (closed) return;
      setPeople(snapshot(room));
      setAudioBlocked(!room.canPlaybackAudio);
    }

    function reconnecting() {
      if (closed) return;
      setPhase("reconnecting");
      reconnectTimer ??= setTimeout(stop, reconnectGrace);
    }

    function connected() {
      if (closed) return;
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      setPhase("connected");
      setWatchSessionId(sessionId);
      refresh();
    }

    async function connect(resumeId?: string) {
      const ticket = await joinVoice(token, { serverId, channelId }, resumeId);
      if (closed) {
        await leaveVoice(token, ticket.sessionId).catch(() => undefined);
        return;
      }
      sessionId = ticket.sessionId;
      await room.connect(ticket.url, ticket.token, { websocketTimeout: 5_000, peerConnectionTimeout: 8_000 });
      if (closed) return;
      initialReady = true;
      connected();
      if (sessionStorage.getItem(microphonePreference) !== "true") {
        void room.localParticipant.setMicrophoneEnabled(true).then(refresh).catch(() => {
          if (!closed) setNotice("Không thể bật microphone. Bạn vẫn có thể nghe người khác.");
        });
      }
    }

    function failed() {
      if (closed) return;
      void close().catch(() => undefined);
      setPeople([]);
      setPhase("error");
      setWatchSessionId(undefined);
      setNotice("Không thể kết nối kênh thoại. Hãy kiểm tra kết nối và quyền truy cập rồi thử lại.");
    }

    room.on(RoomEvent.SignalReconnecting, reconnecting).on(RoomEvent.Reconnecting, reconnecting).on(RoomEvent.Reconnected, connected);
    room.on(RoomEvent.Disconnected, (reason) => {
      if (closed || !initialReady) return;
      if (!resumed && sessionId && [DisconnectReason.CONNECTION_TIMEOUT, DisconnectReason.SIGNAL_CLOSE, DisconnectReason.STATE_MISMATCH].some((value) => value === reason)) {
        resumed = true;
        reconnecting();
        const reconnect = connect(sessionId).catch(failed);
        transition = Promise.all([transition, reconnect]).then(() => undefined);
        return;
      }
      stop();
      setNotice(reason === DisconnectReason.DUPLICATE_IDENTITY
        ? "Tài khoản đã kết nối từ một phiên khác."
        : "Kết nối thoại đã kết thúc.");
    });
    for (const event of [RoomEvent.ParticipantConnected, RoomEvent.ParticipantDisconnected, RoomEvent.TrackSubscribed,
      RoomEvent.TrackUnsubscribed, RoomEvent.TrackMuted, RoomEvent.TrackUnmuted, RoomEvent.LocalTrackPublished,
      RoomEvent.LocalTrackUnpublished, RoomEvent.AudioPlaybackStatusChanged] as const) room.on(event, refresh);

    controls.current = { room, stop: close };
    transition = transition.then(async () => {
      if (closed) return;
      setPhase("connecting");
      setWatchSessionId(undefined);
      setNotice("");
      setBusy(false);
      setPeople([]);
      await connect();
    }).catch(failed);
    return () => {
      controls.current = null;
      const closing = close().catch(() => undefined);
      transition = Promise.all([transition, closing]).then(() => undefined);
    };
  }, [attempt, token, serverId, channelId]);

  async function toggle(source: "microphone" | "camera") {
    const current = controls.current;
    if (!current || phase !== "connected" || busy) return;
    setBusy(true);
    setNotice("");
    const local = current.room.localParticipant;
    try {
      if (source === "microphone") {
        const enabled = !local.isMicrophoneEnabled;
        await local.setMicrophoneEnabled(enabled);
        if (controls.current === current) sessionStorage.setItem(microphonePreference, String(!enabled));
      } else {
        await local.setCameraEnabled(!local.isCameraEnabled);
      }
      if (controls.current === current) setPeople(snapshot(current.room));
    } catch {
      if (controls.current === current) setNotice(source === "camera" ? "Không thể bật camera." : "Không thể đổi trạng thái microphone.");
    } finally {
      if (controls.current === current) setBusy(false);
    }
  }

  function leave() {
    const current = controls.current;
    if (!current) return;
    setPhase("disconnected");
    setWatchSessionId(undefined);
    setPeople([]);
    void current.stop().catch(() => {
      if (controls.current === current) setNotice("Chưa xác nhận được thao tác rời phòng. Máy chủ sẽ thử lại.");
    });
  }

  function startAudio() {
    const current = controls.current;
    void current?.room.startAudio().catch(() => {
      if (controls.current === current) setNotice("Trình duyệt đang chặn phát âm thanh.");
    });
  }

  return { phase, watchSessionId, people, notice, busy, audioBlocked, toggle, startAudio, leave, retry: () => setAttempt((value) => value + 1) };
}
