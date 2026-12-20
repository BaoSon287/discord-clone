// @vitest-environment jsdom
import type { WatchSnapshot } from "@discord-clone/shared";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import WatchPlayer from "./WatchPlayer";
import { localEpochMs, WatchTelemetry } from "./watch-telemetry";
import { youtubeApi, type YouTubePlayer } from "./youtube-player";

vi.mock("./youtube-player", async (importOriginal) => ({
  ...await importOriginal<typeof import("./youtube-player")>(),
  youtubeApi: vi.fn()
}));

type Events = ConstructorParameters<Awaited<ReturnType<typeof youtubeApi>>["Player"]>[1]["events"];

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "performance"] });
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(DOMRect.fromRect({ width: 280, height: 200 }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("applies fake-clock corrections only when stable and locks automatic playback while blocked", async () => {
  let events!: Events;
  let position = 0;
  let status = 2;
  const player: YouTubePlayer = {
    cueVideoById: vi.fn(), loadVideoById: vi.fn(), playVideo: vi.fn(), pauseVideo: vi.fn(), seekTo: vi.fn(),
    getCurrentTime: () => position, getDuration: () => 100, getPlayerState: () => status,
    getVideoUrl: () => "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    getIframe: () => document.createElement("iframe"), destroy: vi.fn()
  };
  vi.mocked(youtubeApi).mockResolvedValue({
    Player: class {
      constructor(_target: HTMLElement, options: { events: Events }) {
        events = options.events;
        return player;
      }
    } as unknown as Awaited<ReturnType<typeof youtubeApi>>["Player"]
  });
  const telemetry = new WatchTelemetry();
  telemetry.start("fake-clock", "fake");
  const state: WatchSnapshot = {
    partyId: "party", channelId: "channel", videoId: "M7lc1UVf-VE", positionMs: 10_000,
    isPlaying: false, anchorServerMs: localEpochMs(), serverNowMs: localEpochMs(), revision: 1,
    hostId: null, hostName: null, emptySince: null, lastCommand: null
  };
  const props = { alignment: 0, active: true, clock: { offsetMs: 0, rttMs: 25 }, telemetry, onProgress: vi.fn() };
  const { rerender, unmount } = render(<WatchPlayer snapshot={state} {...props} />);
  await act(async () => {});
  act(() => events.onReady({ target: player }));
  expect(player.cueVideoById).toHaveBeenCalledWith({ videoId: state.videoId, startSeconds: 10 });
  position = 8.499;
  status = 3;
  act(() => events.onStateChange({ target: player, data: 3 }));
  await act(() => vi.advanceTimersByTimeAsync(3_000));
  expect(player.seekTo).not.toHaveBeenCalled();
  status = 2;
  act(() => events.onStateChange({ target: player, data: 2 }));
  await act(() => vi.advanceTimersByTimeAsync(1_500));
  expect(player.seekTo).toHaveBeenCalledExactlyOnceWith(10, true);
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(player.seekTo).toHaveBeenCalledTimes(1);
  position = 10;
  act(() => events.onAutoplayBlocked({ target: player }));
  rerender(<WatchPlayer snapshot={{ ...state, isPlaying: true, revision: 2 }} {...props} alignment={1} />);
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(player.seekTo).toHaveBeenCalledTimes(1);
  expect(player.playVideo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Bấm để phát và đồng bộ" }));
  expect(player.loadVideoById).toHaveBeenCalledOnce();
  act(() => events.onError({ target: player, data: 101 }));
  expect(screen.getByRole("alert").textContent).toContain("không cho phép phát nhúng");
  expect(JSON.parse(telemetry.export("json"))).toEqual(expect.arrayContaining([
    expect.objectContaining({ kind: "playback-sample", buffering: true }),
    expect.objectContaining({ kind: "hard-seek", observedPositionMs: 8499, driftMs: -1501 })
  ]));
  unmount();
  expect(player.destroy).toHaveBeenCalledOnce();
});

it("waits for the actual replacement video and fresh samples, and ignores callbacks from the former iframe", async () => {
  const oldVideoId = "M7lc1UVf-VE";
  const newVideoId = "dQw4w9WgXcQ";
  const players: Array<{ player: YouTubePlayer; events: Events }> = [];
  let observedVideoId = oldVideoId;
  let position = 0;
  vi.mocked(youtubeApi).mockResolvedValue({
    Player: class {
      constructor(_target: HTMLElement, options: { events: Events }) {
        const player: YouTubePlayer = {
          cueVideoById: vi.fn(), loadVideoById: vi.fn(), playVideo: vi.fn(), pauseVideo: vi.fn(), seekTo: vi.fn(),
          getCurrentTime: () => position, getDuration: () => 100, getPlayerState: () => 2,
          getVideoUrl: () => `https://www.youtube.com/watch?v=${observedVideoId}`,
          getIframe: () => document.createElement("iframe"), destroy: vi.fn()
        };
        players.push({ player, events: options.events });
        return player;
      }
    } as unknown as Awaited<ReturnType<typeof youtubeApi>>["Player"]
  });
  const telemetry = new WatchTelemetry();
  telemetry.start("delayed-video", "fake");
  const first: WatchSnapshot = {
    partyId: "party", channelId: "channel", videoId: oldVideoId, positionMs: 0,
    isPlaying: false, anchorServerMs: localEpochMs(), serverNowMs: localEpochMs(), revision: 1,
    hostId: null, hostName: null, emptySince: null, lastCommand: null
  };
  const props = { alignment: 0, active: true, clock: { offsetMs: 0, rttMs: 25 }, telemetry, onProgress: vi.fn() };
  const rows = () => JSON.parse(telemetry.export("json")) as Array<{ kind: string; revision?: number }>;
  const converged = (revision: number) => rows().filter((row) => row.kind === "player-converged" && row.revision === revision);
  const { rerender } = render(<WatchPlayer snapshot={first} {...props} />);
  await act(async () => {});
  act(() => players[0].events.onReady({ target: players[0].player }));
  await act(() => vi.advanceTimersByTimeAsync(1_000));
  expect(converged(1)).toHaveLength(1);

  const next = { ...first, videoId: newVideoId, revision: 2 };
  rerender(<WatchPlayer snapshot={next} {...props} />);
  await act(async () => {});
  act(() => players[1].events.onReady({ target: players[1].player }));
  expect(players[0].player.destroy).toHaveBeenCalledOnce();
  expect(players[1].player.cueVideoById).toHaveBeenCalledWith({ videoId: newVideoId, startSeconds: 0 });
  act(() => {
    players[0].events.onError({ target: players[0].player, data: 101 });
    players[0].events.onAutoplayBlocked({ target: players[0].player });
  });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("button", { name: "Bấm để phát và đồng bộ" })).toBeNull();
  expect(converged(2)).toHaveLength(0);
  expect(rows()).toContainEqual(expect.objectContaining({
    kind: "playback-sample", revision: 2, playerState: "not-ready", observedVideoId: oldVideoId, targetVideoId: newVideoId
  }));

  observedVideoId = newVideoId;
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(converged(2)).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(converged(2)).toEqual([expect.objectContaining({ targetVideoId: newVideoId, observedVideoId: newVideoId, driftMs: 0 })]);

  position = 4;
  rerender(<WatchPlayer snapshot={{ ...next, positionMs: 4_000, revision: 3 }} {...props} />);
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(converged(3)).toHaveLength(0);
  await act(() => vi.advanceTimersByTimeAsync(500));
  expect(converged(3)).toHaveLength(1);

  observedVideoId = "";
  rerender(<WatchPlayer snapshot={{ ...next, revision: 4, isPlaying: true, anchorServerMs: localEpochMs() }} {...props} />);
  expect(players[1].player.loadVideoById).toHaveBeenCalledExactlyOnceWith({ videoId: newVideoId, startSeconds: 0 });
  await act(() => vi.advanceTimersByTimeAsync(2_000));
  expect(players[1].player.loadVideoById).toHaveBeenCalledOnce();
  expect(converged(4)).toHaveLength(0);
});

async function playingRoom() {
  let events!: Events;
  const anchor = localEpochMs();
  let skew = 0;
  const player: YouTubePlayer = {
    cueVideoById: vi.fn(), loadVideoById: vi.fn(), playVideo: vi.fn(), pauseVideo: vi.fn(), seekTo: vi.fn(),
    getCurrentTime: () => (localEpochMs() - anchor + skew) / 1000,
    getDuration: () => 600, getPlayerState: () => 1,
    getVideoUrl: () => "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    getIframe: () => document.createElement("iframe"), destroy: vi.fn()
  };
  vi.mocked(youtubeApi).mockResolvedValue({
    Player: class {
      constructor(_target: HTMLElement, options: { events: Events }) {
        events = options.events;
        return player;
      }
    } as unknown as Awaited<ReturnType<typeof youtubeApi>>["Player"]
  });
  const state: WatchSnapshot = {
    partyId: "party", channelId: "channel", videoId: "M7lc1UVf-VE", positionMs: 0,
    isPlaying: true, anchorServerMs: anchor, serverNowMs: anchor, revision: 1,
    hostId: null, hostName: null, emptySince: null,
    lastCommand: { action: "PLAY", commandId: "play-1", receivedServerMs: anchor, acceptedServerMs: anchor }
  };
  const props = { snapshot: state, alignment: 1, active: true, telemetry: new WatchTelemetry(), onProgress: vi.fn() };
  const { rerender } = render(<WatchPlayer {...props} />);
  await act(async () => {});
  act(() => events.onReady({ target: player }));
  act(() => events.onStateChange({ target: player, data: 1 }));
  const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  await advance(8_000);
  return { player, props, advance, rerender, events, drift: (ms: number) => { skew = ms; } };
}

it("keeps the running timeline across a delayed resume and heartbeats without a fresh clock", async () => {
  const { player, props, advance, rerender } = await playingRoom();
  const sent = localEpochMs();
  rerender(<WatchPlayer {...props} active={false} />);
  await advance(3_700);
  const resume = { ...props, alignment: 2, snapshot: { ...props.snapshot, serverNowMs: sent } };
  rerender(<WatchPlayer {...resume} />);
  await advance(3_000);
  rerender(<WatchPlayer {...resume} snapshot={{ ...resume.snapshot, serverNowMs: sent + 3_000 }} />);
  await advance(2_000);
  rerender(<WatchPlayer {...resume} clock={{ offsetMs: 0, rttMs: 5 }} />);
  expect(player.seekTo).not.toHaveBeenCalled();
  expect(player.loadVideoById).toHaveBeenCalledTimes(1);
  expect(player.pauseVideo).not.toHaveBeenCalled();
  expect(player.playVideo).not.toHaveBeenCalled();
});

it("does not scrub a healthy player on sync, a host handover or a duplicate SEEK snapshot", async () => {
  const { player, props, rerender, advance } = await playingRoom();
  const sync = { ...props, alignment: 2, snapshot: { ...props.snapshot, serverNowMs: localEpochMs() } };
  rerender(<WatchPlayer {...sync} />);
  expect(player.seekTo).not.toHaveBeenCalled();
  const seek: WatchSnapshot = { ...sync.snapshot, revision: 2, anchorServerMs: localEpochMs(), positionMs: 60_000,
    lastCommand: { ...sync.snapshot.lastCommand!, commandId: "seek-2", action: "SEEK" } };
  rerender(<WatchPlayer {...sync} snapshot={seek} />);
  expect(player.seekTo).toHaveBeenCalledExactlyOnceWith(60, true);
  await advance(200);
  rerender(<WatchPlayer {...sync} alignment={3} snapshot={{ ...seek, hostId: "new", revision: 3 }} />);
  expect(player.seekTo).toHaveBeenCalledTimes(1);
});

it("requires persistent same-direction drift on timer samples, never on one outlier or a render", async () => {
  const { player, props, drift, rerender, advance, events } = await playingRoom();
  drift(2_000);
  rerender(<WatchPlayer {...props} snapshot={{ ...props.snapshot, serverNowMs: localEpochMs() }} />);
  await advance(500);
  drift(-2_000);
  await advance(500);
  act(() => events.onStateChange({ target: player, data: 3 }));
  await advance(2_000);
  act(() => events.onStateChange({ target: player, data: 1 }));
  await advance(500);
  expect(player.seekTo).not.toHaveBeenCalled();
  await advance(500);
  expect(player.seekTo).not.toHaveBeenCalled();
  await advance(500);
  expect(player.seekTo).toHaveBeenCalledExactlyOnceWith(12.5, true);
});

it("coalesces pause while the iframe is still playing and honors a rapid PLAY before its callback", async () => {
  const { player, props, rerender, events, advance } = await playingRoom();
  const paused: WatchSnapshot = { ...props.snapshot, isPlaying: false, revision: 2, positionMs: 8_000,
    lastCommand: { ...props.snapshot.lastCommand!, commandId: "pause", action: "PAUSE" } };
  act(() => events.onStateChange({ target: player, data: 3 }));
  rerender(<WatchPlayer {...props} snapshot={paused} />);
  expect(player.pauseVideo).not.toHaveBeenCalled();
  act(() => events.onStateChange({ target: player, data: 1 }));
  rerender(<WatchPlayer {...props} snapshot={{ ...paused }} />);
  rerender(<WatchPlayer {...props} snapshot={{ ...paused, serverNowMs: localEpochMs() }} />);
  expect(player.pauseVideo).toHaveBeenCalledOnce();
  rerender(<WatchPlayer {...props} snapshot={{ ...props.snapshot, revision: 3 }} />);
  expect(player.playVideo).toHaveBeenCalledOnce();
  await advance(2_000);
  expect(player.pauseVideo).toHaveBeenCalledOnce();
  expect(player.seekTo).not.toHaveBeenCalled();
});

it("leaves five simulated minutes of in-sync playback alone across heartbeats and a wall-clock jump", async () => {
  const { player, props, rerender, advance, drift } = await playingRoom();
  for (let i = 0; i < 100; i++) {
    if (i === 30) vi.spyOn(Date, "now").mockReturnValue(Date.now() - 60_000);
    drift(i % 2 === 0 ? 300 : -300);
    await advance(3_000);
    rerender(<WatchPlayer {...props} snapshot={{ ...props.snapshot, serverNowMs: localEpochMs() - 400 }} />);
  }
  expect(player.loadVideoById).toHaveBeenCalledTimes(1);
  expect(player.seekTo).not.toHaveBeenCalled();
  expect(player.pauseVideo).not.toHaveBeenCalled();
  expect(player.playVideo).not.toHaveBeenCalled();
  expect(player.destroy).not.toHaveBeenCalled();
});

it("configures the production shared controls and volume without issuing playback corrections", async () => {
  let events!: Events;
  let playerVars: Record<string, unknown> = {};
  const player: YouTubePlayer = {
    cueVideoById: vi.fn(), loadVideoById: vi.fn(), playVideo: vi.fn(), pauseVideo: vi.fn(), seekTo: vi.fn(),
    getCurrentTime: () => 10, getDuration: () => 100, getPlayerState: () => 2,
    getVideoUrl: () => "https://www.youtube.com/watch?v=M7lc1UVf-VE",
    getIframe: () => document.createElement("iframe"), destroy: vi.fn(), setVolume: vi.fn()
  };
  vi.mocked(youtubeApi).mockResolvedValue({
    Player: class {
      constructor(_target: HTMLElement, options: { events: Events; playerVars: Record<string, unknown> }) {
        events = options.events;
        playerVars = options.playerVars;
        return player;
      }
    } as unknown as Awaited<ReturnType<typeof youtubeApi>>["Player"]
  });
  const snapshot: WatchSnapshot = {
    partyId: "party", channelId: "channel", videoId: "M7lc1UVf-VE", positionMs: 10_000,
    isPlaying: false, anchorServerMs: localEpochMs(), serverNowMs: localEpochMs(), revision: 1,
    hostId: null, hostName: null, emptySince: null, lastCommand: null
  };
  const props = { snapshot, active: true, alignment: 0, telemetry: new WatchTelemetry(), onProgress: vi.fn() };
  const { rerender } = render(<WatchPlayer {...props} sharedControls volume={60} />);
  await act(async () => {});
  expect(playerVars).toMatchObject({ controls: 0, disablekb: 1, playsinline: 1 });
  act(() => events.onReady({ target: player }));
  expect(player.setVolume).toHaveBeenCalledExactlyOnceWith(60);
  rerender(<WatchPlayer {...props} sharedControls volume={25} />);
  expect(player.setVolume).toHaveBeenLastCalledWith(25);
  expect(player.seekTo).not.toHaveBeenCalled();
  expect(player.cueVideoById).toHaveBeenCalledOnce();
  expect(player.playVideo).not.toHaveBeenCalled();
});
