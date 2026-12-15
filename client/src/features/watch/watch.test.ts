import { watchPositionAt } from "@discord-clone/shared";
import { describe, expect, it, vi } from "vitest";
import { clockSample } from "./useWatchParty";
import { shouldCorrectPlayback, youtubeVideoId } from "./youtube-player";
import { WatchTelemetry } from "./watch-telemetry";

describe("Watch Party player synchronization", () => {
  it("applies elapsed server time only while playing", () => {
    const snapshot = { isPlaying: true, positionMs: 2_000, anchorServerMs: 10_000 };
    expect(watchPositionAt(snapshot, 10_700)).toBe(2_700);
    expect(watchPositionAt(snapshot, 9_500)).toBe(2_000);
    expect(watchPositionAt({ ...snapshot, isPlaying: false }, 15_000)).toBe(2_000);
  });

  it("corrects drift only above 1500 ms on a stable playing or paused player after cooldown", () => {
    expect(shouldCorrectPlayback(1_500, 1, 1_500, 0)).toBe(false);
    expect(shouldCorrectPlayback(-1_501, 2, 1_501, 0)).toBe(true);
    expect(shouldCorrectPlayback(2_500, 3, 1_500, 0)).toBe(false);
    expect(shouldCorrectPlayback(2_500, 5, 1_500, 0)).toBe(false);
    expect(shouldCorrectPlayback(2_500, 1, 1_499, 0)).toBe(false);
  });

  it("estimates offset and removes server processing time from the RTT", () => {
    expect(clockSample(1_000, { receivedServerMs: 1_160, sentServerMs: 1_180 }, 1_140)).toEqual({ offsetMs: 100, rttMs: 120 });
  });

  it("extracts a video ID only from supported YouTube links", () => {
    expect(youtubeVideoId("https://www.youtube.com/watch?v=M7lc1UVf-VE")).toBe("M7lc1UVf-VE");
    expect(youtubeVideoId("https://youtu.be/M7lc1UVf-VE?t=2")).toBe("M7lc1UVf-VE");
    expect(youtubeVideoId("https://www.youtube.com.evil.test/watch?v=M7lc1UVf-VE")).toBeUndefined();
    expect(youtubeVideoId("http://youtu.be/M7lc1UVf-VE")).toBeUndefined();
  });

  it("exports the opted-in run under a pseudonym in JSON and CSV", () => {
    const recorder = new WatchTelemetry();
    recorder.record({ kind: "ignored" });
    recorder.start("pilot-1", "simulated");
    recorder.record({ kind: "command-ack", revision: 1, ackLatencyMs: 28 });
    recorder.stop();
    recorder.record({ kind: "ignored" });
    const output = recorder.export("json");
    expect(JSON.parse(output)).toMatchObject([
      { runId: "pilot-1", clientId: expect.any(String), source: "simulated", kind: "command-ack", revision: 1, ackLatencyMs: 28 },
      { kind: "run-summary", source: "simulated", dropped: 0, playbackSampleMs: 500 }
    ]);
    expect(recorder.export("csv")).toContain('"pilot-1"');
    expect(output).not.toContain("ignored");
  });

  it("exports source, gap reasons and durations without leaking fields outside the telemetry schema", () => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout"] });
    try {
      const recorder = new WatchTelemetry();
      recorder.start("lab-a", "fake");
      const context = { partyId: "party", revision: 4 };
      recorder.tick(context);
      recorder.gap("disconnected", true, context);
      recorder.record(Object.assign({ kind: "player-error" }, { jwt: "synthetic-jwt", email: "synthetic@example.test" }));
      vi.advanceTimersByTime(2_000);
      recorder.tick(context);
      recorder.gap("disconnected", false);
      recorder.gap("buffering", true, context);
      vi.advanceTimersByTime(200);
      recorder.stop("unmount");
      const text = recorder.export("json");
      const csv = recorder.export("csv");
      expect(JSON.parse(text)).toEqual(expect.arrayContaining([
        expect.objectContaining({ kind: "gap-start", reason: "disconnected", partyId: "party", revision: 4 }),
        expect.objectContaining({ kind: "gap-end", reason: "disconnected", gapDurationMs: 2_000 }),
        expect.objectContaining({ kind: "gap-start", reason: "tab-suspension", clientMonotonicMs: 500 }),
        expect.objectContaining({ kind: "gap-end", reason: "tab-suspension", gapDurationMs: 1_500 }),
        expect.objectContaining({ kind: "gap-end", reason: "buffering", gapDurationMs: 200 }),
        expect.objectContaining({ kind: "gap-start", reason: "unmount" }),
        expect.objectContaining({ kind: "run-summary", source: "fake", endReason: "unmount" })
      ]));
      expect(csv.split("\r\n")[0]).toContain("runId,clientId,source,clientMonotonicMs");
      for (const data of [text, csv]) expect(data).not.toMatch(/synthetic-jwt|synthetic@example/);
      expect(recorder.hasRun).toBe(true);
      expect(recorder.isRecording).toBe(false);
    } finally { vi.useRealTimers(); }
  });
});
