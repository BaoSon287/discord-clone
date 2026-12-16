// @vitest-environment jsdom

import type { ServerDetail } from "@discord-clone/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ServerDetailPage from "./ServerDetailPage";
import ServerListPage from "./ServerListPage";
import { createServer, getServerDetail, listServers, writeChannelLayout } from "./server.api";
import { getMembers } from "./membership.api";

vi.mock("./server.api");
vi.mock("./membership.api");
vi.mock("./ChannelChat", () => ({ default: () => null }));

const server: ServerDetail = {
  id: "server-1",
  name: "Nhóm chơi game",
  templateKey: "GAMING",
  imageUrl: null,
  requiresApproval: false,
  categories: [
    {
      id: "text",
      name: "Text Channels",
      position: 0,
      channels: [
        { id: "general", name: "general", type: "TEXT", position: 0 },
        { id: "game-chat", name: "game-chat", type: "TEXT", position: 1 }
      ]
    },
    {
      id: "voice",
      name: "Voice Channels",
      position: 1,
      channels: [
        { id: "general-voice", name: "General Voice", type: "VOICE", position: 0 },
        { id: "team-1", name: "Team 1", type: "VOICE", position: 1 }
      ]
    }
  ]
};

const emptyMessage = /Bạn chưa có server/;

function renderServerPages(path = "/app") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/app" element={<ServerListPage />} />
        <Route path="/servers/:serverId" element={<ServerDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
}

function openWizard() {
  fireEvent.click(within(screen.getByRole("main")).getByRole("button", { name: "Tạo server" }));
  return within(screen.getByRole("dialog"));
}

function selectGamingTemplate(wizard: ReturnType<typeof within>) {
  const template = wizard.getByRole("radio", { name: /^Gaming/ });
  fireEvent.click(template);
  expect(template).toHaveProperty("checked", true);
  fireEvent.click(wizard.getByRole("button", { name: "Tiếp tục" }));
}

function previewServer(wizard: ReturnType<typeof within>) {
  fireEvent.change(wizard.getByRole("textbox", { name: "Tên server" }), {
    target: { value: `  ${server.name}  ` }
  });
  fireEvent.click(wizard.getByRole("button", { name: "Tiếp tục" }));
}

beforeEach(() => {
  sessionStorage.setItem("accessToken", "test-token");
  vi.mocked(listServers).mockResolvedValue({ servers: [] });
});

afterEach(() => {
  cleanup();
  sessionStorage.clear();
  vi.resetAllMocks();
});

