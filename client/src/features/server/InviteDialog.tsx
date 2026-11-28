import { useEffect, useState } from "react";
import MembershipDialog, { actionButton } from "./MembershipDialog";
import { getInvite, regenerateInvite } from "./membership.api";

export default function InviteDialog({ serverId, token, onClose }: {
  serverId: string; token: string; onClose: () => void;
}) {
  const [inviteCode, setInviteCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const link = inviteCode ? `${window.location.origin}/invite#${inviteCode}` : "";

  useEffect(() => {
    let active = true;
    getInvite(token, serverId).then(({ inviteCode: code }) => {
      if (active) setInviteCode(code);
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Không thể tải mã mời");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [token, serverId]);

  async function copy() {
    setError("");
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setError("Không thể sao chép tự động. Hãy chọn link và sao chép thủ công.");
    }
  }

  async function regenerate() {
    setBusy(true);
    setError("");
    try {
      const { inviteCode: code } = await regenerateInvite(token, serverId);
      setInviteCode(code);
      setCopied(false);
      setConfirm(false);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể tạo lại mã mời");
    } finally {
      setBusy(false);
    }
  }

  return (
    <MembershipDialog title={confirm ? "Tạo lại mã mời?" : "Mời vào server"} busy={busy} onClose={onClose}>
      {loading && <p role="status">Đang tải link mời...</p>}
      {error && <p role="alert" className="mb-3 text-sm text-red-300">{error}</p>}
      {confirm ? (
        <div className="space-y-4">
          <p className="text-sm text-[#b5bac1]">Link hiện tại sẽ hết hiệu lực ngay. Đơn đang chờ duyệt được giữ lại.</p>
          <div className="flex gap-2">
            <button className={actionButton} disabled={busy} onClick={() => { setConfirm(false); setError(""); }}>Hủy</button>
            <button className={actionButton} disabled={busy} onClick={regenerate}>{busy ? "Đang tạo..." : "Xác nhận tạo lại"}</button>
          </div>
        </div>
      ) : link && (
        <div className="space-y-3">
          <label className="block text-sm">Link mời
            <input readOnly value={link} onFocus={(event) => event.currentTarget.select()}
              className="mt-1 w-full rounded bg-[#1e1f22] px-3 py-2" />
          </label>
          <div className="flex gap-2">
            <button className={actionButton} onClick={copy}>Sao chép link</button>
            <button className={actionButton} onClick={() => { setConfirm(true); setError(""); }}>Tạo lại mã</button>
          </div>
          {copied && <p role="status" className="text-sm text-green-300">Đã sao chép link</p>}
        </div>
      )}
    </MembershipDialog>
  );
}
