import { WATCH_DRIFT_MS, watchPositionAt, type WatchSnapshot } from "@discord-clone/shared";
import { useEffect, useRef, useState } from "react";
import { localEpochMs, playbackSampleMs, type WatchTelemetry } from "./watch-telemetry";
import { shouldCorrectPlayback, youtubeApi, youtubeVideoId, type YouTubePlayer } from "./youtube-player";

type PlayerStatus = "loading" | "ready" | "playing" | "paused" | "buffering" | "blocked" | "ended" | "error";
const labels: Record<PlayerStatus, string> = {
  loading: "Đang tải YouTube…", ready: "Player đã sẵn sàng", playing: "Đang phát", paused: "Đã tạm dừng",
  buffering: "Đang tải video…", blocked: "Trình duyệt cần bạn bấm để phát", ended: "Video đã kết thúc", error: "Không phát được video"
};
const stateLabel = (state: number): PlayerStatus => {
  if (state === 1) return "playing";
  if (state === 2) return "paused";
  if (state === 3) return "buffering";
  if (state === 0) return "ended";
  return "ready";
};
type Props = {
  snapshot: WatchSnapshot;
  active: boolean;
  clock?: { offsetMs: number; rttMs: number };
  recovery?: number;
  alignment: number;
  onProgress: (position: { currentSeconds: number; durationSeconds: number }) => void;
  telemetry: WatchTelemetry;
  sharedControls?: boolean;
  volume?: number;
};

export default function WatchPlayer(props: Props) {
  return <VideoPlayer key={`${props.snapshot.partyId}:${props.snapshot.videoId}`} {...props} />;
}

