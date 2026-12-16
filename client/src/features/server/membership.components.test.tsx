// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { BrowserRouter, Route, Routes } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import LoginPage from "../auth/LoginPage";
import RegisterPage from "../auth/RegisterPage";
import { login, register } from "../auth/auth.api";
import { ApiError } from "../../services/apiClient";
import JoinRequestPage from "./JoinRequestPage";
import JoinServerPage from "./JoinServerPage";
import ServerMembershipPanel from "./ServerMembershipPanel";
import {
  decideJoinRequest, getInvite, getMembers, getOwnJoinRequest, getPendingRequests, joinServer,
  leaveServer, moderateMember, previewInvite, regenerateInvite, updateJoinSettings
} from "./membership.api";

vi.mock("./membership.api");
vi.mock("../auth/auth.api");

const initialCode = "Abcdef123_-Z";
const newCode = "NextCode0001";
const serverId = "server-1";
const requestId = "request-1";
const server = { name: "Gaming Hub", imageUrl: null };
const member = { id: "member-1", username: "alex", avatarUrl: null, role: "MEMBER" as const, isOwner: false, canModerate: true };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  sessionStorage.clear();
  window.history.replaceState(null, "", "/");
  Reflect.deleteProperty(navigator, "clipboard");
});

function renderInvite(path: string) {
  window.history.replaceState(null, "", path);
  render(<BrowserRouter><Routes>
    <Route path="/invite" element={<JoinServerPage />} />
    <Route path="/login" element={<LoginPage />} />
    <Route path="/register" element={<RegisterPage />} />
    <Route path="/invite/requests/:requestId" element={<JoinRequestPage />} />
    <Route path="/servers/:serverId" element={<h1>Server đã mở</h1>} />
  </Routes></BrowserRouter>);
}

function openMembers(onLeave = vi.fn()) {
  render(<ServerMembershipPanel visible token="test-token" serverId={serverId} initialApproval={false} onLeave={onLeave} />);
  expect(getMembers).toHaveBeenCalledWith("test-token", serverId);
}

it.each(["login", "registration"])("resumes the same invite after %s and joins only on confirmation", async (flow) => {
  vi.mocked(register).mockResolvedValue({ message: "ok" });
  vi.mocked(login).mockResolvedValue({
    message: "ok", tokenType: "Bearer",
    accessToken: "test-token",
    user: { id: "new-user", username: "alex", email: "alex@example.test", avatarUrl: null }
  });
  vi.mocked(previewInvite).mockResolvedValue({ ...server, requiresApproval: false });
  vi.mocked(joinServer).mockResolvedValue({ status: "JOINED", serverId });
  renderInvite(`/invite#${initialCode}`);
  const fillCredentials = () => {
    fireEvent.change(document.querySelector('input[type="email"]')!, { target: { value: "alex@example.test" } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "test-only" } });
  };
  await screen.findByRole("heading", { name: "Chào mừng trở lại!" });
  expect(window.location.href).toBe(`${window.location.origin}/login`);
  expect(window.history.state.usr).toEqual({ returnToInvite: true });
  expect(previewInvite).not.toHaveBeenCalled();
  if (flow === "registration") {
    fireEvent.click(screen.getByRole("link", { name: "Đăng ký" }));
    await screen.findByRole("heading", { name: "Tạo tài khoản" });
    expect(window.location.href).toBe(`${window.location.origin}/register`);
    fireEvent.change(screen.getAllByRole("textbox")[0]!, { target: { value: "alex" } });
    fillCredentials();
    fireEvent.click(screen.getByRole("button", { name: "Đăng ký" }));
    await screen.findByRole("heading", { name: "Chào mừng trở lại!" });
    expect(register).toHaveBeenCalledExactlyOnceWith("alex", "alex@example.test", "test-only");
    expect(window.location.href).toBe(`${window.location.origin}/login`);
  }
  fillCredentials();
  fireEvent.click(screen.getByRole("button", { name: "Đăng nhập" }));
  const submit = await screen.findByRole("button", { name: "Xác nhận tham gia" });
  expect(window.location.href).toBe(`${window.location.origin}/invite`);
  expect(screen.getByRole("heading", { name: server.name })).toBeTruthy();
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(previewInvite).toHaveBeenCalledExactlyOnceWith("test-token", initialCode);
  expect(joinServer).not.toHaveBeenCalled();
  fireEvent.click(submit);
  await screen.findByRole("heading", { name: "Server đã mở" });
  expect(joinServer).toHaveBeenCalledExactlyOnceWith("test-token", initialCode);
  expect(sessionStorage.getItem("pendingInviteCode")).toBeNull();
});

