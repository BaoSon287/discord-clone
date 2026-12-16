import type { MembersResponse, PendingRequestsResponse } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { Icon } from "../../components/Icons";
import { Menu } from "../../components/Menu";
import { Avatar } from "../../components/AppShell";
import InviteDialog from "./InviteDialog";
import MembershipDialog, { actionButton } from "./MembershipDialog";
import { decideJoinRequest, getMembers, getPendingRequests, leaveServer, moderateMember, updateJoinSettings } from "./membership.api";

type Confirmation = { kind: "leave" } | { kind: "kick" | "ban"; id: string; username: string };
const manageLabel = { leave: "Rời server", kick: "Kick thành viên", ban: "Ban thành viên" };

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "Thao tác thất bại";
}

export default function ServerMembershipPanel({ serverId, token, initialApproval, visible, onLeave }: {
  serverId: string; token: string; initialApproval: boolean; visible: boolean; onLeave: () => void;
}) {
  const [approval, setApproval] = useState(initialApproval);
  return visible ? <MemberList serverId={serverId} token={token} approval={approval} setApproval={setApproval} onLeave={onLeave} /> : null;
}

function MemberList({ serverId, token, approval, setApproval, onLeave }: {
  serverId: string; token: string; approval: boolean; setApproval: (value: boolean) => void; onLeave: () => void;
}) {
  const [attempt, setAttempt] = useState(0);
  const [data, setData] = useState<MembersResponse>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [requestsOpen, setRequestsOpen] = useState(false);
  const [requests, setRequests] = useState<PendingRequestsResponse["requests"]>();
  const [confirm, setConfirm] = useState<Confirmation>();
  const [confirmError, setConfirmError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    getMembers(token, serverId)
      .then((members) => { if (active) setData(members); })
      .catch((failure) => { if (active) setError(errorMessage(failure)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, serverId, attempt]);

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
    <section className="min-h-full px-2 py-3">
      <div className="flex items-center gap-1 pl-2">
        <h2 className="mr-auto text-[13px] font-semibold text-[var(--text-muted)]">Thành viên {data && `— ${data.members.length}`}</h2>
        {data?.viewer.isOwner && <button type="button" className="icon-button" aria-label="Link mời" title="Link mời"
          onClick={(event) => { event.currentTarget.focus(); setInviteOpen(true); }}><Icon name="invite" size={16} /></button>}
        {data && <Menu label="Quản lý thành viên" align="end" trigger={<Icon name="more" size={18} />}>
          {data.viewer.isOwner
            ? <label><span>Yêu cầu duyệt khi tham gia</span><input type="checkbox" checked={approval} disabled={busy}
              onChange={(event) => toggleApproval(event.target.checked)} /></label>
            : <button className="muted" disabled={busy} onClick={(event) => ask({ kind: "leave" }, event.currentTarget)}>Rời server</button>}
          {data.viewer.canReview && <button disabled={busy} onClick={loadRequests}>Đơn chờ duyệt <Icon name="inbox" size={16} /></button>}
        </Menu>}
      </div>
      <div className="space-y-3">
        {loading && <p role="status">Đang tải thành viên...</p>}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        {!loading && !data && <button className={actionButton} onClick={() => {
          setError("");
          setLoading(true);
          setAttempt((n) => n + 1);
        }}>Tải lại thành viên</button>}
        {data && (
          <>
            {data.members.length === 0 && <p className="text-sm text-[#b5bac1]">Chưa có thành viên.</p>}
            <ul className="space-y-0.5">
              {data.members.map((member) => (
                <li key={member.id} className="group member-row">
                  <Avatar name={member.username} src={member.avatarUrl} size="sm" />
                  <span className="min-w-0">
                    <span title={member.username} className="block truncate font-medium">{member.username}</span>
                  </span>
                  {member.isOwner ? <span title="Chủ server" aria-label="Chủ server"><Icon name="crown" className="text-[#ffc152]" size={15} /></span>
                    : member.role !== "MEMBER" && <span className="text-xs text-[var(--text-muted)]">{member.role}</span>}
                  {member.canModerate && (
                    <span className="row-actions ml-auto">
                      <Menu label={`Quản lý ${member.username}`} align="end" trigger={<Icon name="more" size={18} />}>
                      <button className="rounded bg-white/10 px-1.5 py-1 text-xs" disabled={busy} aria-label={`Kick ${member.username}`}
                        onClick={(event) => ask({ kind: "kick", id: member.id, username: member.username }, event.currentTarget)}>Kick</button>
                      <button className="rounded bg-red-500/15 px-1.5 py-1 text-xs text-red-300" disabled={busy} aria-label={`Ban ${member.username}`}
                        onClick={(event) => ask({ kind: "ban", id: member.id, username: member.username }, event.currentTarget)}>Ban</button>
                      </Menu>
                    </span>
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
