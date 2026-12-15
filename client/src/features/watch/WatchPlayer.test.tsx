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
