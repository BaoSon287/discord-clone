import type { MembersResponse, PendingRequestsResponse } from "@discord-clone/shared";
import { useState } from "react";
import InviteDialog from "./InviteDialog";
import MembershipDialog, { actionButton } from "./MembershipDialog";
import { decideJoinRequest, getMembers, getPendingRequests, leaveServer, moderateMember, updateJoinSettings } from "./membership.api";

type Confirmation = { kind: "leave" } | { kind: "kick" | "ban"; id: string; username: string };
const manageLabel = { leave: "Rời server", kick: "Kick thành viên", ban: "Ban thành viên" };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Thao tác thất bại";
}

export default function ServerMembershipPanel({ serverId, token, initialApproval, onLeave }: {
  serverId: string; token: string; initialApproval: boolean; onLeave: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<MembersResponse>();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [approval, setApproval] = useState(initialApproval);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requests, setRequests] = useState<PendingRequestsResponse["requests"]>();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [confirmError, setConfirmError] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadMembers() {
    setOpen(true);
    setLoading(true);
    setError("");
    try { setData(await getMembers(token, serverId)); }
    catch (failure) { setData(undefined); setError(errorMessage(failure)); }
    finally { setLoading(false); }
  }

  async function manage() {
    if (!confirm) return;
    setBusy(true);
    setConfirmError("");
    try {
      if (confirm.kind === "leave") {
        await leaveServer(token, serverId);
        onLeave();
      } else {
        await moderateMember(token, serverId, confirm.id, confirm.kind);
        setData((current) => current && { ...current, members: current.members.filter((member) => member.id !== confirm.id) });
      }
      setConfirm(undefined);
    } catch (failure) {
      setConfirmError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  async function toggleApproval(requiresApproval: boolean) {
    setBusy(true);
    setError("");
    try { setApproval((await updateJoinSettings(token, serverId, requiresApproval)).requiresApproval); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function loadRequests() {
    setRequestsOpen(true);
    setRequests(undefined);
    setBusy(true);
    setError("");
    try { setRequests((await getPendingRequests(token, serverId)).requests); }
    catch (failure) { setError(errorMessage(failure)); }
    finally { setBusy(false); }
  }

  async function review(id: string, decision: "approve" | "reject") {
    setBusy(true);
    setError("");
    try {
      await decideJoinRequest(token, serverId, id, decision);
      setRequests((current) => current?.filter((request) => request.id !== id));
      if (decision === "approve") setData(await getMembers(token, serverId));
    } catch (failure) {
      setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }

  function ask(action: Confirmation, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    setConfirmError("");
    setConfirm(action);
  }

  return (
    <section className="border-b border-[#26272d] px-5 py-2">
      <button type="button" className={actionButton} aria-expanded={open} disabled={busy}
        onClick={() => { if (open) setOpen(false); else void loadMembers(); }}>Thành viên</button>
      {open && (
        <div className="mt-3 max-h-[45vh] space-y-3 overflow-y-auto rounded-lg bg-[#2b2d31] p-3">
          <h2 className="font-semibold">Danh sách thành viên</h2>
          {loading && <p role="status">Đang tải thành viên...</p>}
          {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          {!loading && !data && <button className={actionButton} onClick={loadMembers}>Tải lại thành viên</button>}
          {data && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                {data.viewer.isOwner ? (
                  <>
                    <button className={actionButton} disabled={busy} onClick={(event) => {
                      event.currentTarget.focus({ preventScroll: true });
                      setInviteOpen(true);
                    }}>Link mời</button>
                    <label className="flex items-center gap-2 text-sm">
                      <input type="checkbox" checked={approval} disabled={busy} onChange={(event) => toggleApproval(event.target.checked)} />
                      Yêu cầu duyệt khi tham gia
                    </label>
                  </>
                ) : <button className={actionButton} disabled={busy} onClick={(event) => ask({ kind: "leave" }, event.currentTarget)}>Rời server</button>}
                {data.viewer.canReview && (
                  <button className={actionButton} disabled={busy} onClick={loadRequests}>Đơn chờ duyệt</button>
                )}
              </div>
              {data.members.length === 0 && <p className="text-sm text-[#b5bac1]">Chưa có thành viên.</p>}
              <ul className="divide-y divide-[#41434a]">
                {data.members.map((member) => (
                  <li key={member.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    {member.avatarUrl && <img src={member.avatarUrl} alt="" className="h-7 w-7 rounded-full" />}
                    <span className="font-medium">{member.username}</span>
                    <span className="mr-auto text-xs text-[#b5bac1]">{member.isOwner ? "Owner" : member.role}</span>
                    {member.canModerate && (
                      <>
                        <button className={actionButton} disabled={busy} aria-label={`Kick ${member.username}`}
                          onClick={(event) => ask({ kind: "kick", id: member.id, username: member.username }, event.currentTarget)}>Kick</button>
                        <button className={actionButton} disabled={busy} aria-label={`Ban ${member.username}`}
                          onClick={(event) => ask({ kind: "ban", id: member.id, username: member.username }, event.currentTarget)}>Ban</button>
                      </>
                    )}
                  </li>
                ))}
              </ul>
              {data.viewer.canReview && requestsOpen && (
                <section className="space-y-2 border-t border-[#41434a] pt-2">
                  <h3 className="font-semibold">Đơn chờ duyệt</h3>
                  {!requests && busy && <p role="status">Đang tải yêu cầu...</p>}
                  {requests?.length === 0 && <p className="text-sm text-[#b5bac1]">Không có đơn chờ duyệt.</p>}
                  <ul className="space-y-2">
                    {requests?.map((request) => (
                      <li key={request.id} className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="mr-auto">{request.username}</span>
                        <button className={actionButton} disabled={busy} onClick={() => review(request.id, "approve")}>Duyệt</button>
                        <button className={actionButton} disabled={busy} onClick={() => review(request.id, "reject")}>Từ chối</button>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}
        </div>
      )}
      {inviteOpen && <InviteDialog serverId={serverId} token={token} onClose={() => setInviteOpen(false)} />}
      {confirm && (
        <MembershipDialog title={`${manageLabel[confirm.kind]}?`} busy={busy} onClose={() => setConfirm(undefined)}>
          <p className="mb-3 text-sm text-[#b5bac1]">
            {confirm.kind === "leave" ? "Bạn sẽ mất quyền truy cập server." : `${confirm.username} sẽ mất quyền truy cập server.`}
            {confirm.kind === "ban" && " Người này sẽ không thể dùng link mời để tham gia lại."}
          </p>
          {confirmError && <p role="alert" className="mb-3 text-sm text-red-300">{confirmError}</p>}
          <div className="flex gap-2">
            <button className={actionButton} disabled={busy} onClick={() => setConfirm(undefined)}>Hủy</button>
            <button className={actionButton} disabled={busy} onClick={manage}>{busy ? "Đang xử lý..." : "Xác nhận"}</button>
          </div>
        </MembershipDialog>
      )}
    </section>
  );
}
