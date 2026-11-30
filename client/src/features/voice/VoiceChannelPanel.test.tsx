// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { DisconnectReason, RoomEvent, Track } from "livekit-client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import VoiceChannelPanel from "./VoiceChannelPanel";
import { joinVoice, leaveVoice } from "./voice.api";

const sdk = vi.hoisted(() => ({ createRoom: vi.fn() }));
vi.mock("livekit-client", async (importOriginal) => ({
  ...await importOriginal<typeof import("livekit-client")>(),
  Room: class { constructor() { return sdk.createRoom(); } }
}));
vi.mock("./voice.api");

const ticket = { sessionId: "session-a", url: "ws://localhost:7880", token: "fixture", expiresAt: new Date().toISOString() };
const panel = (id = "a") => <VoiceChannelPanel key={id} serverId="server" channelId={id} token="auth" />;

function roomStub() {
  const listeners = new Map<string, (reason?: DisconnectReason) => void>();
  const local = {
    identity: "me", name: "Me", isMicrophoneEnabled: false, camera: false,
    get isCameraEnabled() { return this.camera; },
    getTrackPublication: vi.fn((source) => source === Track.Source.Camera && local.camera ? { track: {
      attach: vi.fn(), detach: vi.fn()
    } } : undefined),
    setMicrophoneEnabled: vi.fn(async (enabled: boolean) => { local.isMicrophoneEnabled = enabled; }),
    setCameraEnabled: vi.fn(async (enabled: boolean) => { local.camera = enabled; })
  };
  const remote = { identity: "peer", name: "Bạn thử", isMicrophoneEnabled: false, audioTrackPublications: new Map(), getTrackPublication: () => undefined };
  const room = {
    localParticipant: local, remoteParticipants: new Map([["peer", remote]]), canPlaybackAudio: true,
    connect: vi.fn(async () => undefined), disconnect: vi.fn(async () => undefined),
    on: vi.fn((event: string, listener: (reason?: DisconnectReason) => void) => { listeners.set(event, listener); return room; }),
    removeAllListeners: vi.fn(() => listeners.clear()),
    emit: (event: string, reason?: DisconnectReason) => listeners.get(event)?.(reason)
  };
  return room;
}

let room: ReturnType<typeof roomStub>;

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  room = roomStub();
  sdk.createRoom.mockImplementation(() => room);
  vi.mocked(joinVoice).mockResolvedValue(ticket);
  vi.mocked(leaveVoice).mockResolvedValue({ ok: true });
});
afterEach(async () => {
  cleanup();
  await act(async () => {});
});

it("shows participants and toggles camera and microphone, then releases the room on leave", async () => {
  render(panel());
  expect(await screen.findByText("Bạn thử")).toBeTruthy();
  expect(room.localParticipant.setCameraEnabled).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Tắt microphone" }));
  await screen.findByRole("button", { name: "Bật microphone" });
  expect(sessionStorage.getItem("voice:self-muted")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Bật camera" }));
  await screen.findByRole("button", { name: "Tắt camera" });
  fireEvent.click(screen.getByRole("button", { name: "Rời phòng" }));
  await waitFor(() => expect(leaveVoice).toHaveBeenCalledWith("auth", ticket.sessionId));
  expect(room.disconnect).toHaveBeenCalledOnce();
  expect(room.removeAllListeners).toHaveBeenCalledOnce();
});

it("keeps listen-only access when microphone is denied and shows reconnect and removal", async () => {
  room.localParticipant.setMicrophoneEnabled.mockRejectedValueOnce(new Error("permission denied"));
  render(panel());
  expect(await screen.findByText(/Không thể bật microphone/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Bật microphone" })).toBeTruthy();
  act(() => room.emit(RoomEvent.Reconnecting));
  expect(screen.getByText("Đang kết nối lại…")).toBeTruthy();
  act(() => room.emit(RoomEvent.Reconnected));
  expect(screen.getByText("Đã kết nối")).toBeTruthy();
  act(() => room.emit(RoomEvent.Disconnected, DisconnectReason.PARTICIPANT_REMOVED));
  expect(screen.getByText("Đã ngắt kết nối")).toBeTruthy();
  expect(joinVoice).toHaveBeenCalledOnce();
});

it("disconnects and leaves the old room before switching and keeps errors in the new room", async () => {
  const different = roomStub();
  sdk.createRoom.mockReturnValueOnce(room).mockReturnValueOnce(different);
  vi.mocked(joinVoice).mockImplementationOnce(async () => ticket).mockRejectedValueOnce(new Error("cannot join"));
  const { rerender } = render(panel());
  await screen.findByText("Đã kết nối");
  rerender(panel("b"));
  await screen.findByText("Lỗi kết nối");
  expect(leaveVoice).toHaveBeenCalledWith("auth", ticket.sessionId);
  expect(vi.mocked(leaveVoice).mock.invocationCallOrder[0]!).toBeLessThan(vi.mocked(joinVoice).mock.invocationCallOrder[1]!);
  expect(room.disconnect).toHaveBeenCalledOnce();
  expect(different.connect).not.toHaveBeenCalled();
  expect(joinVoice).toHaveBeenCalledTimes(2);
});
