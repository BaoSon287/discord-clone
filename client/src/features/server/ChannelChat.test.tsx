// @vitest-environment jsdom

import type { Message, MessageAck, MessagePage, SendMessage } from "@discord-clone/shared";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { io } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest } from "../../services/apiClient";
import ChannelChat from "./ChannelChat";

vi.mock("socket.io-client");
vi.mock("../../services/apiClient", async (importOriginal) => ({
  ...await importOriginal<typeof import("../../services/apiClient")>(),
  apiRequest: vi.fn()
}));

const channelId = "31c819c2-7a36-4842-b771-ee8f8fa11101";
const otherChannel = "31c819c2-7a36-4842-b771-ee8f8fa11102";
const serverId = "31c819c2-7a36-4842-b771-ee8f8fa11111";
const userId = "31c819c2-7a36-4842-b771-ee8f8fa11112";
const token = `stub.${btoa(JSON.stringify({ sub: userId }))}.stub`;

function socketStub() {
  const listeners = new Map<string, (data?: unknown) => void>();
  const socket = {
    connected: false, active: true,
    notify: (event: string, data?: unknown) => listeners.get(event)?.(data),
    on: vi.fn((event: string, listener: (data?: unknown) => void) => listeners.set(event, listener)),
    timeout: vi.fn(() => socket),
    emitWithAck: vi.fn<(...args: [string, unknown]) => Promise<unknown>>(),
    connect: vi.fn(() => { socket.connected = true; socket.notify("connect"); }),
    disconnect: vi.fn(() => { socket.connected = false; socket.notify("disconnect"); }),
    removeAllListeners: vi.fn(() => listeners.clear())
  };
  return socket;
}

function message(sequence: number, overrides: Partial<Message> = {}): Message {
  return {
    id: `message-${sequence}`, channelId, clientMessageId: `nonce-${sequence}`,
    body: `Tin ${sequence}`, sequence: String(sequence),
    author: { id: userId, username: "Người gửi", avatarUrl: null }, createdAt: "2026-11-28T09:00:00.000Z", ...overrides
  };
}

const page = (messages: Message[], nextCursor: string | null = null): MessagePage =>
  ({ messages, nextCursor, hasMore: nextCursor !== null });
const latest = (latestSequence: string) => ({ ok: true, data: { latestSequence } });
const open = (id = channelId) => <ChannelChat key={id} token={token} serverId={serverId} channelId={id} />;
const api = vi.mocked(apiRequest);
let socket: ReturnType<typeof socketStub>;

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

beforeEach(() => {
  socket = socketStub();
  vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
  socket.emitWithAck.mockImplementation(async (event) => event === "channel:subscribe" ? latest("0") : null);
  api.mockResolvedValue(page([]));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.resetAllMocks();
});

