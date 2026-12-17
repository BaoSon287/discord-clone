import {
  WATCH_HEARTBEAT_MS, type WatchAck, type WatchClientEvents, type WatchClock, type WatchCommand,
  type WatchServerEvents, type WatchSnapshot, type WatchTarget
} from "@discord-clone/shared";
import { useEffect, useRef, useState } from "react";
import { io, type Socket } from "socket.io-client";
import { API_URL } from "../../services/apiClient";
import { localEpochMs, type WatchTelemetry } from "./watch-telemetry";

type WatchSocket = Socket<WatchServerEvents, WatchClientEvents>;
type Command = WatchCommand extends infer T ? T extends WatchCommand ? Omit<T, "partyId" | "expectedRevision" | "commandId"> : never : never;
type ClockSample = { offsetMs: number; rttMs: number };
type Operation = {
  voiceReady: (ready: boolean) => void;
  join: (videoId?: string) => void;
  leave: () => void;
  sync: () => void;
  command: (command: Command) => void;
};

const ackTimeoutMs = 12_000;
const heartbeatTimeoutMs = 3 * WATCH_HEARTBEAT_MS;
export function clockSample(t0: number, clock: WatchClock, t3: number): ClockSample {
  return {
    offsetMs: ((clock.receivedServerMs - t0) + (clock.sentServerMs - t3)) / 2,
    rttMs: Math.max(0, (t3 - t0) - (clock.sentServerMs - clock.receivedServerMs))
  };
}

