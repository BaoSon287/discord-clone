// @vitest-environment jsdom
import type { WatchAck, WatchSnapshot } from "@discord-clone/shared";
import { act, renderHook } from "@testing-library/react";
import { io } from "socket.io-client";
import { expect, it, vi } from "vitest";
import { useWatchParty } from "./useWatchParty";
import { WatchTelemetry } from "./watch-telemetry";

vi.mock("socket.io-client");

it("applies reconnect and heartbeat snapshots without replaying stale ACKs or broadcasts", () => {
  const listeners = new Map<string, (data?: unknown) => void>();
  const deliver = (event: string, data?: unknown) => listeners.get(event)?.(data);
  const socket = {
    connected: false,
    on: (event: string, listener: (data?: unknown) => void) => listeners.set(event, listener),
    emit: vi.fn(),
    timeout: () => socket,
    get volatile() { return socket; },
    connect: () => { socket.connected = true; deliver("connect"); },
    disconnect: () => { socket.connected = false; deliver("disconnect"); },
    removeAllListeners: () => listeners.clear()
  };
  vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
  const telemetry = new WatchTelemetry();
  const route = { serverId: "server", channelId: "channel", voiceSessionId: "voice" };
  const first: WatchSnapshot = {
    partyId: "party-a", channelId: route.channelId, videoId: "M7lc1UVf-VE", positionMs: 0,
    isPlaying: false, anchorServerMs: 0, serverNowMs: 0, revision: 0, hostId: null, hostName: null,
    emptySince: null, lastCommand: null
  };
  const { result, unmount } = renderHook(() => useWatchParty("fixture-token", route, true, telemetry));
  const findEmit = (event: string) => socket.emit.mock.calls.findLast(([name]) => name === event);
  const ack = (event: string, reply: WatchAck<WatchSnapshot | null>) => findEmit(event)?.at(-1)(null, reply);
  const serverMs = performance.timeOrigin + performance.now() + 300;
  act(() => findEmit("watch:clock")?.at(-1)(null, {
    ok: true, data: { receivedServerMs: serverMs, sentServerMs: serverMs }
  }));
  const calibrated = result.current.clock;
  expect(calibrated).toBeDefined();
  expect(findEmit("watch:join")).toBeUndefined();
  act(() => result.current.join(first.videoId));
  act(() => ack("watch:join", { ok: true, data: first }));
  expect(result.current.snapshot?.revision).toBe(0);

  act(() => result.current.command({ action: "PLAY" }));
  const revisionTwo = { ...first, revision: 2, positionMs: 2000, serverNowMs: 16 };
  act(() => deliver("watch:state", revisionTwo));
  act(() => ack("watch:command", { ok: true, data: { ...first, revision: 1, isPlaying: true } }));
  act(() => deliver("watch:state", { ...first, partyId: "old-party", revision: 100 }));
  expect(result.current.snapshot).toEqual(revisionTwo);

  const revisionThree = { ...revisionTwo, revision: 3 };
  act(() => deliver("watch:heartbeat", revisionThree));
  expect(result.current.snapshot).toEqual(revisionThree);
  act(() => socket.disconnect());
  expect(result.current.ready).toBe(false);
  act(() => socket.connect());
  // The resume ACK may arrive seconds late, before the first successful clock exchange.
  expect(result.current.clock).toEqual(calibrated);
  expect(findEmit("watch:join")?.[1]).toMatchObject({ resumePartyId: first.partyId });
  const revisionFour = { ...revisionThree, revision: 4 };
  act(() => ack("watch:join", { ok: true, data: revisionFour }));
  expect(result.current.snapshot).toEqual(revisionFour);
  expect(result.current.ready).toBe(true);
  act(() => deliver("watch:ended", { partyId: "old-party" }));
  expect(result.current.snapshot).toEqual(revisionFour);
  act(() => deliver("watch:ended", { partyId: first.partyId }));
  expect(result.current.snapshot).toBeNull();
  expect(result.current.notice).toContain("đã kết thúc");
  unmount();
});
