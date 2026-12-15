import { type WatchTarget } from "@discord-clone/shared";
import { useEffect, useState, type FormEvent } from "react";
import WatchPlayer from "./WatchPlayer";
import { useWatchParty } from "./useWatchParty";
import { watchRunIdPattern, watchRunSources, watchTelemetry, type WatchRunSource } from "./watch-telemetry";
import { youtubeVideoId } from "./youtube-player";

const button = "min-h-10 rounded bg-[#404249] px-3 py-2 text-sm font-semibold hover:bg-[#4e5058] disabled:opacity-50";
const input = "min-h-10 min-w-0 rounded bg-[#1e1f22] px-3 py-2 text-sm";

function watchUiActor(token: string): string | undefined {
  // The server still authorizes every operation. The decoded ID only selects which controls to display.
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
  const [progress, setProgress] = useState({ currentSeconds: 0, durationSeconds: 0 });
  const [inputError, setInputError] = useState("");
  const [runId, setRunId] = useState("");
  const [runSource, setRunSource] = useState<WatchRunSource>("real-youtube");
  const [recording, setRecording] = useState(telemetry.isRecording);
  const [hasRun, setHasRun] = useState(telemetry.hasRun);
  useEffect(() => () => telemetry.stop("unmount"), [telemetry]);
  const state = watch.snapshot;
  const host = Boolean(state?.hostId && state.hostId === watchUiActor(token));
  const disabled = !watch.ready || watch.busy;
  const sliderMax = Math.max(1, progress.durationSeconds);
  const sliderValue = Math.min(sliderMax, Math.max(0, position === "" ? progress.currentSeconds : Number(position) || 0));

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

  return (
    <section aria-label="Xem YouTube cùng nhau" className="flex min-w-0 flex-col gap-3 border-t border-[#41434a] pt-4">
      <h2 className="font-semibold">Xem YouTube cùng nhau</h2>
      <p role="status" className="text-sm text-[#b5bac1]">
        {watch.ready ? "Đã nhận trạng thái phòng" : watch.busy ? "Đang đồng bộ…" : state ? "Đang chờ kết nối lại" : "Chưa kết nối phiên xem chung"}
      </p>
      {watch.notice && <p role="alert" className="text-sm text-red-300">{watch.notice}</p>}
      {inputError && <p role="alert" className="text-sm text-red-300">{inputError}</p>}
      {state && <>
        <p className="break-all text-sm">Chủ trì: {state.hostName ?? "Đang chọn người chủ trì"}</p>
        <WatchPlayer key={state.partyId} snapshot={state} active={watch.ready} clock={watch.clock}
          recovery={watch.recovery} alignment={watch.alignment} onProgress={setProgress} telemetry={telemetry} />
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={disabled} onClick={() => watch.command({ action: "PLAY" })}>Phát chung</button>
          <button type="button" className={button} disabled={disabled} onClick={() => watch.command({ action: "PAUSE" })}>Tạm dừng chung</button>
          <button type="button" className={button} disabled={!voiceReady || watch.busy} onClick={watch.sync}>Đồng bộ lại</button>
          <button type="button" className={button} onClick={watch.leave}>Rời phiên xem</button>
          {host && <button type="button" className={button} disabled={disabled}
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
      {(!state || host) && <form onSubmit={loadVideo} className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 grow basis-40 flex-col gap-1 text-sm">
          Link hoặc mã video YouTube
          <input className={input} type="text" value={video} disabled={!voiceReady} required
            onChange={(event) => setVideo(event.target.value)} />
        </label>
        <button type="submit" className={button} disabled={state ? disabled : !voiceReady || watch.busy}>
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
