import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type Props = {
  currentSeconds: number;
  durationSeconds: number;
  revision: number;
  playing: boolean;
  busy: boolean;
  ready: boolean;
  volume: number;
  onVolume: (volume: number) => void;
  onSeek: (positionMs: number) => void;
  onTogglePlayback: () => void;
  onFullscreen: () => void;
  fullscreen: boolean;
  fullscreenAvailable: boolean;
};

type Gesture = { kind: "pointer" | "keyboard"; value: number; changed: boolean };
const seekKeys = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);

function timeLabel(seconds: number) {
  const value = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const hours = Math.floor(value / 3600);
  const minutes = Math.floor(value / 60) % 60;
  const remainder = (value % 60).toString().padStart(2, "0");
  return hours ? `${hours}:${minutes.toString().padStart(2, "0")}:${remainder}` : `${minutes}:${remainder}`;
}

const control = "secondary-button min-h-9 px-3 text-sm disabled:opacity-40";

export default function WatchControls({
  currentSeconds, durationSeconds, revision, playing, busy, ready, volume, onVolume,
  onSeek, onTogglePlayback, onFullscreen, fullscreen, fullscreenAvailable
}: Props) {
  const [draft, setDraft] = useState<number | null>(null);
  const [requested, setRequested] = useState<{ value: number; revision: number } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const previousVolume = useRef(100);
  const validDuration = Number.isFinite(durationSeconds) && durationSeconds > 0;
  const max = validDuration ? durationSeconds : 1;
  const canSeek = ready && !busy && validDuration;
  const clamp = (seconds: number) => Math.max(0, Math.min(max, Number.isFinite(seconds) ? seconds : 0));
  const displayed = clamp(canSeek && draft !== null ? draft :
    busy && requested?.revision === revision ? requested.value : currentSeconds);

  function begin(kind: Gesture["kind"], value: number) {
    if (!canSeek) return;
    gesture.current = { kind, value, changed: false };
    setRequested(null);
    setDraft(value);
  }

  function send(seconds: number) {
    if (!canSeek) return;
    const value = clamp(seconds);
    const positionMs = Math.round(value * 1000);
    if (!Number.isSafeInteger(positionMs)) return;
    setRequested({ value, revision });
    onSeek(positionMs);
  }

  function finish(kind: Gesture["kind"], value?: number) {
    const current = gesture.current;
    if (current?.kind !== kind) return;
    gesture.current = null;
    setDraft(null);
    if (current.changed) send(value ?? current.value);
  }

  function cancel() {
    gesture.current = null;
    setDraft(null);
  }

  function handlePointerDown(event: PointerEvent<HTMLInputElement>) {
    if (event.button !== 0 || !canSeek) return;
    begin("pointer", Number(event.currentTarget.value));
    // Keep receiving the release if the pointer leaves the slider.
    event.currentTarget.setPointerCapture?.(event.pointerId);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (seekKeys.has(event.key) && gesture.current?.kind !== "keyboard") {
      begin("keyboard", Number(event.currentTarget.value));
    }
  }

  return (
    <div className="min-w-0 space-y-2 rounded-lg bg-[var(--surface-high)] p-3">
      <div className="flex items-center gap-3">
        <span className="min-w-10 shrink-0 text-xs tabular-nums text-[var(--text-muted)]">{timeLabel(displayed)}</span>
        <input aria-label="Thanh tua chung" aria-valuetext={`${timeLabel(displayed)} / ${timeLabel(durationSeconds)}`}
          className="h-7 min-w-0 flex-1 cursor-pointer accent-[var(--accent,#818cf8)] disabled:cursor-not-allowed disabled:opacity-40"
          type="range" min={0} max={max} step="any" value={displayed} disabled={!canSeek}
          onPointerDown={handlePointerDown}
          onPointerUp={(event) => finish("pointer", Number(event.currentTarget.value))}
          onPointerCancel={cancel}
          onLostPointerCapture={() => { if (gesture.current?.kind === "pointer") cancel(); }}
          onKeyDown={handleKeyDown}
          onKeyUp={(event) => { if (seekKeys.has(event.key)) finish("keyboard", Number(event.currentTarget.value)); }}
          onBlur={() => { if (gesture.current?.kind === "keyboard") finish("keyboard"); else cancel(); }}
          onChange={(event) => {
            const value = clamp(Number(event.currentTarget.value));
            if (gesture.current) {
              gesture.current.value = value;
              gesture.current.changed = true;
              setDraft(value);
            } else {
              // Assistive technology may change the input without pointer/key events.
              send(value);
            }
          }} />
        <span className="min-w-10 shrink-0 text-right text-xs tabular-nums text-[var(--text-muted)]">{validDuration ? timeLabel(durationSeconds) : "–:–"}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={control} aria-label="Lùi 10 giây" title="Lùi 10 giây" disabled={!canSeek}
          onClick={() => send(currentSeconds - 10)}>↶ 10s</button>
        <button type="button" className="primary-button min-h-9 px-4 text-sm disabled:opacity-40"
          disabled={!ready || busy} onClick={() => { setRequested(null); onTogglePlayback(); }}>
          {playing ? "Tạm dừng chung" : "Phát chung"}
        </button>
        <button type="button" className={control} aria-label="Tiến 10 giây" title="Tiến 10 giây" disabled={!canSeek}
          onClick={() => send(currentSeconds + 10)}>10s ↷</button>
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-2">
          <button type="button" className={control} aria-label={volume === 0 ? "Bật âm thanh video" : "Tắt âm thanh video"}
            onClick={() => {
              if (volume > 0) { previousVolume.current = volume; onVolume(0); }
              else onVolume(previousVolume.current || 100);
            }}>{volume === 0 ? "Bật tiếng" : "Tắt tiếng"}</button>
          <input type="range" min={0} max={100} step={1} aria-label="Âm lượng video của bạn" value={volume}
            onChange={(event) => onVolume(Number(event.currentTarget.value))}
            className="w-20 accent-[var(--accent,#818cf8)]" />
          {fullscreenAvailable && <button type="button" className={control} onClick={onFullscreen}>
            {fullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
          </button>}
        </div>
      </div>
      <p className="text-xs text-[var(--text-muted)]">Phát, dừng và tua áp dụng cho cả phòng. Âm lượng chỉ thay đổi trên máy bạn.</p>
    </div>
  );
}
