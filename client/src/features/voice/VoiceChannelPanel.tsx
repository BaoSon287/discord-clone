import type { Track } from "livekit-client";
import { useEffect, useRef } from "react";
import WatchPartyPanel from "../watch/WatchPartyPanel";
import { useVoiceRoom } from "./useVoiceRoom";

function VoiceTrack({ track, video = false, local = false }: { track: Track; video?: boolean; local?: boolean }) {
  const media = useRef<HTMLMediaElement | null>(null);
  useEffect(() => {
    const element = media.current;
    if (!element) return;
    track.attach(element);
    return () => { track.detach(element); };
  }, [track]);
  return video
    ? <video ref={(element) => { media.current = element; }} autoPlay playsInline muted={local} className="aspect-video w-full rounded bg-black object-cover" />
    : <audio ref={(element) => { media.current = element; }} autoPlay />;
}

const connectionLabel = {
  connecting: "Đang kết nối…",
  connected: "Đã kết nối",
  reconnecting: "Đang kết nối lại…",
  disconnected: "Đã ngắt kết nối",
  error: "Lỗi kết nối"
};

export default function VoiceChannelPanel({ serverId, channelId, token }: { serverId: string; channelId: string; token: string }) {
  const voice = useVoiceRoom(token, serverId, channelId);
  const local = voice.people.find((person) => person.local);
  const connected = voice.phase === "connected";
  const ended = voice.phase === "error" || voice.phase === "disconnected";
  const button = "rounded bg-[#404249] px-3 py-2 hover:bg-[#4e5058] disabled:opacity-50";
  return (
    <section aria-label="Kênh thoại" className="flex flex-1 flex-col gap-4 p-5">
      <p role="status">{connectionLabel[voice.phase]}</p>
      {voice.notice && <p role="alert" className="text-amber-200">{voice.notice}</p>}
      <div className="flex flex-wrap gap-2">
        {ended ? <button className={button} onClick={voice.retry}>Tham gia lại</button> : <>
          <button className={button} aria-pressed={!!local?.microphone} disabled={!connected || voice.busy}
            onClick={() => void voice.toggle("microphone")}>{local?.microphone ? "Tắt microphone" : "Bật microphone"}</button>
          <button className={button} aria-pressed={!!local?.camera} disabled={!connected || voice.busy}
            onClick={() => void voice.toggle("camera")}>{local?.camera ? "Tắt camera" : "Bật camera"}</button>
          <button className={button} onClick={voice.leave}>Rời phòng</button>
        </>}
        {connected && voice.audioBlocked && <button className={button} onClick={voice.startAudio}>Cho phép phát âm thanh</button>}
      </div>
      <h2 className="font-semibold">Người tham gia ({voice.people.length})</h2>
      <ul className="grid gap-3 sm:grid-cols-2">
        {voice.people.map((person) => <li key={person.id} className="rounded bg-[#2b2d31] p-3">
          {person.camera && <VoiceTrack track={person.camera} video local={person.local} />}
          {person.audio.map((track) => <VoiceTrack key={track.sid} track={track} />)}
          <span>{person.local ? "Bạn" : person.name || "Thành viên"}</span>
          <span className="ml-2 text-sm text-[#b5bac1]">{person.microphone ? "Mic bật" : "Mic tắt"}</span>
        </li>)}
      </ul>
      {voice.watchSessionId && <WatchPartyPanel key={voice.watchSessionId} token={token} voiceReady={connected}
        target={{ serverId, channelId, voiceSessionId: voice.watchSessionId }} />}
    </section>
  );
}
