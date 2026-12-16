import type { InvitePreview } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { Link, useLocation, useNavigate, type NavigateFunction } from "react-router";
import { AuthShell } from "../../components/AuthShell";
import { Avatar } from "../../components/AppShell";
import { ApiError } from "../../services/apiClient";
import { clearInviteCode, getInviteCode, inviteReturnState, rememberInviteCode } from "./invite-session";
import { joinServer, previewInvite } from "./membership.api";

function returnToLogin(navigate: NavigateFunction) {
  sessionStorage.removeItem("accessToken");
  navigate("/login", { replace: true, state: { returnToInvite: true } });
}

function InviteConfirmation({ code, token }: { code: string; token: string }) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<InvitePreview>();
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    previewInvite(token, code).then((data) => {
      if (active) setPreview(data);
    }).catch((failure: unknown) => {
      if (!active) return;
      if (failure instanceof ApiError && failure.status === 401) {
        returnToLogin(navigate);
        return;
      }
      if (failure instanceof ApiError && failure.status === 404) clearInviteCode();
      setError(failure instanceof ApiError ? failure.message : "Không thể tải thông tin lời mời");
    });
    return () => { active = false; };
  }, [token, code, navigate]);

  async function confirm() {
    setJoining(true);
    setError("");
    try {
      const result = await joinServer(token, code);
      clearInviteCode();
      const target = result.status === "PENDING" ? `/invite/requests/${result.requestId}` : `/servers/${result.serverId}`;
      navigate(target, { replace: true });
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 401) {
        returnToLogin(navigate);
        return;
      }
      if (failure instanceof ApiError && (failure.status === 403 || failure.status === 404)) {
        clearInviteCode();
        setPreview(undefined);
      }
      setError(failure instanceof ApiError ? failure.message : "Không thể tham gia server");
    } finally {
      setJoining(false);
    }
  }

  return (
    <>
      {!preview && !error && <p role="status">Đang tải lời mời...</p>}
      {preview && (
        <>
          <div className="flex items-center gap-3 rounded-md bg-[var(--surface-low)] p-3">
            <Avatar name={preview.name} src={preview.imageUrl} size="lg" />
            <h2 className="wrap-anywhere text-lg font-semibold">{preview.name}</h2>
          </div>
          {preview.requiresApproval && <p className="text-sm text-[#b5bac1]">Server này yêu cầu duyệt trước khi bạn có thể tham gia.</p>}
          <button type="button" disabled={joining} onClick={confirm}
            className="primary-button w-full disabled:opacity-60">
            {joining ? "Đang xử lý..." : preview.requiresApproval ? "Gửi yêu cầu tham gia" : "Xác nhận tham gia"}
          </button>
        </>
      )}
      {error && <p role="alert" className="text-red-300">{error}</p>}
    </>
  );
}

export default function JoinServerPage() {
  const { hash, search, state } = useLocation();
  const navigate = useNavigate();
  const token = sessionStorage.getItem("accessToken");
  const returnState = inviteReturnState(state);
  const code = returnState ? getInviteCode() : "";

  useEffect(() => {
    const nextState = hash ? rememberInviteCode(hash.slice(1)) : returnState;
    if (nextState && !token) {
      navigate("/login", { replace: true, state: nextState });
    } else if (hash || search) {
      navigate("/invite", { replace: true, state: nextState });
    }
  }, [hash, search, returnState, token, navigate]);

  return (
    <AuthShell title="Tham gia server" subtitle="Xác nhận lời mời trước khi bước vào cộng đồng.">
      <div className="space-y-4">
        {hash || search || (code && !token) ? <p role="status">Đang mở lời mời...</p>
          : code && token ? <InviteConfirmation key={code} code={code} token={token} />
            : <p>Hãy mở link mời hợp lệ để tham gia server.</p>}
        <Link className="text-sm text-[#a9b2ff]" to={token ? "/app" : "/login"} onClick={clearInviteCode}>Quay lại</Link>
      </div>
    </AuthShell>
  );
}
