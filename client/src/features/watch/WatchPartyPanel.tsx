import { watchPositionAt, type WatchTarget } from "@discord-clone/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Icon } from "../../components/Icons";
import WatchPlayer from "./WatchPlayer";
import WatchControls from "./WatchControls";
import { useWatchParty } from "./useWatchParty";
import { watchRunIdPattern, watchRunSources, watchTelemetry, type WatchRunSource } from "./watch-telemetry";
import { youtubeVideoId } from "./youtube-player";

const button = "secondary-button text-sm disabled:opacity-50";
const input = "app-input min-h-10 min-w-0 px-3 py-2 text-sm";

function watchUiActor(token: string): string | undefined {
  // The server still authorizes every operation. The decoded ID is only for presentation.
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replaceAll("-", "+").replaceAll("_", "/")));
    return typeof payload.sub === "string" ? payload.sub.toLowerCase() : undefined;
  } catch {
    return undefined;
  }
}

export default function WatchPartyPanel({ token, target, voiceReady }: {
  token: string; target: WatchTarget; voiceReady: boolean;
}) {
  const telemetry = watchTelemetry;
  const watch = useWatchParty(token, target, voiceReady, telemetry);
  const [video, setVideo] = useState("");
  const [position, setPosition] = useState("");
  const sharedControls = import.meta.env.PROD;
  const playerShell = useRef<HTMLDivElement>(null);
  const [volume, setVolume] = useState(100);
  const [fullscreen, setFullscreen] = useState(false);
  const [progress, setProgress] = useState({ currentSeconds: 0, durationSeconds: 0 });
  const [inputError, setInputError] = useState("");
  const [runId, setRunId] = useState("");
  const [runSource, setRunSource] = useState<WatchRunSource>("real-youtube");
  const [recording, setRecording] = useState(telemetry.isRecording);
  const [hasRun, setHasRun] = useState(telemetry.hasRun);
  useEffect(() => () => telemetry.stop("unmount"), [telemetry]);
  useEffect(() => {
    const change = () => setFullscreen(document.fullscreenElement === playerShell.current);
    document.addEventListener("fullscreenchange", change);
    return () => document.removeEventListener("fullscreenchange", change);
  }, []);
  const state = watch.snapshot;
  const viewerId = state && watchUiActor(token);
  const host = Boolean(state?.hostId && state.hostId === viewerId);
  const disabled = !watch.ready || watch.busy;
  const sliderMax = Math.max(1, progress.durationSeconds);
  const sliderValue = Math.min(sliderMax, Math.max(0, position === "" ? progress.currentSeconds : Number(position) || 0));

  // After a SEEK acknowledgement, the previous iframe sample can lag behind the new
  // server target. Use the acknowledged target for display while the iframe catches up.
  // Playback correction still uses the original WatchPlayer implementation.
  const acknowledgedSeconds = state ? watchPositionAt(state, state.serverNowMs) / 1000 : 0;
  const displaySeconds = state?.lastCommand?.action === "SEEK" &&
    Math.abs(progress.currentSeconds - acknowledgedSeconds) > 4 ? acknowledgedSeconds : progress.currentSeconds;

  async function toggleFullscreen() {
    const element = playerShell.current;
    if (!element) return;
    try {
      if (document.fullscreenElement === element) await document.exitFullscreen();
      else await element.requestFullscreen();
    } catch {
      setInputError("Trình duyệt không hỗ trợ chế độ toàn màn hình ở đây.");
    }
  }

  function loadVideo(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const videoId = youtubeVideoId(video);
    if (!videoId) { setInputError("Hãy nhập link YouTube hoặc mã video hợp lệ."); return; }
    setInputError("");
    if (state) watch.command({ action: "REPLACE_VIDEO", videoId });
    else watch.join(videoId);
  }

  function seek(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const ms = Math.round(Number(position) * 1000);
    if (!position.trim() || !Number.isSafeInteger(ms) || ms < 0) {
      setInputError("Hãy nhập vị trí tính theo giây, từ 0 trở lên.");
      return;
    }
    setInputError("");
    watch.command({ action: "SEEK", positionMs: ms });
    setPosition("");
  }

  function save(format: "json" | "csv") {
    const url = URL.createObjectURL(new Blob([telemetry.export(format)], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" }));
    const download = document.createElement("a");
    download.href = url;
    download.download = `watch-party.${format}`;
    download.click();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
  }

  // The deployed demo has its own presentation; the development benchmark retains
  // the original interface (including exact control labels and click sequence).
  const playedBy = state?.playedBy;
  const playerName = playedBy && (playedBy.userId === viewerId ? "bạn" : playedBy.username);
  const playingLabel = playerName ? `Đang phát chung · Phát bởi ${playerName}` : "Đang phát chung";
  if (sharedControls) return (
    <section aria-label="Xem YouTube cùng nhau" className="watch-friendly mb-4 min-w-0 space-y-4 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-5">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--link)]"><Icon name="apps" size={22} /></span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-[var(--text-strong)]">Xem cùng nhau</h2>
            <p className="text-xs text-[var(--text-muted)]">{state ? (host ? "Bạn là người chủ trì" : `Chủ trì: ${state.hostName ?? "Đang chọn"}`) : "Chọn video YouTube để xem với mọi người"}</p>
          </div>
        </div>
        <p role="status" className={`inline-flex shrink-0 items-center gap-2 rounded-full border border-[var(--line)] px-3 py-1.5 text-xs font-medium ${watch.ready && !watch.busy ? "text-[var(--positive)]" : "text-[var(--text-muted)]"}`}>
          <span aria-hidden="true" className={`h-2 w-2 rounded-full ${watch.ready && !watch.busy ? "bg-[var(--positive)]" : "bg-[var(--text-muted)]"}`} />
          {watch.busy ? "Đang đồng bộ…" : watch.ready ? "Đã kết nối" : state ? "Đang kết nối lại…" : voiceReady ? "Sẵn sàng" : "Đang kết nối thoại…"}
        </p>
      </header>
      {watch.notice && <p role="alert" className="rounded-lg border border-red-400/20 bg-red-500/5 px-3 py-2 text-sm text-red-200">{watch.notice}</p>}
      {inputError && <p role="alert" className="rounded-lg border border-amber-400/20 bg-amber-500/5 px-3 py-2 text-sm text-amber-200">{inputError}</p>}
      {state ? <>
        <div ref={playerShell} className="flex min-w-0 flex-col [&:fullscreen]:overflow-y-auto [&:fullscreen]:bg-black [&:fullscreen]:p-4">
          <div className={fullscreen ? "mx-auto w-full min-w-0 space-y-2 max-w-[max(20rem,calc((100dvh-19rem)*16/9))]" : "w-full min-w-0 space-y-2"}>
            <WatchPlayer key={state.partyId} snapshot={state} active={watch.ready} clock={watch.clock}
              recovery={watch.recovery} alignment={watch.alignment} onProgress={setProgress} telemetry={telemetry}
              sharedControls volume={volume} />
            <WatchControls key={state.partyId + ":" + state.videoId} currentSeconds={displaySeconds}
              durationSeconds={progress.durationSeconds} revision={state.revision} playing={state.isPlaying}
              ready={watch.ready} busy={watch.busy} volume={volume} onVolume={setVolume}
              onSeek={(positionMs) => watch.command({ action: "SEEK", positionMs })}
              onTogglePlayback={() => watch.command({ action: state.isPlaying ? "PAUSE" : "PLAY" })}
              onFullscreen={() => { void toggleFullscreen(); }} fullscreen={fullscreen}
              fullscreenAvailable={Boolean(document.fullscreenEnabled)} />
            {watch.ready && <p role="status" aria-atomic="true"
              className="flex min-w-0 items-start gap-2 px-1 text-sm font-medium leading-5 wrap-anywhere text-[var(--text)]">
              <span aria-hidden="true" className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${state.isPlaying ? "bg-[var(--positive)]" : "bg-[var(--text-muted)]"}`} />
              {state.isPlaying ? playingLabel : "Đang tạm dừng"}
            </p>}
          </div>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className="secondary-button inline-flex min-h-11 items-center gap-2 text-sm" disabled={!voiceReady || watch.busy} onClick={watch.sync}>
            <Icon name="check" size={17} /> Đồng bộ lại
          </button>
          <button type="button" className="secondary-button inline-flex min-h-11 items-center gap-2 text-sm" onClick={watch.leave}>
            <Icon name="logout" size={17} /> Rời phiên xem
          </button>
        </div>
        {host && <details className="rounded-xl border border-[var(--line)] bg-[var(--surface-low)] px-3 py-2">
          <summary className="flex min-h-10 cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium text-[var(--text-strong)]">
            <span className="flex items-center gap-2"><Icon name="settings" size={17} /> Quản lý phiên xem</span>
            <Icon name="chevronDown" size={17} />
          </summary>
          <form onSubmit={loadVideo} className="flex min-w-0 flex-wrap items-end gap-2 py-2">
            <label className="flex min-w-0 grow basis-52 flex-col gap-1.5 text-sm font-medium text-[var(--text)]">
              Link video YouTube mới
              <input className={input + " w-full"} type="text" value={video} disabled={disabled} required
                placeholder="Dán đường dẫn YouTube" onChange={(event) => setVideo(event.target.value)} />
            </label>
            <button type="submit" className="primary-button min-h-11 text-sm" disabled={disabled}>Đổi video</button>
          </form>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] py-3">
            <p className="text-xs text-[var(--text-muted)]">Kết thúc phiên sẽ dừng video của mọi người.</p>
            <button type="button" className="danger-button min-h-11 text-sm" disabled={disabled} onClick={() => watch.command({ action: "END_PARTY" })}>Kết thúc phiên xem</button>
          </div>
        </details>}
      </> : (
        <div className="grid min-w-0 gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-lowest)] p-4">
          <form onSubmit={loadVideo} className="flex min-w-0 flex-wrap items-end gap-3">
            <label className="flex min-w-0 grow basis-52 flex-col gap-1.5 text-sm font-medium text-[var(--text-strong)]">
              Link hoặc mã video YouTube
              <input className={input + " w-full"} type="text" value={video} disabled={!voiceReady || watch.busy} required
                placeholder="https://www.youtube.com/watch?v=…" onChange={(event) => { setVideo(event.target.value); setInputError(""); }} />
            </label>
            <button type="submit" className="primary-button inline-flex min-h-11 items-center justify-center gap-2 text-sm max-sm:w-full" disabled={!voiceReady || watch.busy}>
              <span aria-hidden="true">▶</span> Bắt đầu xem chung
            </button>
          </form>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
            <p className="text-sm text-[var(--text-muted)]">Bạn bè đã mở một phiên xem?</p>
            <button type="button" className="secondary-button inline-flex min-h-11 items-center gap-2 text-sm" disabled={!voiceReady || watch.busy}
              onClick={() => watch.join()}><Icon name="users" size={17} /> Tham gia phiên đang có</button>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <section aria-label="Xem YouTube cùng nhau" className="mt-4 flex min-w-0 flex-col gap-3 rounded-lg border border-white/5 bg-[#191a20] p-3 sm:p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-semibold text-[var(--text-strong)]">
          <span className="grid h-7 w-7 place-items-center rounded bg-red-600 text-white"><Icon name="camera" size={16} /></span>
          Xem YouTube cùng nhau
        </h2>
        {state && <span className="rounded-full bg-[var(--surface-high)] px-2.5 py-1 text-xs text-[var(--text-muted)]">
          {host ? "Bạn đang chủ trì" : `Chủ trì: ${state.hostName ?? "Đang chọn"}`}
        </span>}
      </div>
      <p role="status" className="text-xs text-[var(--text-muted)]">
        {watch.ready ? "Đã nhận trạng thái phòng" : watch.busy ? "Đang đồng bộ…" : state ? "Đang chờ kết nối lại" : "Chưa có phiên xem chung"}
      </p>
      {watch.notice && <p role="alert" className="text-sm text-red-300">{watch.notice}</p>}
      {inputError && <p role="alert" className="text-sm text-red-300">{inputError}</p>}
      {state && <>
        <WatchPlayer key={state.partyId} snapshot={state} active={watch.ready} clock={watch.clock}
          recovery={watch.recovery} alignment={watch.alignment} onProgress={setProgress} telemetry={telemetry} />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="primary-button text-sm" disabled={disabled} onClick={() => watch.command({ action: "PLAY" })}>Phát chung</button>
          <button type="button" className={button} disabled={disabled} onClick={() => watch.command({ action: "PAUSE" })}>Tạm dừng chung</button>
          <button type="button" className={button} disabled={!voiceReady || watch.busy} onClick={watch.sync}>Đồng bộ lại</button>
          <button type="button" className={button} onClick={watch.leave}>Rời phiên xem</button>
          {host && <button type="button" className="danger-button text-sm" disabled={disabled}
            onClick={() => watch.command({ action: "END_PARTY" })}>Kết thúc phiên xem</button>}
        </div>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          Thanh tua video
          <input className="min-h-8 w-full accent-[#818cf8]" type="range" min="0" max={sliderMax} step="0.1"
            value={sliderValue} aria-valuetext={`${sliderValue.toFixed(1)} giây`}
            disabled={disabled || progress.durationSeconds <= 0} onChange={(event) => setPosition(event.target.value)} />
        </label>
        <form onSubmit={seek} className="flex flex-wrap items-end gap-2">
          <label className="flex min-w-0 grow basis-40 flex-col gap-1 text-sm">
            Vị trí (giây)
            <input className={input} type="number" min="0" max={progress.durationSeconds || undefined}
              step="any" value={position} disabled={disabled}
              onChange={(event) => setPosition(event.target.value)} required />
          </label>
          <button type="submit" className={button} disabled={disabled}>Tua đến vị trí</button>
        </form>
      </>}
      {(!state || host) && <form onSubmit={loadVideo} className="flex flex-wrap items-end gap-2 rounded-md bg-white/5 p-3">
        <label className="flex min-w-0 grow basis-48 flex-col gap-1 text-xs font-semibold uppercase text-[var(--text-muted)]">
          Link hoặc mã video YouTube
          <input className={input} type="text" value={video} disabled={!voiceReady} required
            placeholder="Dán liên kết YouTube"
            onChange={(event) => setVideo(event.target.value)} />
        </label>
        <button type="submit" className="primary-button text-sm" disabled={state ? disabled : !voiceReady || watch.busy}>
          {state ? "Đổi video" : "Bắt đầu xem chung"}
        </button>
        {!state && <button type="button" className={button} disabled={!voiceReady || watch.busy}
          onClick={() => watch.join()}>Tham gia phiên đang có</button>}
      </form>}
      {import.meta.env.DEV && (state || hasRun) && <details className="space-y-2 text-sm">
        <summary className="cursor-pointer">Ghi số liệu thí nghiệm</summary>
        <label className="flex max-w-xs flex-col gap-1">
          Mã lượt đo
          <input className={input} value={runId} maxLength={64} disabled={recording} onChange={(event) => setRunId(event.target.value)} />
        </label>
        <label className="flex max-w-xs flex-col gap-1">
          Nguồn dữ liệu
          <select className={input} value={runSource} disabled={recording}
            onChange={(event) => setRunSource(event.target.value as WatchRunSource)}>
            {watchRunSources.map((source) => <option key={source}>{source}</option>)}
          </select>
        </label>
        <div className="flex flex-wrap gap-2">
          {recording ? <button type="button" className={button} onClick={() => { telemetry.stop(); setRecording(false); }}>Dừng ghi</button>
            : <button type="button" className={button} disabled={!state || !watchRunIdPattern.test(runId)}
              onClick={() => { telemetry.start(runId, runSource); setRecording(true); setHasRun(true); }}>Bắt đầu ghi</button>}
          <button type="button" className={button} disabled={!hasRun} onClick={() => save("csv")}>Xuất CSV</button>
          <button type="button" className={button} disabled={!hasRun} onClick={() => save("json")}>Xuất JSON</button>
        </div>
      </details>}
    </section>
  );
}
