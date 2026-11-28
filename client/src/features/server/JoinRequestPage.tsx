import type { JoinRequestResponse } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router";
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
    <main className="flex min-h-screen items-center justify-center bg-[#1e1f22] p-6 text-white">
      <div className="w-full max-w-md space-y-4 rounded-xl bg-[#313338] p-6">
        <h1 className="text-2xl font-bold">Yêu cầu tham gia</h1>
        {error ? <p role="alert" className="text-red-300">{error}</p> : request?.requestId.toLowerCase() !== requestId.toLowerCase() ? <p role="status">Đang tải yêu cầu...</p> : (
          <>
            {request.server.imageUrl && <img className="h-12 w-12 rounded-full" src={request.server.imageUrl} alt="" />}
            <h2 className="text-lg font-semibold">{request.server.name}</h2>
            <p>{request.status === "PENDING" ? "Đang chờ duyệt" : request.status === "REJECTED" ? "Yêu cầu bị từ chối" : "Yêu cầu đã được duyệt"}</p>
            {request.status === "APPROVED" && request.serverId && <Link to={`/servers/${request.serverId}`}>Mở server</Link>}
          </>
        )}
        <div className="flex gap-4 text-sm text-[#a9b2ff]">
          <button onClick={() => { setError(""); setRequest(null); setRefresh((value) => value + 1); }}>Tải lại trạng thái</button>
          <Link to="/app">Về trang chủ</Link>
        </div>
      </div>
    </main>
  );
}
