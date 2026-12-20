// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import WatchPartyPanel from "./WatchPartyPanel";

const watch = vi.hoisted(() => ({
  ready: true,
  snapshot: {
    partyId: "party", videoId: "M7lc1UVf-VE", revision: 1, hostId: "host", hostName: "Host",
    isPlaying: true, positionMs: 0, anchorServerMs: 0, serverNowMs: 0,
    playedBy: { userId: "member", username: "Member_A" } as { userId: string; username: string } | null
  }
}));
vi.mock("./useWatchParty", () => ({ useWatchParty: () => watch }));
vi.mock("./WatchPlayer", () => ({ default: () => null }));

const panel = (sub: string) => <WatchPartyPanel token={`test.${btoa(JSON.stringify({ sub }))}.fixture`}
  target={{ channelId: "channel", serverId: "server", voiceSessionId: "voice" }} voiceReady />;

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  watch.ready = true;
  watch.snapshot.isPlaying = true;
  watch.snapshot.playedBy = { userId: "member", username: "Member_A" };
});

it("shows the accepted player, not necessarily the host, and labels the viewer by ID", () => {
  vi.stubEnv("PROD", true);
  const { rerender } = render(panel("host"));
  expect(screen.getByText("Đang phát chung · Phát bởi Member_A").getAttribute("role")).toBe("status");
  rerender(panel("member"));
  expect(screen.getByText("Đang phát chung · Phát bởi bạn")).toBeTruthy();
  watch.ready = false;
  rerender(panel("member"));
  expect(screen.queryByText(/Phát bởi/)).toBeNull();
  watch.ready = true;
  watch.snapshot.isPlaying = false;
  rerender(panel("member"));
  expect(screen.getByText("Đang tạm dừng")).toBeTruthy();
  expect(screen.queryByText(/Phát bởi/)).toBeNull();
  watch.snapshot.playedBy = { userId: "host", username: "Host" };
  watch.snapshot.isPlaying = true;
  rerender(panel("member"));
  expect(screen.getByText("Đang phát chung · Phát bởi Host")).toBeTruthy();
  watch.snapshot.playedBy = null;
  rerender(panel("member"));
  expect(screen.getByText("Đang phát chung")).toBeTruthy();
});

it("keeps attribution out of the development benchmark panel", () => {
  vi.stubEnv("PROD", false);
  render(panel("host"));
  expect(screen.getByRole("button", { name: "Phát chung" })).toBeTruthy();
  expect(screen.queryByText(/Phát bởi/)).toBeNull();
});