describe("ChannelChat", () => {
  it.each(["timeout", "CHAT_BUSY"])("keeps the same send payload after %s and dedupes ACK and broadcast", async (failure) => {
    const first = deferred<MessageAck<Message>>();
    const second = deferred<MessageAck<Message>>();
    socket.emitWithAck.mockResolvedValueOnce(latest("0")).mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    render(open());
    await screen.findByText("Kênh chưa có tin nhắn.");
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "Tin nhắn của tôi" } });
    fireEvent.click(screen.getByRole("button", { name: "Gửi" }));
    expect(screen.getByText("Đang gửi...")).toBeTruthy();
    await act(async () => {
      if (failure === "CHAT_BUSY") first.resolve({ ok: false, error: { code: "CHAT_BUSY", message: "Kênh chat đang bận." } });
      else first.reject(new Error("timeout"));
    });
    fireEvent.click(await screen.findByRole("button", { name: "Gửi lại" }));
    const [, payload] = socket.emitWithAck.mock.calls[1]!;
    expect(socket.emitWithAck.mock.calls[2]).toEqual(["message:send", payload]);
    const saved = message(1, { body: "Tin nhắn của tôi", clientMessageId: (payload as SendMessage).clientMessageId });
    await act(async () => {
      socket.notify("message:created", saved);
      second.resolve({ ok: true, data: saved });
    });
    expect(screen.getAllByText(saved.body)).toHaveLength(1);
    expect(screen.queryByText("Đang gửi...")).toBeNull();
  });

  it("buffers live messages during the initial snapshot and loads older history without duplicating rows", async () => {
    const initial = deferred<MessagePage>();
    api.mockReturnValueOnce(initial.promise).mockResolvedValueOnce(page([message(1), message(2)]));
    socket.emitWithAck.mockResolvedValueOnce(latest("4"));
    render(open());
    expect(screen.getByText("Đang đồng bộ tin nhắn...")).toBeTruthy();
    await waitFor(() => expect(api).toHaveBeenCalledWith(expect.stringContaining("through=4"), expect.anything()));
    act(() => socket.notify("message:created", message(5)));
    expect(screen.queryByText("Tin 5")).toBeNull();
    await act(async () => initial.resolve(page([message(3), message(4)], "3")));
    await screen.findByText("Tin 5");
    fireEvent.click(screen.getByRole("button", { name: "Tải tin nhắn cũ" }));
    expect(api).toHaveBeenLastCalledWith(expect.stringContaining("before=3"), expect.anything());
    await screen.findByText("Tin 1");
    expect(screen.getAllByRole("listitem").map((row) => row.querySelector("p")?.textContent))
      .toEqual(["Tin 1", "Tin 2", "Tin 3", "Tin 4", "Tin 5"]);
  });

  it("uses the contiguous cursor after reconnect and fills a later gap before displaying the newest event", async () => {
    socket.emitWithAck.mockResolvedValueOnce(latest("1")).mockResolvedValueOnce(latest("3"));
    api.mockResolvedValueOnce(page([message(1)]))
      .mockResolvedValueOnce(page([message(2)], "2"))
      .mockResolvedValueOnce(page([message(3)]));
    render(open());
    await screen.findByText("Tin 1");
    act(() => socket.disconnect());
    expect(screen.getByText(/Mất kết nối/)).toBeTruthy();
    act(() => socket.connect());
    await screen.findByText("Tin 3");
    expect(api.mock.calls[1]?.[0]).toContain("after=1&through=3");
    expect(api.mock.calls[2]?.[0]).toContain("after=2&through=3");

    const gap = deferred<MessagePage>();
    api.mockReturnValueOnce(gap.promise);
    act(() => socket.notify("message:created", message(5)));
    expect(api.mock.calls[3]?.[0]).toContain("after=3&through=5");
    expect(screen.queryByText("Tin 5")).toBeNull();
    await act(async () => gap.resolve(page([message(4), message(5)])));
    expect(screen.getAllByRole("listitem").map((row) => row.querySelector("p")?.textContent))
      .toEqual(["Tin 1", "Tin 2", "Tin 3", "Tin 4", "Tin 5"]);
  });

  it("ignores a stale channel response after switching and clears history on access revocation", async () => {
    const oldResponse = deferred<MessagePage>();
    socket.emitWithAck.mockResolvedValueOnce(latest("1"));
    api.mockReturnValueOnce(oldResponse.promise);
    const { rerender } = render(open());
    await waitFor(() => expect(api).toHaveBeenCalledTimes(1));
    const old = socket;
    socket = socketStub();
    vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
    socket.emitWithAck.mockResolvedValueOnce(latest("1"));
    api.mockResolvedValueOnce(page([message(1, { channelId: otherChannel, body: "Kênh mới" })]));
    rerender(open(otherChannel));
    await screen.findByText("Kênh mới");
    await act(async () => oldResponse.resolve(page([message(1)])));
    const firstOptions = api.mock.calls[0]?.[1];
    expect(firstOptions?.signal?.aborted).toBe(true);
    expect(old.disconnect).toHaveBeenCalled();
    expect(screen.queryByText("Tin 1")).toBeNull();
    act(() => socket.notify("channel:accessRevoked", { serverId, channelId: otherChannel }));
    expect(await screen.findByText("Bạn không còn quyền truy cập kênh này.")).toBeTruthy();
    expect(screen.queryByText("Kênh mới")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
  });

  it("recovers the final committed message while still online without resending or duplicating it", async () => {
    vi.useFakeTimers();
    socket.emitWithAck.mockResolvedValueOnce(latest("1"));
    api.mockResolvedValueOnce(page([message(1)])).mockResolvedValueOnce(page([message(2)]));
    await act(async () => { render(open()); });
    expect(screen.getByText("Tin 1")).toBeTruthy();
    expect(screen.queryByText("Tin 2")).toBeNull();

    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(api.mock.calls[1]?.[0]).toContain("after=1");
    expect(screen.getByText("Tin 2")).toBeTruthy();
    expect(socket.connected).toBe(true);
    expect(socket.emitWithAck).toHaveBeenCalledTimes(1);

    act(() => socket.notify("message:created", message(2)));
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(api.mock.calls[2]?.[0]).toContain("after=2");
    expect(screen.getAllByText("Tin 2")).toHaveLength(1);
  });

  it.each([401, 403, 404])("stops polling and clears chat on history status %s", async (status) => {
    vi.useFakeTimers();
    socket.emitWithAck.mockResolvedValueOnce(latest("1"));
    api.mockResolvedValueOnce(page([message(1)])).mockRejectedValueOnce(new ApiError(status, "Denied"));
    await act(async () => { render(open()); });
    expect(screen.getByText("Tin 1")).toBeTruthy();
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    expect(screen.getByText("Bạn không còn quyền truy cập kênh này.")).toBeTruthy();
    expect(screen.queryByText("Tin 1")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    expect(socket.disconnect).toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    expect(api).toHaveBeenCalledTimes(2);
  });

  it("aborts an active poll and clears its timer when changing channel; disconnect stops the new poll", async () => {
    vi.useFakeTimers();
    const oldPoll = deferred<MessagePage>();
    api.mockResolvedValueOnce(page([])).mockReturnValueOnce(oldPoll.promise);
    let refresh!: ReturnType<typeof render>;
    await act(async () => { refresh = render(open()); });
    await act(async () => vi.advanceTimersByTimeAsync(10_000));
    const signal = api.mock.calls[1]?.[1]?.signal;

    socket = socketStub();
    vi.mocked(io).mockReturnValue(socket as unknown as ReturnType<typeof io>);
    socket.emitWithAck.mockResolvedValueOnce(latest("0"));
    await act(async () => { refresh.rerender(open(otherChannel)); });
    expect(signal?.aborted).toBe(true);
    await act(async () => oldPoll.resolve(page([message(1)])));
    expect(screen.queryByText("Tin 1")).toBeNull();

    act(() => socket.disconnect());
    await act(async () => vi.advanceTimersByTimeAsync(20_000));
    expect(api).toHaveBeenCalledTimes(3);
  });

  it("shows history errors and lets the user retry syncing", async () => {
    api.mockRejectedValueOnce(new Error("Không tải được lịch sử"));
    render(open());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "Thử đồng bộ lại" }));
    expect(await screen.findByText("Kênh chưa có tin nhắn.")).toBeTruthy();
  });
});