export function useWatchParty(token: string, target: WatchTarget, voiceReady: boolean, telemetry: WatchTelemetry) {
  const { serverId, channelId, voiceSessionId } = target;
  const [snapshot, setSnapshot] = useState<WatchSnapshot | null>(null);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [clock, setClock] = useState<ClockSample>();
  const [recovery, setRecovery] = useState<number>();
  const [alignment, setAlignment] = useState(0);
  const actions = useRef<Operation>(null);

  useEffect(() => {
    const socket: WatchSocket = io(API_URL, { autoConnect: false, auth: { token } });
    const route = { serverId, channelId, voiceSessionId };
    let closed = false;
    let enabled = false;
    let watching = false;
    let subscribed = false;
    let pending = false;
    let generation = 0;
    let current: WatchSnapshot | null = null;
    let lastHeard = 0;
    let recoveryStarted: number | undefined;
    let clockSamples: ClockSample[] = [];
    let chosenClock: ClockSample | undefined;
    let clockPending = false;

    function disconnected(trackGap = true) {
      if (trackGap && current) {
        recoveryStarted ??= performance.now();
        telemetry.gap("disconnected", true, { partyId: current.partyId, revision: current.revision });
      } else if (!trackGap) {
        telemetry.gap("disconnected", false);
      }
      subscribed = false;
      pending = false;
      generation += 1;
      setReady(false);
      setBusy(false);
    }

    function accept(next: WatchSnapshot | null, source: "state" | "heartbeat" | "join" | "sync" | "ack" | "reset" = "state") {
      const canChangeParty = source === "join" || source === "sync" || source === "reset";
      if (!canChangeParty && next?.partyId !== current?.partyId) return;
      if (next && current?.partyId === next.partyId &&
        (next.revision < current.revision || (next.revision === current.revision && next.serverNowMs < current.serverNowMs))) {
        if (next.revision < current.revision) {
          telemetry.record({ kind: "out-of-order", partyId: next.partyId, revision: next.revision, currentRevision: current.revision });
        }
        return;
      }
      if (next && (source === "join" || source === "sync" ||
        (source === "heartbeat" && current && next.revision > current.revision))) {
        setAlignment((value) => value + 1);
      }
      const newCommand = next?.lastCommand;
      if (next && newCommand && newCommand.commandId !== current?.lastCommand?.commandId) {
        telemetry.record({
          kind: source === "join" || source === "sync" ? "snapshot-received" : "state-delivery",
          deliverySource: source, partyId: next.partyId, revision: next.revision, ...newCommand,
          clientReceiveMs: localEpochMs(), offsetMs: chosenClock?.offsetMs, rttMs: chosenClock?.rttMs
        });
      }
      current = next;
      lastHeard = performance.now();
      setSnapshot(next);
      if (next && recoveryStarted !== undefined) {
        telemetry.gap("disconnected", false);
        setRecovery(recoveryStarted);
        recoveryStarted = undefined;
      }
    }

    function run<T>(
      emit: (ack: (error: Error | null, result?: WatchAck<T>) => void) => void,
      resolve: (reply: WatchAck<T>) => void,
      timeout?: () => void
    ) {
      if (!enabled || !socket.connected || pending || closed) return;
      const version = generation;
      pending = true;
      setBusy(true);
      emit((error, reply) => {
        if (closed || version !== generation) return;
        pending = false;
        setBusy(false);
        if (error || !reply) {
          setNotice("Chưa nhận được phản hồi. Hãy thử đồng bộ lại.");
          timeout?.();
          return;
        }
        if (reply.ok) setNotice("");
        else {
          setNotice(reply.error.message);
          if (["WATCH_UNAVAILABLE", "WATCH_VOICE_INACTIVE", "WATCH_VOICE_UNAVAILABLE", "WATCH_ACCESS_UNAVAILABLE",
            "AUTH_REQUIRED"].includes(reply.error.code)) {
            disconnected();
          }
          if (reply.snapshot !== undefined) accept(reply.snapshot, "sync");
        }
        resolve(reply);
      });
    }

    function join(videoId?: string, resumePartyId?: string) {
      watching = true;
      run<WatchSnapshot | null>((ack) => socket.timeout(ackTimeoutMs).emit("watch:join", { ...route, videoId, resumePartyId }, ack), (reply) => {
        if (!reply.ok) {
          if (resumePartyId && reply.error.code === "WATCH_STALE") endParty();
          return;
        }
        subscribed = Boolean(reply.data);
        accept(reply.data, "join");
        setReady(subscribed);
        if (!reply.data) {
          watching = false;
          setNotice("Kênh chưa có phiên xem chung.");
        }
      });
    }
    function rejoin() { if (current) join(undefined, current.partyId); }
    function endParty() {
      watching = false;
      disconnected(false);
      recoveryStarted = undefined;
      setRecovery(undefined);
      accept(null, "reset");
      setNotice("Phiên xem chung đã kết thúc.");
    }
    function sync() {
      if (!subscribed) { rejoin(); return; }
      run<WatchSnapshot>((ack) => socket.timeout(ackTimeoutMs).emit("watch:sync", ack), (reply) => {
        if (reply.ok) {
          accept(reply.data, "sync");
          setReady(true);
        }
      });
    }
    function sampleClock() {
      if (!socket.connected || clockPending) return;
      clockPending = true;
      const t0 = localEpochMs();
      socket.volatile.timeout(2_000).emit("watch:clock", (error, reply) => {
        clockPending = false;
        if (closed || error || !reply?.ok) return;
        const sample = clockSample(t0, reply.data, localEpochMs());
        clockSamples = [...clockSamples.slice(-7), sample];
        chosenClock = clockSamples.reduce((best, candidate) => candidate.rttMs < best.rttMs ? candidate : best);
        setClock(chosenClock);
        telemetry.record({ kind: "clock", ...sample, partyId: current?.partyId, revision: current?.revision });
      });
    }

    actions.current = {
      voiceReady: (value) => {
        enabled = value;
        if (value && watching && socket.connected && !subscribed) rejoin();
        else if (!value) disconnected();
      },
      join: (videoId) => join(videoId),
      sync,
      leave: () => {
        const partyId = current?.partyId;
        watching = false;
        disconnected(false);
        recoveryStarted = undefined;
        setRecovery(undefined);
        accept(null, "reset");
        setNotice("");
        if (partyId && socket.connected) socket.timeout(ackTimeoutMs).emit("watch:leave", { partyId, voiceSessionId }, () => {});
      },
      command: (command) => {
        if (!subscribed || !current || pending || !enabled || !socket.connected) return;
        const { partyId, revision } = current;
        const commandId = crypto.randomUUID();
        const clientSendMs = localEpochMs();
        const began = performance.now();
        const log = { partyId, revision, commandId, action: command.action, clientSendMs };
        telemetry.record({ kind: "command-send", ...log });
        const input = { ...command, partyId, expectedRevision: revision, commandId };
        function send(retry: boolean) {
          run<WatchSnapshot>((ack) => socket.timeout(ackTimeoutMs).emit("watch:command", input, ack), (reply) => {
            telemetry.record({
              kind: "command-ack", ...log, clientReceiveMs: localEpochMs(), ackLatencyMs: performance.now() - began,
              error: reply.ok ? undefined : reply.error.code
            });
            if (reply.ok && command.action === "END_PARTY") endParty();
            else if (reply.ok) accept(reply.data, "ack");
          }, () => {
            telemetry.record({ kind: "command-timeout", ...log });
            if (retry && subscribed && current?.partyId === partyId) send(false);
          });
        }
        send(true);
      }
    };

    socket.on("connect", () => {
      // Reconnecting the transport does not restart either monotonic clock. Keep the
      // last calibration until new measurements replace it in the rolling window.
      sampleClock();
      if (watching && enabled) rejoin();
    });
    socket.on("disconnect", () => disconnected());
    socket.on("connect_error", () => setNotice("Chưa kết nối được phòng xem chung."));
    socket.on("watch:state", (state) => { if (enabled && watching) accept(state); });
    socket.on("watch:heartbeat", (state) => {
      if (!enabled || !watching || !subscribed) return;
      if (state.partyId !== current?.partyId) return;
      accept(state, "heartbeat");
      setReady(true);
    });
    socket.on("watch:ended", ({ partyId }) => {
      if (current?.partyId === partyId) {
        telemetry.record({ kind: "party-ended", partyId, revision: current.revision });
        endParty();
      }
    });
    socket.on("watch:accessRevoked", ({ partyId, code }) => {
      if (current && current.partyId !== partyId) return;
      disconnected();
      if (code === "WATCH_VOICE_INACTIVE") {
        setNotice("Đang chờ kết nối thoại trở lại.");
      } else {
        watching = false;
        accept(null, "reset");
        setNotice("Bạn đã rời phiên xem chung.");
      }
    });
    const timer = setInterval(() => {
      sampleClock();
      if (!enabled || !watching || !socket.connected) return;
      if (!subscribed) rejoin();
      else if (performance.now() - lastHeard >= heartbeatTimeoutMs) {
        recoveryStarted ??= performance.now();
        if (current) telemetry.gap("disconnected", true, { partyId: current.partyId, revision: current.revision });
        setReady(false);
        sync();
      }
    }, WATCH_HEARTBEAT_MS);
    socket.connect();
    return () => {
      closed = true;
      clearInterval(timer);
      actions.current = null;
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [token, serverId, channelId, voiceSessionId, telemetry]);

  useEffect(() => { actions.current?.voiceReady(voiceReady); }, [voiceReady, token, serverId, channelId, voiceSessionId, telemetry]);

  return {
    snapshot, ready: ready && voiceReady, busy, notice, clock, recovery, alignment,
    join: (videoId?: string) => actions.current?.join(videoId),
    leave: () => actions.current?.leave(),
    sync: () => actions.current?.sync(),
    command: (command: Command) => actions.current?.command(command)
  };
}
