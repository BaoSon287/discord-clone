import type { JoinRequestResponse } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
import { AuthShell } from "../../components/AuthShell";
import { Avatar } from "../../components/AppShell";
import { getOwnJoinRequest } from "./membership.api";

export default function JoinRequestPage() {
  const { requestId = "" } = useParams();
  const token = sessionStorage.getItem("accessToken") ?? "";
  const [request, setRequest] = useState<JoinRequestResponse | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getOwnJoinRequest(token, requestId).then((value) => {
      if (active) { setError(""); setRequest(value); }
    }).catch((failure) => {
      if (active) setError(failure instanceof Error ? failure.message : "Không thể tải yêu cầu");
    });
    return () => { active = false; };
  }, [token, requestId, refresh]);

  return (
    <AuthShell title="Yêu cầu tham gia" subtitle="Theo dõi trạng thái xét duyệt của server.">
      <div className="space-y-4">
        {error ? <p role="alert" className="text-red-300">{error}</p> : request?.requestId.toLowerCase() !== requestId.toLowerCase() ? <p role="status">Đang tải yêu cầu...</p> : (
          <>
            <div className="flex items-center gap-3 rounded-md bg-[var(--surface-low)] p-3">
              <Avatar name={request.server.name} src={request.server.imageUrl} size="lg" />
              <div className="min-w-0"><h2 className="wrap-anywhere text-lg font-semibold">{request.server.name}</h2>
                <p className="text-sm text-[var(--text-muted)]">{request.status === "PENDING" ? "Đang chờ duyệt" : request.status === "REJECTED" ? "Yêu cầu bị từ chối" : "Yêu cầu đã được duyệt"}</p>
              </div>
            </div>
            {request.status === "APPROVED" && request.serverId && <Link className="primary-button inline-flex items-center" to={`/servers/${request.serverId}`}>Mở server</Link>}
          </>
        )}
        <div className="flex gap-4 text-sm text-[#a9b2ff]">
          <button onClick={() => { setError(""); setRequest(null); setRefresh((value) => value + 1); }}>Tải lại trạng thái</button>
          <Link to="/app">Về trang chủ</Link>
        </div>
      </div>
    </AuthShell>
  );
}