it("sends with Enter but preserves Shift+Enter and input method composition", async () => {
  render(open());
  await screen.findByText("Kênh chưa có tin nhắn.");
  const input = screen.getByRole("textbox");
  fireEvent.change(input, { target: { value: "Chào cả nhóm" } });
  fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
  fireEvent.keyDown(input, { key: "Enter", isComposing: true });
  expect(socket.emitWithAck).toHaveBeenCalledTimes(1);
  socket.emitWithAck.mockResolvedValueOnce({ ok: true, data: message(1, { body: "Chào cả nhóm" }) });
  fireEvent.keyDown(input, { key: "Enter" });
  await screen.findByText("Chào cả nhóm");
  expect(socket.emitWithAck).toHaveBeenCalledTimes(2);
  expect(socket.emitWithAck).toHaveBeenLastCalledWith("message:send", expect.objectContaining({ body: "Chào cả nhóm" }));
});

it("shows the channel intro and inserts an emoji into the draft without sending", async () => {
  render(<ChannelChat token={token} serverId={serverId} channelId={channelId} channelName="general" />);
  await screen.findByRole("heading", { name: "Chào mừng bạn đến với #general!" });
  const input = screen.getByPlaceholderText<HTMLTextAreaElement>("Nhắn tin trong #general");
  fireEvent.change(input, { target: { value: "Xin chào" } });
  input.setSelectionRange(3, 3);
  fireEvent.click(screen.getByRole("button", { name: "Biểu cảm" }));
  fireEvent.click(screen.getByRole("button", { name: "😀" }));
  expect(input.value).toBe("Xin😀 chào");
  expect(screen.queryByRole("button", { name: "😀" })).toBeNull();
  expect(socket.emitWithAck).toHaveBeenCalledTimes(1);
});
