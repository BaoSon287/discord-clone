import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { Icon } from "../../components/Icons";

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

const control = "inline-flex min-h-11 shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-3 text-sm font-medium text-[var(--text)] transition-colors hover:bg-[var(--surface-higher)] disabled:opacity-40";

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
    <div className="min-w-0 rounded-xl border border-[var(--line)] bg-[var(--surface-lowest)] p-3 sm:p-4">
      <div className="flex items-center justify-between gap-3 text-sm font-medium tabular-nums">
        <span className="text-[var(--text-strong)]">{timeLabel(displayed)} <span className="font-normal text-[var(--text-muted)]">/ {validDuration ? timeLabel(durationSeconds) : "–:–"}</span></span>
        {busy && <span className="text-xs text-[var(--text-muted)]" role="status">Đang áp dụng…</span>}
      </div>
      <div className="flex items-center">
        <input aria-label="Thanh tua chung" aria-valuetext={`${timeLabel(displayed)} / ${timeLabel(durationSeconds)}`}
          className="h-11 min-w-0 flex-1 cursor-pointer accent-[var(--link,#a5adff)] disabled:cursor-not-allowed disabled:opacity-40"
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
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
        <div className="flex flex-wrap items-center justify-center gap-1.5 max-sm:w-full">
        <button type="button" className={control} aria-label="Lùi 10 giây" title="Lùi 10 giây" disabled={!canSeek}
          onClick={() => send(currentSeconds - 10)}><Icon name="back" size={16} /> <span>10s</span></button>
        <button type="button" className="primary-button inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-semibold disabled:opacity-40 sm:flex-none"
          disabled={!ready || busy} onClick={() => { setRequested(null); onTogglePlayback(); }}>
          <span className="text-base leading-none" aria-hidden="true">{playing ? "Ⅱ" : "▶"}</span>{playing ? "Tạm dừng chung" : "Phát chung"}
        </button>
        <button type="button" className={control} aria-label="Tiến 10 giây" title="Tiến 10 giây" disabled={!canSeek}
          onClick={() => send(currentSeconds + 10)}><span>10s</span> <Icon name="forward" size={16} /></button>
        </div>
        <div className="flex min-w-0 flex-wrap items-center gap-2 max-sm:w-full">
          <button type="button" className={control} aria-label={volume === 0 ? "Bật âm thanh video" : "Tắt âm thanh video"}
            onClick={() => {
              if (volume > 0) { previousVolume.current = volume; onVolume(0); }
              else onVolume(previousVolume.current || 100);
            }}><Icon name={volume === 0 ? "muted" : "volume"} size={18} /><span className="sr-only">{volume === 0 ? "Bật tiếng" : "Tắt tiếng"}</span></button>
          <label className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none" title="Âm lượng video chỉ thay đổi trên máy bạn">
            <span className="sr-only">Âm lượng video của bạn</span>
            <input type="range" min={0} max={100} step={1} aria-label="Âm lượng video của bạn" value={volume}
              onChange={(event) => onVolume(Number(event.currentTarget.value))}
              className="h-11 w-full min-w-12 accent-[var(--link,#a5adff)] sm:w-24" />
            <span className="w-9 shrink-0 text-right text-xs tabular-nums text-[var(--text-muted)]">{volume}%</span>
          </label>
          {fullscreenAvailable && <button type="button" className={control} onClick={onFullscreen}>
            {fullscreen ? "Thoát toàn màn hình" : "Toàn màn hình"}
          </button>}
        </div>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[var(--text-muted)]">Phát, dừng và tua cho cả phòng · Âm lượng chỉ trên máy bạn.</p>
    </div>
  );
}
