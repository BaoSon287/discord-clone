// @vitest-environment jsdom

import type { ServerDetail } from "@discord-clone/shared";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ServerDetailPage from "./ServerDetailPage";
import ServerListPage from "./ServerListPage";
import { createServer, getServerDetail, listServers } from "./server.api";

vi.mock("./server.api");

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
  fireEvent.click(wizard.getByRole("button", { name: /^Gaming/ }));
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