describe("Create Server wizard", () => {
  it("focuses the named dialog and returns focus to its trigger on cancel", async () => {
    renderServerPages();
    await screen.findByText(emptyMessage);
    const trigger = within(screen.getByRole("main")).getByRole("button", { name: "Tạo server" });
    fireEvent.click(trigger);

    const dialog = screen.getByRole("dialog", { name: "Chọn mẫu server" });
    expect(dialog.contains(document.activeElement)).toBe(true);
    fireEvent(dialog, new Event("cancel", { cancelable: true }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("selects a template, previews the name, and supports back and cancel", async () => {
    renderServerPages();
    await screen.findByText(emptyMessage);
    const wizard = openWizard();

    expect(wizard.getByRole("heading", { name: "Chọn mẫu server" })).toBeTruthy();
    expect(wizard.getByRole<HTMLButtonElement>("button", { name: "Tiếp tục" }).disabled).toBe(true);
    selectGamingTemplate(wizard);
    expect(wizard.getByRole("heading", { name: "Đặt tên server" })).toBeTruthy();

    previewServer(wizard);
    expect(wizard.getByRole("heading", { name: "Xem trước và tạo" })).toBeTruthy();
    expect(wizard.getByRole("heading", { name: server.name })).toBeTruthy();
    expect(wizard.getByText("Gaming")).toBeTruthy();

    fireEvent.click(wizard.getByRole("button", { name: "Quay lại" }));
    expect(wizard.getByRole<HTMLInputElement>("textbox", { name: "Tên server" }).value)
      .toBe(`  ${server.name}  `);
    fireEvent.click(wizard.getByRole("button", { name: "Quay lại" }));
    expect(wizard.getByRole("heading", { name: "Chọn mẫu server" })).toBeTruthy();
    fireEvent.click(wizard.getByRole("button", { name: "Hủy" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(createServer).not.toHaveBeenCalled();
  });

  it("blocks empty and one-character names after trimming", async () => {
    renderServerPages();
    await screen.findByText(emptyMessage);
    const wizard = openWizard();
    selectGamingTemplate(wizard);

    for (const name of ["   ", "  A  "]) {
      fireEvent.change(wizard.getByRole("textbox", { name: "Tên server" }), { target: { value: name } });
      expect(wizard.getByRole<HTMLButtonElement>("button", { name: "Tiếp tục" }).disabled).toBe(true);
    }
    expect(createServer).not.toHaveBeenCalled();
  });

  it("disables submission while creating and displays a recoverable API error", async () => {
    let failCreate: (error: Error) => void = () => {};
    vi.mocked(createServer).mockReturnValue(new Promise((_, reject) => { failCreate = reject; }));
    renderServerPages();
    await screen.findByText(emptyMessage);
    const wizard = openWizard();
    selectGamingTemplate(wizard);
    previewServer(wizard);

    fireEvent.click(wizard.getByRole("button", { name: "Tạo server" }));
    expect(wizard.getByRole<HTMLButtonElement>("button", { name: "Đang tạo..." }).disabled).toBe(true);
    fireEvent(screen.getByRole("dialog"), new Event("cancel", { cancelable: true }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    failCreate(new Error("Không thể tạo server"));

    await wizard.findByText("Không thể tạo server");
    expect(wizard.getByRole<HTMLButtonElement>("button", { name: "Tạo server" }).disabled).toBe(false);
  });

  it("submits the selected template and trimmed name, then opens the new server", async () => {
    vi.mocked(createServer).mockResolvedValue({ server });
    vi.mocked(getServerDetail).mockResolvedValue({ server });
    renderServerPages();
    await screen.findByText(emptyMessage);
    const wizard = openWizard();
    selectGamingTemplate(wizard);
    previewServer(wizard);

    fireEvent.click(wizard.getByRole("button", { name: "Tạo server" }));

    await screen.findByRole("heading", { name: "general", level: 1 });
    expect(createServer).toHaveBeenCalledExactlyOnceWith("test-token", {
      templateKey: "GAMING", name: server.name
    });
    expect(getServerDetail).toHaveBeenCalledWith("test-token", server.id);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("Server list", () => {
  it("shows loading before the API returns an empty list", async () => {
    renderServerPages();

    expect(screen.getByText("Đang tải...")).toBeTruthy();
    expect(screen.queryByText(emptyMessage)).toBeNull();

    await screen.findByText(emptyMessage);
    expect(screen.queryByRole("link", { name: "Tham gia server" })).toBeNull();
    expect(screen.queryByText("Đang tải...")).toBeNull();
  });

  it("shows the API error and clears loading when the list request fails", async () => {
    vi.mocked(listServers).mockRejectedValue(new Error("Không thể tải server"));
    renderServerPages();

    await screen.findByText("Không thể tải server");
    expect(screen.queryByText("Đang tải...")).toBeNull();
    expect(screen.queryByText(emptyMessage)).toBeNull();
  });
});

it("renders server details for an uppercase UUID route and a lowercase API response", async () => {
  const id = "a4692119-54b3-4a47-8ffd-e973e7bf1af1";
  const uppercase = id.toUpperCase();
  vi.mocked(getServerDetail).mockResolvedValue({ server: { ...server, id } });
  renderServerPages(`/servers/${uppercase}`);

  expect(screen.getByText("Đang tải server...")).toBeTruthy();
  await screen.findByRole("heading", { name: "general", level: 1 });
  expect(screen.queryByText("Đang tải server...")).toBeNull();
  expect(getServerDetail).toHaveBeenCalledExactlyOnceWith("test-token", uppercase);
});

it("renders the server detail categories and their channels in API order", async () => {
  vi.mocked(getServerDetail).mockResolvedValue({ server });
  renderServerPages(`/servers/${server.id}`);

  const serverButton = await screen.findByRole("button", { name: server.name });
  const sidebar = serverButton.closest("aside")!;
  const categories = within(sidebar).getAllByRole("heading");
  expect(categories.map((heading) => heading.textContent)).toEqual(["Text Channels", "Voice Channels"]);

  const textChannels = within(categories[0].closest("section")!);
  const voiceChannels = within(categories[1].closest("section")!);
  expect(textChannels.getAllByRole("button")).toEqual([
    textChannels.getByRole("button", { name: "general" }),
    textChannels.getByRole("button", { name: "game-chat" })
  ]);
  expect(voiceChannels.getAllByRole("button")).toEqual([
    voiceChannels.getByRole("button", { name: "General Voice" }),
    voiceChannels.getByRole("button", { name: "Team 1" })
  ]);
});

describe("Channel management", () => {
  const managed = (data: ServerDetail) => ({ server: data, viewer: { canManageChannels: true } });

  beforeEach(() => { vi.mocked(writeChannelLayout).mockResolvedValue({}); });

  it.each([
    { trigger: /tạo danh mục/i, name: "   ", reason: "Tên không được để trống." },
    { trigger: /^Tạo kênh trong Text Channels$/, name: "🎙".repeat(101), reason: "Tên không được vượt quá 100 ký tự." }
  ])("explains invalid layout names ($reason)", async ({ trigger, name, reason }) => {
    vi.mocked(getServerDetail).mockResolvedValue(managed(server));
    renderServerPages(`/servers/${server.id}`);
    if (trigger.test("Tạo danh mục")) fireEvent.click(await screen.findByRole("button", { name: server.name }));
    fireEvent.click(await screen.findByRole("button", { name: trigger }));
    const dialog = within(screen.getByRole("dialog"));
    const input = dialog.getByRole("textbox");
    const save = dialog.getByRole<HTMLButtonElement>("button", { name: "Lưu" });

    fireEvent.change(input, { target: { value: name } });
    expect(dialog.getByRole("alert").textContent).toBe(reason);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(save.disabled).toBe(true);
    fireEvent.click(save);
    expect(writeChannelLayout).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: `  ${"🎙".repeat(100)}  ` } });
    expect(dialog.queryByRole("alert")).toBeNull();
    expect(input.getAttribute("aria-invalid")).toBe("false");
    expect(save.disabled).toBe(false);
  });

  it("hides management controls for a read-only viewer and allows channel selection", async () => {
    vi.mocked(getServerDetail).mockResolvedValue({ server, viewer: { canManageChannels: false } });
    renderServerPages(`/servers/${server.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "game-chat" }));
    expect(screen.getByRole("heading", { name: "game-chat", level: 1 })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: server.name }));
    expect(screen.queryByRole("button", { name: /^Tùy chọn/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /tạo danh mục|tạo kênh|đổi tên|đưa game-chat|xóa general/i })).toBeNull();
  });

  it("creates, renames and confirms deleting an empty category", async () => {
    const item = { id: "added-category", name: "Cộng đồng", position: 2, channels: [] };
    vi.mocked(getServerDetail)
      .mockResolvedValueOnce(managed(server))
      .mockResolvedValueOnce(managed({ ...server, categories: [...server.categories, item] }))
      .mockResolvedValueOnce(managed({ ...server, categories: [...server.categories, { ...item, name: "Hội nhóm" }] }))
      .mockResolvedValueOnce(managed(server));
    renderServerPages(`/servers/${server.id}`);

    fireEvent.click(await screen.findByRole("button", { name: server.name }));
    fireEvent.click(await screen.findByRole("button", { name: /tạo danh mục/i }));
    let dialog = within(screen.getByRole("dialog", { name: "Tạo danh mục" }));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "  Cộng đồng  " } });
    fireEvent.click(dialog.getByRole("button", { name: "Lưu" }));
    await screen.findByRole("heading", { name: "Cộng đồng" });
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "", "POST", { name: "Cộng đồng" });

    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Cộng đồng" }));
    fireEvent.click(screen.getByRole("button", { name: "Đổi tên Cộng đồng" }));
    dialog = within(screen.getByRole("dialog", { name: "Đổi tên danh mục" }));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Hội nhóm" } });
    fireEvent.click(dialog.getByRole("button", { name: "Lưu" }));
    await screen.findByRole("heading", { name: "Hội nhóm" });
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/added-category", "PATCH", { name: "Hội nhóm" });

    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Hội nhóm" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa Hội nhóm" }));
    dialog = within(screen.getByRole("dialog", { name: "Xác nhận xóa" }));
    expect(writeChannelLayout).toHaveBeenCalledTimes(2);
    fireEvent.click(dialog.getByRole("button", { name: "Xác nhận xóa" }));
    await screen.findByText("Đã cập nhật danh sách kênh.");
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/added-category", "DELETE");
    expect(screen.queryByRole("heading", { name: "Hội nhóm" })).toBeNull();
  });

  it("creates a VOICE channel, keeps its ID selected on rename and falls back when it is deleted", async () => {
    const channel = { id: "new-voice", name: "Phòng mới", type: "VOICE" as const, position: 2 };
    const [text, voice] = server.categories;
    const withChannel = (name: string) => managed({ ...server, categories: [text!, { ...voice!, channels: [...voice!.channels, { ...channel, name }] }] });
    vi.mocked(getServerDetail)
      .mockResolvedValueOnce(managed(server))
      .mockResolvedValueOnce(withChannel(channel.name))
      .mockResolvedValueOnce(withChannel("Phòng đổi tên"))
      .mockResolvedValueOnce(managed(server));
    renderServerPages(`/servers/${server.id}`);
    fireEvent.click(await screen.findByRole("button", { name: "Tạo kênh trong Voice Channels" }));
    let dialog = within(screen.getByRole("dialog", { name: "Tạo kênh" }));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: channel.name } });
    fireEvent.change(dialog.getByRole("combobox"), { target: { value: "VOICE" } });
    fireEvent.click(dialog.getByRole("button", { name: "Lưu" }));
    fireEvent.click(await screen.findByRole("button", { name: channel.name }));
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/voice/channels", "POST", { name: channel.name, type: "VOICE" });
    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Phòng mới" }));
    fireEvent.click(screen.getByRole("button", { name: "Đổi tên Phòng mới" }));
    dialog = within(screen.getByRole("dialog", { name: "Đổi tên kênh" }));
    expect(dialog.queryByRole("combobox")).toBeNull();
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Phòng đổi tên" } });
    fireEvent.click(dialog.getByRole("button", { name: "Lưu" }));
    await screen.findByRole("heading", { name: "Phòng đổi tên", level: 1 });
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/voice/channels/new-voice", "PATCH", { name: "Phòng đổi tên" });

    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Phòng đổi tên" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa Phòng đổi tên" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Đóng" }));
    expect(writeChannelLayout).toHaveBeenCalledTimes(2);
    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Phòng đổi tên" }));
    fireEvent.click(screen.getByRole("button", { name: "Xóa Phòng đổi tên" }));
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xác nhận xóa" }));
    await screen.findByRole("heading", { name: "general", level: 1 });
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/voice/channels/new-voice", "DELETE");
  });

  it("moves categories and channels and retries a failed refresh without repeating the write", async () => {
    const [text, voice] = server.categories;
    const reordered = { ...server, categories: [{ ...voice!, position: 0 }, { ...text!, position: 1 }] };
    const final = { ...reordered, categories: [reordered.categories[0]!, {
      ...reordered.categories[1]!, channels: [...text!.channels].reverse().map((channel, position) => ({ ...channel, position }))
    }] };
    vi.mocked(getServerDetail).mockResolvedValueOnce(managed(server)).mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValueOnce(managed(reordered)).mockResolvedValueOnce(managed(final));
    renderServerPages(`/servers/${server.id}`);

    await screen.findByRole("heading", { name: "general", level: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Text Channels" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Đưa Text Channels lên" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Đưa Text Channels xuống" }));
    await screen.findByText("Đã lưu thay đổi. Chưa tải được danh sách kênh.");
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/text", "PATCH", { position: 1 });
    fireEvent.click(screen.getByRole("button", { name: "Tải lại danh sách" }));
    await screen.findByText("Đã cập nhật danh sách kênh.");
    expect(writeChannelLayout).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn Voice Channels" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Đưa Voice Channels lên" }).disabled).toBe(true);
    expect(screen.getByRole("heading", { name: "general", level: 1 })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn game-chat" }));
    fireEvent.click(screen.getByRole("button", { name: "Đưa game-chat lên" }));
    await screen.findByText("Đã cập nhật danh sách kênh.");
    expect(screen.getByRole("heading", { name: "general", level: 1 })).toBeTruthy();
    expect(writeChannelLayout).toHaveBeenLastCalledWith("test-token", server.id, "/text/channels/game-chat", "PATCH", { position: 0 });
    fireEvent.click(screen.getByRole("button", { name: "Tùy chọn game-chat" }));
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Đưa game-chat lên" }).disabled).toBe(true);
  });

  it("shows an empty server and keeps a failed mutation recoverable", async () => {
    vi.mocked(getServerDetail).mockResolvedValue(managed({ ...server, categories: [] }));
    vi.mocked(writeChannelLayout).mockRejectedValue(new Error("Không thể lưu"));
    renderServerPages(`/servers/${server.id}`);
    await screen.findByText("Server chưa có kênh.");
    expect(screen.getByText("Chưa có danh mục.")).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: server.name }));
    fireEvent.click(screen.getByRole("button", { name: /tạo danh mục/i }));
    const dialog = within(screen.getByRole("dialog"));
    fireEvent.change(dialog.getByRole("textbox"), { target: { value: "Chủ đề" } });
    fireEvent.click(dialog.getByRole("button", { name: "Lưu" }));
    expect((await dialog.findByRole("alert")).textContent).toBe("Không thể lưu");
    expect(dialog.getByRole<HTMLButtonElement>("button", { name: "Lưu" }).disabled).toBe(false);
    expect(getServerDetail).toHaveBeenCalledTimes(1);
  });
});

it("filters the home list without changing the servers in the rail", async () => {
  vi.mocked(listServers).mockResolvedValue({ servers: [server] });
  renderServerPages();
  await screen.findByRole("button", { name: server.name });
  const input = screen.getByRole("searchbox", { name: "Tìm server" });
  fireEvent.change(input, { target: { value: "missing" } });
  expect(screen.queryByRole("button", { name: server.name })).toBeNull();
  expect(screen.getByText("Không tìm thấy server.")).toBeTruthy();
  expect(screen.getByRole("button", { name: `Mở server ${server.name}` })).toBeTruthy();
  fireEvent.change(input, { target: { value: " GAME " } });
  expect(screen.getByRole("button", { name: server.name })).toBeTruthy();
});

it("keeps the current channel while filtering, then resets the filter on selection", async () => {
  vi.mocked(getServerDetail).mockResolvedValue({ server });
  renderServerPages(`/servers/${server.id}`);
  const input = await screen.findByRole<HTMLInputElement>("searchbox", { name: "Tìm kênh" });
  fireEvent.change(input, { target: { value: "CHAT" } });
  expect(screen.queryByRole("button", { name: "general" })).toBeNull();
  expect(screen.getByRole("heading", { name: "general" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "game-chat" }));
  expect(input.value).toBe("");
  expect(screen.getByRole("button", { name: "general" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "game-chat" })).toBeTruthy();
});

it("returns keyboard focus to the channel menu when dismissed", async () => {
  vi.mocked(getServerDetail).mockResolvedValue({ server });
  renderServerPages(`/servers/${server.id}`);
  const menu = await screen.findByRole("button", { name: "Mở danh sách kênh" });
  fireEvent.click(menu);
  expect(menu.getAttribute("aria-expanded")).toBe("true");
  const drawer = document.getElementById(menu.getAttribute("aria-controls")!)!;
  expect(document.activeElement).toBe(drawer);
  fireEvent.keyDown(drawer, { key: "Escape" });
  expect(menu.getAttribute("aria-expanded")).toBe("false");
  expect(document.activeElement).toBe(menu);
});

it("dismisses the server menu on Escape and returns focus to its trigger", async () => {
  vi.mocked(getServerDetail).mockResolvedValue({ server, viewer: { canManageChannels: true } });
  renderServerPages(`/servers/${server.id}`);
  const trigger = await screen.findByRole("button", { name: server.name });
  fireEvent.click(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("true");
  fireEvent.keyDown(screen.getByRole("button", { name: "Tạo danh mục" }), { key: "Escape" });
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  expect(screen.queryByRole("button", { name: "Tạo danh mục" })).toBeNull();
});

it("isolates the mobile drawers from the covered controls and restores focus on Escape", async () => {
  vi.stubGlobal("innerWidth", 375);
  try {
    vi.mocked(getServerDetail).mockResolvedValue({ server });
    vi.mocked(getMembers).mockResolvedValue({ members: [], viewer: { isOwner: false, canReview: false } });
    renderServerPages(`/servers/${server.id}`);
    const channels = await screen.findByRole("button", { name: "Mở danh sách kênh" });
    const members = screen.getByRole("button", { name: "Hiện danh sách thành viên" });
    const rail = screen.getByRole("button", { name: "Trang chủ" });
    const help = screen.getByRole("button", { name: "Trợ giúp" });
    const sidebar = screen.getByRole("button", { name: server.name });
    fireEvent.click(channels);
    expect(channels.closest("[inert]")).not.toBeNull();
    expect(help.closest("[inert]")).not.toBeNull();
    expect(rail.closest("[inert]")).toBeNull();
    expect(sidebar.closest("[inert]")).toBeNull();
    fireEvent.keyDown(sidebar, { key: "Escape" });
    expect(document.activeElement).toBe(channels);
    fireEvent.click(members);
    expect(rail.closest("[inert]")).not.toBeNull();
    expect(sidebar.closest("[inert]")).not.toBeNull();
    expect(members.closest("[inert]")).not.toBeNull();
    const close = screen.getByRole("button", { name: "Đóng danh sách thành viên" });
    await screen.findByText("Chưa có thành viên.");
    expect(document.activeElement).toBe(close);
    fireEvent.keyDown(close, { key: "Escape" });
    expect(document.activeElement).toBe(members);
    expect(document.querySelector("[inert]")).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
});