it("requires a fragment and ignores an invite code in the query or stale tab storage", async () => {
  sessionStorage.setItem("accessToken", "test-token");
  sessionStorage.setItem("pendingInviteCode", initialCode);
  renderInvite(`/invite?inviteCode=${initialCode}`);
  await screen.findByText("Hãy mở link mời hợp lệ để tham gia server.");
  expect(window.location.href).toBe(`${window.location.origin}/invite`);
  expect(screen.queryByRole("textbox")).toBeNull();
  expect(screen.queryByRole("button", { name: /tham gia/i })).toBeNull();
  expect(previewInvite).not.toHaveBeenCalled();
  expect(joinServer).not.toHaveBeenCalled();
});

it("hides confirmation when the preview rejects an invalid invite", async () => {
  sessionStorage.setItem("accessToken", "test-token");
  vi.mocked(previewInvite).mockRejectedValue(new ApiError(404, "Mã mời không hợp lệ"));
  renderInvite(`/invite#${initialCode}`);
  expect((await screen.findByRole("alert")).textContent).toBe("Mã mời không hợp lệ");
  expect(screen.queryByRole("button", { name: "Xác nhận tham gia" })).toBeNull();
  expect(joinServer).not.toHaveBeenCalled();
});

it("renders a pending request without server navigation until an approved response arrives", async () => {
  sessionStorage.setItem("accessToken", "test-token");
  vi.mocked(previewInvite).mockResolvedValue({ ...server, requiresApproval: true });
  vi.mocked(joinServer).mockResolvedValue({ status: "PENDING", requestId, server });
  vi.mocked(getOwnJoinRequest).mockResolvedValueOnce({ status: "PENDING", requestId, server });
  vi.mocked(getOwnJoinRequest).mockResolvedValueOnce({ status: "APPROVED", requestId, server, serverId });
  renderInvite(`/invite#${initialCode}`);
  fireEvent.click(await screen.findByRole("button", { name: "Gửi yêu cầu tham gia" }));
  await screen.findByText("Đang chờ duyệt");
  expect(screen.queryByRole("link", { name: "Mở server" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Tải lại trạng thái" }));
  expect((await screen.findByRole("link", { name: "Mở server" })).getAttribute("href")).toBe(`/servers/${serverId}`);
});

it("renders an uppercase request UUID route after a lowercase API response", async () => {
  const id = "a4692119-54b3-4a47-8ffd-e973e7bf1af1";
  const uppercase = id.toUpperCase();
  sessionStorage.setItem("accessToken", "test-token");
  vi.mocked(getOwnJoinRequest).mockResolvedValue({ status: "PENDING", requestId: id, server });
  renderInvite(`/invite/requests/${uppercase}`);

  expect(screen.getByRole("status").textContent).toBe("Đang tải yêu cầu...");
  await screen.findByText("Đang chờ duyệt");
  expect(screen.queryByRole("status")).toBeNull();
  expect(getOwnJoinRequest).toHaveBeenCalledExactlyOnceWith("test-token", uppercase);
});

it("lets only the owner panel copy and confirm rotating the invite link", async () => {
  const writeText = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
  vi.mocked(getMembers).mockResolvedValue({ members: [], viewer: { isOwner: true, canReview: true } });
  vi.mocked(getInvite).mockResolvedValue({ inviteCode: initialCode });
  vi.mocked(regenerateInvite).mockResolvedValue({ inviteCode: newCode });
  openMembers();

  fireEvent.click(await screen.findByRole("button", { name: "Link mời" }));
  const dialog = within(screen.getByRole("dialog"));
  fireEvent.click(await dialog.findByRole("button", { name: "Sao chép link" }));
  await dialog.findByText("Đã sao chép link");
  expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/invite#${initialCode}`);
  fireEvent.click(dialog.getByRole("button", { name: "Tạo lại mã" }));
  expect(regenerateInvite).not.toHaveBeenCalled();
  fireEvent.click(dialog.getByRole("button", { name: "Xác nhận tạo lại" }));
  const input = await dialog.findByRole<HTMLInputElement>("textbox", { name: "Link mời" });
  expect(input.value.endsWith(`#${newCode}`)).toBe(true);
});

it("confirms kick/ban and sends only the selected membership identifier", async () => {
  vi.mocked(getMembers).mockResolvedValue({ members: [member], viewer: { isOwner: true, canReview: true } });
  vi.mocked(moderateMember).mockResolvedValue(undefined);
  openMembers();
  fireEvent.click(await screen.findByRole("button", { name: "Quản lý alex" }));
  fireEvent.click(await screen.findByRole("button", { name: "Kick alex" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Hủy" }));
  expect(moderateMember).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole("button", { name: "Quản lý alex" }));
  fireEvent.click(screen.getByRole("button", { name: "Ban alex" }));
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xác nhận" }));
  await screen.findByText("Chưa có thành viên.");
  expect(moderateMember).toHaveBeenCalledExactlyOnceWith("test-token", serverId, member.id, "ban");
});

it("supports approval settings, request review and empty state", async () => {
  vi.mocked(getMembers).mockResolvedValue({ members: [member], viewer: { isOwner: true, canReview: true } });
  vi.mocked(updateJoinSettings).mockResolvedValue({ requiresApproval: true });
  vi.mocked(getPendingRequests).mockResolvedValue({ requests: [{ id: requestId, username: "applicant", avatarUrl: null, createdAt: "2026-11-27T00:00:00.000Z" }] });
  vi.mocked(decideJoinRequest).mockResolvedValue(undefined);
  openMembers();
  fireEvent.click(await screen.findByRole("button", { name: "Quản lý thành viên" }));
  const approval = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Yêu cầu duyệt khi tham gia" });
  fireEvent.click(approval);
  await waitFor(() => expect(approval.checked).toBe(true));
  expect(updateJoinSettings).toHaveBeenCalledWith("test-token", serverId, true);
  fireEvent.click(screen.getByRole("button", { name: "Đơn chờ duyệt" }));
  fireEvent.click(await screen.findByRole("button", { name: "Duyệt" }));
  await screen.findByText("Không có đơn chờ duyệt.");
  expect(decideJoinRequest).toHaveBeenCalledWith("test-token", serverId, requestId, "approve");
});

it("hides staff actions from a regular member and leaves after confirmation", async () => {
  vi.mocked(getMembers).mockResolvedValue({ members: [{ ...member, canModerate: false }], viewer: { isOwner: false, canReview: false } });
  vi.mocked(leaveServer).mockResolvedValue(undefined);
  const onLeave = vi.fn();
  openMembers(onLeave);
  fireEvent.click(await screen.findByRole("button", { name: "Quản lý thành viên" }));
  fireEvent.click(await screen.findByRole("button", { name: "Rời server" }));
  expect(screen.queryByRole("button", { name: "Link mời" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Kick alex" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Đơn chờ duyệt" })).toBeNull();
  fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Xác nhận" }));
  await waitFor(() => expect(onLeave).toHaveBeenCalledOnce());
  expect(leaveServer).toHaveBeenCalledWith("test-token", serverId);
});