function VideoPlayer(props: Props) {
  const host = useRef<HTMLDivElement>(null);
  const player = useRef<YouTubePlayer>(null);
  const volumeRef = useRef(props.volume ?? 100);
  const audioReady = useRef(false);
  const latest = useRef(props);
  const localOffset = useRef(-Infinity);
  const gesture = useRef<() => void>(null);
  const applyLatest = useRef<() => void>(null);
  const [status, setStatus] = useState<PlayerStatus>("loading");
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const { snapshot, active, clock, recovery, alignment, onProgress, telemetry, sharedControls = false, volume = 100 } = props;

  // Independent per-viewer audio only. Never alters the watch snapshot or timing controller.
  useEffect(() => {
    volumeRef.current = volume;
    if (sharedControls && audioReady.current) player.current?.setVolume?.(volume);
  }, [sharedControls, volume]);

  useEffect(() => {
    // A one-way snapshot gives a lower bound, not an RTT-corrected clock sample.
    // A delayed heartbeat/resume must never move this fallback backwards.
    localOffset.current = Math.max(localOffset.current, snapshot.serverNowMs - localEpochMs());
    latest.current = { snapshot, active, clock, recovery, alignment, onProgress, telemetry };
    applyLatest.current?.();
  }, [snapshot, active, clock, recovery, alignment, onProgress, telemetry]);

  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const mountPoint = document.createElement("div");
    element.replaceChildren(mountPoint);
    let closed = false;
    let loaded = "";
    let applied = -1;
    let commandId: string | undefined;
    let pendingSeek = false;
    let pendingPlayback = false;
    let pauseRequested = false;
    let aligned = -1;
    let status: PlayerStatus = "loading";
    let lastSeek = -Infinity;
    let stableSamples = 0;
    let previousDrift = 0;
    let convergedSamples = 0;
    let readyTimeout: ReturnType<typeof setTimeout> | undefined;
    let recoveryReported: number | undefined;
    let firstConvergenceRevision = -1;
    let reactionAt = 0;
    let reactionRevision = -1;

    function setPlayerStatus(next: PlayerStatus) {
      if (closed || next === status) return;
      status = next;
      if (status !== "playing" && status !== "paused") {
        stableSamples = 0;
        previousDrift = 0;
        convergedSamples = 0;
      }
      setStatus(next);
    }

    function fail(message: string, code?: number) {
      if (closed) return;
      clearTimeout(readyTimeout);
      setPlayerStatus("error");
      setError(message);
      const { snapshot } = latest.current;
      telemetry.record({ kind: "player-error", partyId: snapshot.partyId, revision: snapshot.revision, code });
    }

    function expected(current: WatchSnapshot, durationSeconds: number) {
      const predicted = watchPositionAt(current, localEpochMs() + (latest.current.clock?.offsetMs ?? localOffset.current));
      return durationSeconds > 0 && Number.isFinite(durationSeconds) ? Math.min(predicted, durationSeconds * 1000) : predicted;
    }

    function visibleForAutoplay() {
      const rect = element!.getBoundingClientRect();
      const width = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
      const height = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
      return width * height > rect.width * rect.height / 2;
    }

    function observe(forceGesture = false, sample = true) {
      const instance = player.current;
      const { snapshot, active, clock, recovery } = latest.current;
      const context = { partyId: snapshot.partyId, revision: snapshot.revision };
      if (sample) telemetry.tick(context);
      const now = performance.now();
      const newRevision = applied !== snapshot.revision;
      const realign = aligned !== latest.current.alignment;
      if (newRevision || realign || !active) {
        stableSamples = 0;
        previousDrift = 0;
        convergedSamples = 0;
      }
      if (!active) {
        telemetry.gap("disconnected", true, context);
        telemetry.stopSampling();
        return;
      }
      telemetry.gap("disconnected", false);
      const newVideo = loaded !== snapshot.videoId;
      const ready = instance && status !== "loading" && status !== "error";
      const observedVideoId = ready && !newVideo ? youtubeVideoId(instance.getVideoUrl() ?? "") : undefined;
      const sameVideo = observedVideoId === snapshot.videoId;
      const currentTime = ready && sameVideo ? instance.getCurrentTime() * 1000 : NaN;
      const duration = ready && sameVideo ? instance.getDuration() : 0;
      const target = expected(snapshot, duration);
      const sourceState = ready && sameVideo ? instance.getPlayerState() : -1;
      const driftMs = currentTime - target;
      const atEnd = duration > 0 && target >= duration * 1000;
      const explicitSeek = newRevision && snapshot.lastCommand?.action === "SEEK" &&
        snapshot.lastCommand.commandId !== commandId;
      const canPlay = forceGesture || visibleForAutoplay();
      const measuredState = status === "error" || status === "blocked" || status === "buffering"
        ? status : sourceState === -1 || sourceState === 5 ? "not-ready" : stateLabel(sourceState);
      telemetry.gap("not-ready", measuredState === "not-ready", context);
      telemetry.gap("buffering", measuredState === "buffering", context);
      telemetry.gap("autoplay-blocked", measuredState === "blocked", context);
      telemetry.gap("player-error", measuredState === "error", context);
      // A resume/sync confirms the target. Only a fresh SEEK forces a scrub.
      pendingSeek ||= explicitSeek;
      pendingPlayback ||= newRevision || realign;
      let changedPlayer = false;
      const canRequestTarget = status !== "blocked" && status !== "buffering" &&
        (snapshot.isPlaying ? pendingPlayback && canPlay : pendingSeek);

      // A cued iframe may not report its video URL until playback starts. Load the requested ID directly.
      if (ready && (newVideo || forceGesture || (!sameVideo && canRequestTarget))) {
        const start = canPlay && (status !== "buffering" || forceGesture);
        pauseRequested = false;
        loaded = snapshot.videoId;
        if (newVideo) latest.current.onProgress({ currentSeconds: 0, durationSeconds: 0 });
        setError("");
        setPlayerStatus("ready");
        const input = { videoId: loaded, startSeconds: target / 1000 };
        if (snapshot.isPlaying && !atEnd && start) instance.loadVideoById(input);
        else instance.cueVideoById(input);
        pendingPlayback = snapshot.isPlaying && !atEnd && !start;
        lastSeek = now;
        pendingSeek = false;
        changedPlayer = true;
      } else if (ready && sameVideo) {
        const controllable = measuredState !== "blocked" && measuredState !== "buffering" && sourceState !== -1;
        // ACKs, clock updates and heartbeats must not count as player samples.
        const driftCorrection = sample && stableSamples >= 2 && Math.abs(previousDrift) > WATCH_DRIFT_MS &&
          Math.sign(previousDrift) === Math.sign(driftMs) && shouldCorrectPlayback(driftMs, sourceState, now, lastSeek);
        const seekNow = controllable && (pendingSeek || driftCorrection) &&
          (canPlay || !snapshot.isPlaying || sourceState === 1);
        if (seekNow) {
          if (!snapshot.isPlaying && sourceState !== 1 && sourceState !== 2) {
            instance.cueVideoById({ videoId: loaded, startSeconds: target / 1000 });
          } else instance.seekTo(target / 1000, true);
          pendingSeek = false;
          lastSeek = now;
          changedPlayer = true;
          if (snapshot.isPlaying) pendingPlayback = true;
          telemetry.record({
            kind: !snapshot.isPlaying && sourceState !== 1 && sourceState !== 2 ? "alignment-cue" : "hard-seek",
            partyId: snapshot.partyId, revision: snapshot.revision,
            commandId: snapshot.lastCommand?.commandId, observedPositionMs: Number.isFinite(currentTime) ? currentTime : undefined,
            expectedPositionMs: target, driftMs: Number.isFinite(driftMs) ? driftMs : undefined,
            targetVideoId: snapshot.videoId, observedVideoId,
            reason: driftCorrection ? "drift" : "alignment"
          });
        }
        if (newRevision && !snapshot.isPlaying && status === "blocked") setPlayerStatus("paused");
        // The broadcast and ACK can both arrive before YouTube applies pauseVideo.
        // A newer PLAY must supersede the queued pause even if the iframe still reports PLAYING.
        if (sourceState === 2) pauseRequested = false;
        if (!snapshot.isPlaying && controllable && sourceState === 1 && (!pauseRequested || driftCorrection)) {
          pauseRequested = true;
          instance.pauseVideo();
          changedPlayer = true;
        }
        if (pendingPlayback && controllable) {
          if (!snapshot.isPlaying || atEnd || (sourceState === 1 && !pauseRequested)) pendingPlayback = false;
          else if (canPlay) {
            pauseRequested = false;
            instance.playVideo();
            changedPlayer = true;
            pendingPlayback = false;
          }
        }
      }

      if (newRevision) {
        reactionAt = now;
        reactionRevision = snapshot.revision;
        telemetry.record({
          kind: "player-target", partyId: snapshot.partyId, revision: snapshot.revision,
          commandId: snapshot.lastCommand?.commandId, targetVideoId: snapshot.videoId, clientTargetMs: localEpochMs()
        });
      }
      applied = snapshot.revision;
      aligned = latest.current.alignment;
      commandId = snapshot.lastCommand?.commandId;
      if (changedPlayer) {
        stableSamples = 0;
        convergedSamples = 0;
      }
      if (!sample) return;
      const stablePosition = !changedPlayer && sameVideo && Number.isFinite(driftMs) &&
        (measuredState === "playing" || measuredState === "paused");
      stableSamples = stablePosition ? stableSamples + 1 : 0;
      previousDrift = stablePosition ? driftMs : 0;
      if (sameVideo && Number.isFinite(currentTime) && Number.isFinite(duration) && duration > 0) {
        latest.current.onProgress({ currentSeconds: currentTime / 1000, durationSeconds: duration });
      }
      const matchesTarget = stablePosition && Math.abs(driftMs) <= WATCH_DRIFT_MS &&
        measuredState === (snapshot.isPlaying ? "playing" : "paused");
      convergedSamples = matchesTarget ? convergedSamples + 1 : 0;
      const converged = convergedSamples >= 2;
      telemetry.record({
        kind: "playback-sample", partyId: snapshot.partyId, revision: snapshot.revision, commandId: snapshot.lastCommand?.commandId,
        clientSampleMs: localEpochMs(), playerState: measuredState, observedPositionMs: Number.isFinite(currentTime) ? currentTime : undefined,
        expectedPositionMs: target, targetVideoId: snapshot.videoId, observedVideoId,
        driftMs: stableSamples >= 2 ? driftMs : undefined, offsetMs: clock?.offsetMs, rttMs: clock?.rttMs,
        buffering: measuredState === "buffering", autoplayBlocked: measuredState === "blocked"
      });
      if (converged && firstConvergenceRevision !== snapshot.revision) {
        firstConvergenceRevision = snapshot.revision;
        telemetry.record({
          kind: "player-converged", partyId: snapshot.partyId, revision: snapshot.revision,
          commandId: snapshot.lastCommand?.commandId, clientObservedMs: localEpochMs(),
          targetVideoId: snapshot.videoId, observedVideoId, expectedPositionMs: target, observedPositionMs: currentTime, driftMs,
          playerReactionMs: reactionRevision === snapshot.revision ? now - reactionAt : undefined
        });
      }
      if (converged && recovery !== undefined && recoveryReported !== recovery) {
        recoveryReported = recovery;
        telemetry.record({ kind: "recovery", partyId: snapshot.partyId, revision: snapshot.revision, recoveryMs: now - recovery });
      }
    }

    gesture.current = () => observe(true, false);
    applyLatest.current = () => observe(false, false);
    void youtubeApi().then((api) => {
      if (closed) return;
      const created = new api.Player(mountPoint, {
        videoId: latest.current.snapshot.videoId,
        width: "100%", height: "100%",
        playerVars: { origin: window.location.origin, playsinline: 1,
          ...(sharedControls ? { controls: 0, disablekb: 1 } : {}) },
        events: {
          onReady: (event) => {
            if (closed) return;
            clearTimeout(readyTimeout);
            player.current = event.target;
            event.target.getIframe().title = "Trình phát YouTube của phòng xem chung";
            audioReady.current = true;
            if (sharedControls) event.target.setVolume?.(volumeRef.current);
            setPlayerStatus("ready");
            observe(false, false);
          },
          onStateChange: (event) => {
            if (closed) return;
            if (event.data === 2) pauseRequested = false;
            if (status === "blocked" && event.data !== 1) return;
            if (status !== "error" && status !== "loading") setPlayerStatus(stateLabel(event.data));
          },
          onAutoplayBlocked: () => setPlayerStatus("blocked"),
          onError: ({ data }) => fail(data === 101 || data === 150
            ? "Video này không cho phép phát nhúng. Hãy nhờ người chủ trì chọn video khác."
            : data === 100 ? "Video không khả dụng. Hãy nhờ người chủ trì chọn video khác."
              : "Không phát được video này. Kết nối thoại vẫn tiếp tục.", data)
        }
      });
      player.current = created;
      if (status === "loading") readyTimeout = setTimeout(() => fail("YouTube chưa phản hồi. Hãy thử lại."), 12_000);
    }).catch(() => fail("Không tải được trình phát YouTube. Hãy thử lại."));

    const timer = setInterval(() => observe(), playbackSampleMs);
    return () => {
      closed = true;
      clearInterval(timer);
      clearTimeout(readyTimeout);
      gesture.current = null;
      applyLatest.current = null;
      audioReady.current = false;
      player.current?.destroy();
      player.current = null;
      element.replaceChildren();
      telemetry.stopSampling();
    };
  }, [attempt, telemetry, sharedControls]);

  return (
    <>
      <div ref={host} className="aspect-video min-h-[200px] w-full min-w-[200px] overflow-hidden rounded-md bg-black shadow-lg" />
      <p role="status" className="text-sm text-[#b5bac1]">{labels[status]}</p>
      {status === "blocked" && <button type="button" className="self-start rounded bg-[#5865f2] px-3 py-2"
        onClick={() => gesture.current?.()}>Bấm để phát và đồng bộ</button>}
      {status === "error" && <>
        <p role="alert" className="text-sm text-red-300">{error}</p>
        <button type="button" className="self-start rounded bg-[#404249] px-3 py-2" onClick={() => {
          setError("");
          setStatus("loading");
          setAttempt((current) => current + 1);
        }}>Thử tải lại YouTube</button>
      </>}
    </>
  );
}
