import { WATCH_DRIFT_MS } from "@discord-clone/shared";

export type PlayerPosition = { videoId: string; startSeconds: number };
export type YouTubePlayer = {
  cueVideoById: (position: PlayerPosition) => void;
  loadVideoById: (position: PlayerPosition) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  setVolume?: (volume: number) => void;
  getPlayerState: () => number;
  getVideoUrl: () => string;
  getIframe: () => HTMLIFrameElement;
  destroy: () => void;
};
type PlayerEvent = { target: YouTubePlayer };
type YouTubeApi = {
  Player: new (target: HTMLElement, options: {
    videoId: string;
    width: string;
    height: string;
    playerVars: { origin: string; playsinline: number; controls?: number; disablekb?: number };
    events: {
      onReady: (event: PlayerEvent) => void;
      onStateChange: (event: PlayerEvent & { data: number }) => void;
      onAutoplayBlocked: (event: PlayerEvent) => void;
      onError: (event: PlayerEvent & { data: number }) => void;
    };
  }) => YouTubePlayer;
};
type YouTubeWindow = Window & { YT?: YouTubeApi; onYouTubeIframeAPIReady?: () => void };
let loading: Promise<YouTubeApi> | undefined;

export function youtubeApi(): Promise<YouTubeApi> {
  const browser = window as YouTubeWindow;
  if (browser.YT?.Player) return Promise.resolve(browser.YT);
  if (loading) return loading;

  loading = new Promise<YouTubeApi>((resolve, reject) => {
    const script = document.createElement("script");
    const previous = browser.onYouTubeIframeAPIReady;
    const timer = setTimeout(fail, 10_000);
    function cleanup() {
      clearTimeout(timer);
      script.onerror = null;
      if (browser.onYouTubeIframeAPIReady === ready) browser.onYouTubeIframeAPIReady = previous;
    }
    function fail() {
      cleanup();
      script.remove();
      reject(new Error("Không tải được trình phát YouTube."));
    }
    function ready() {
      if (!browser.YT?.Player) { fail(); return; }
      cleanup();
      resolve(browser.YT);
      previous?.();
    }
    browser.onYouTubeIframeAPIReady = ready;
    script.src = "https://www.youtube.com/iframe_api";
    script.async = true;
    script.onerror = fail;
    document.head.append(script);
  }).catch((error: unknown) => {
    loading = undefined;
    throw error;
  });
  return loading;
}

export function youtubeVideoId(value: string) {
  const raw = value.trim();
  if (/^[A-Za-z0-9_-]{11}$/.test(raw)) return raw;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined;
    const segments = url.pathname.split("/").filter(Boolean);
    let id: string | null | undefined;
    if (url.hostname === "youtu.be" && segments.length === 1) id = segments[0];
    if (["youtube.com", "www.youtube.com", "m.youtube.com"].includes(url.hostname)) {
      if (url.pathname === "/watch") id = url.searchParams.get("v");
      else if (segments.length === 2 && (segments[0] === "embed" || segments[0] === "shorts")) id = segments[1];
    }
    return id && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : undefined;
  } catch {
    return undefined;
  }
}

export function shouldCorrectPlayback(driftMs: number, playerState: number, now: number, lastSeek: number) {
  return Number.isFinite(driftMs) && Math.abs(driftMs) > WATCH_DRIFT_MS &&
    (playerState === 1 || playerState === 2) && now - lastSeek >= 1_500;
}
