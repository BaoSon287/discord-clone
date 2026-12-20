import { createPortal } from "react-dom";
import type { Track } from "livekit-client";
import { useEffect, useRef } from "react";
import { Avatar } from "../../components/AppShell";
import { Icon } from "../../components/Icons";
import WatchPartyPanel from "../watch/WatchPartyPanel";
import { useVoiceRoom } from "./useVoiceRoom";

function VoiceTrack({ track, video = false, local = false, deaf = false }: { track: Track; video?: boolean; local?: boolean; deaf?: boolean }) {
  const media = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return video
    ? <video ref={(element) => { media.current = element; }} autoPlay playsInline muted={local} className="h-full w-full bg-black object-cover" />
    : <audio muted={deaf} ref={(element) => { media.current = element; }} autoPlay />;
}

const connectionLabel = {
  connecting: "Đang kết nối…",
  connected: "Đã kết nối",
  reconnecting: "Đang kết nối lại…",
  disconnected: "Đã ngắt kết nối",
  error: "Lỗi kết nối"
};

export default function VoiceChannelPanel({ serverId, channelId, token, micSlot, rosterSlot, deaf }: {
  serverId: string; channelId: string; token: string; micSlot?: HTMLElement | null; rosterSlot?: HTMLElement | null; deaf?: boolean;
}) {
  const voice = useVoiceRoom(token, serverId, channelId);
  const local = voice.people.find((person) => person.local);
  const connected = voice.phase === "connected";
  const ended = voice.phase === "error" || voice.phase === "disconnected";
  const watchPanel = voice.watchSessionId ? <WatchPartyPanel key={voice.watchSessionId} token={token} voiceReady={connected}
    target={{ serverId, channelId, voiceSessionId: voice.watchSessionId }} /> : null;
  return (
    <section aria-label="Kênh thoại" className="voice-room flex min-h-full flex-1 flex-col bg-[#101116]">
      {rosterSlot && voice.people.length > 0 && createPortal(
        <ul className="voice-roster" aria-label="Người trong kênh thoại">
          {voice.people.map((person) => {
            const name = person.name || (person.local ? "Bạn" : "Thành viên");
            return <li key={person.id}>
              <Avatar name={name} size="sm" />
              <span className="mr-auto truncate">{name}</span>
              {person.camera && <Icon name="camera" size={15} />}
              {!person.microphone && <Icon name="micOff" size={15} />}
            </li>;
          })}
        </ul>, rosterSlot)}
      {micSlot && createPortal(
        <button type="button" disabled={!connected || voice.busy} className={`icon-button ${local?.microphone ? "" : "muted"}`}
          title={local?.microphone ? "Tắt mic" : "Bật mic"} aria-label={local?.microphone ? "Tắt mic" : "Bật mic"}
          onClick={() => void voice.toggle("microphone")}><Icon name={local?.microphone ? "mic" : "micOff"} /></button>,
        micSlot)}
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p role="status" className={`text-sm font-semibold ${connected ? "text-[var(--positive)]" : "text-[var(--text-muted)]"}`}>
              {connectionLabel[voice.phase]}
            </p>
            <p className="mt-1 text-xs text-[var(--text-muted)]">{voice.people.length} người trong kênh thoại</p>
          </div>
          {connected && voice.audioBlocked && <button className="secondary-button" onClick={voice.startAudio}>Cho phép phát âm thanh</button>}
        </div>
        {voice.notice && <p role="alert" className="status-banner mb-4 border-amber-400/30 text-amber-200">{voice.notice}</p>}

        {import.meta.env.PROD && watchPanel}
        <ul className={`voice-grid grid flex-1 shrink-0 auto-rows-fr gap-2 ${voice.people.length > 1 ? "sm:grid-cols-2" : ""} ${voice.people.length > 2 ? "2xl:grid-cols-3" : ""}`}>
          {voice.people.map((person) => <li key={person.id}
            className="voice-tile relative flex min-h-44 min-w-0 items-center justify-center overflow-hidden rounded-lg border border-white/5 bg-[#25262d]">
            {person.camera ? <VoiceTrack track={person.camera} video local={person.local} />
              : <Avatar name={person.name || (person.local ? "Bạn" : "Thành viên")} size="lg" />}
            {person.audio.map((track) => <VoiceTrack key={track.sid} track={track} deaf={deaf} />)}
            <span className="absolute bottom-3 left-3 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-md bg-black/65 px-2 py-1 text-sm font-semibold text-white">
              {!person.microphone && <Icon name="micOff" size={15} className="text-red-400" />}
              <span className="truncate">{person.local ? "Bạn" : person.name || "Thành viên"}</span>
              <span className="sr-only">{person.microphone ? "Mic bật" : "Mic tắt"}</span>
            </span>
          </li>)}
          {voice.people.length === 0 && <li className="col-span-full flex items-center justify-center text-sm text-[var(--text-muted)]">
            Đang chờ người tham gia…
          </li>}
        </ul>

        {!import.meta.env.PROD && watchPanel}
      </div>

      <div className="voice-dock sticky bottom-0 flex min-h-20 shrink-0 items-center justify-center gap-3 border-t border-white/5 bg-[#15161b]/95 px-3 backdrop-blur">
        {ended ? <button className="primary-button" onClick={voice.retry}>Tham gia lại</button> : <>
          <button className={`flex h-11 w-11 items-center justify-center rounded-full ${local?.microphone ? "bg-[#2f3138] text-white" : "bg-white text-[#202127]"}`}
            aria-pressed={!!local?.microphone} disabled={!connected || voice.busy}
            aria-label={local?.microphone ? "Tắt microphone" : "Bật microphone"} title={local?.microphone ? "Tắt microphone" : "Bật microphone"}
            onClick={() => void voice.toggle("microphone")}><Icon name={local?.microphone ? "mic" : "micOff"} />{import.meta.env.PROD && <span>{local?.microphone ? "Tắt mic" : "Bật mic"}</span>}</button>
          <button className={`flex h-11 w-11 items-center justify-center rounded-full ${local?.camera ? "bg-[#2f3138] text-white" : "bg-white text-[#202127]"}`}
            aria-pressed={!!local?.camera} disabled={!connected || voice.busy}
            aria-label={local?.camera ? "Tắt camera" : "Bật camera"} title={local?.camera ? "Tắt camera" : "Bật camera"}
            onClick={() => void voice.toggle("camera")}><Icon name={local?.camera ? "camera" : "cameraOff"} />{import.meta.env.PROD && <span>{local?.camera ? "Tắt camera" : "Bật camera"}</span>}</button>
          <button className="flex h-11 w-14 items-center justify-center rounded-2xl bg-[var(--danger)] text-white hover:bg-red-500"
            aria-label="Rời phòng" title="Rời phòng" onClick={voice.leave}><Icon name="phoneOff" />{import.meta.env.PROD && <span>Rời phòng</span>}</button>
        </>}
      </div>
    </section>
  );
}
