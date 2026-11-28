import type { ChannelDto, ServerDetail } from "@discord-clone/shared";
import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router";
import { getServerDetail } from "./server.api";
import { serverInitial } from "./server.ui";
import ServerMembershipPanel from "./ServerMembershipPanel";

export default function ServerDetailPage() {
  const { serverId = "" } = useParams();
  const navigate = useNavigate();
  const token = sessionStorage.getItem("accessToken") ?? "";
  const [server, setServer] = useState<ServerDetail | null>(null);
  const [selectedChannel, setSelectedChannel] = useState<ChannelDto | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    getServerDetail(token, serverId)
      .then((response) => {
        if (!active) return;
        setError("");
        setServer(response.server);
        setSelectedChannel(response.server.categories.flatMap((category) => category.channels)[0] ?? null);
      })
      .catch((detailError) => {
        if (active) setError(detailError instanceof Error ? detailError.message : "Không thể tải server");
      });
    return () => { active = false; };
  }, [serverId, token]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#313338] p-6 text-white">
        <div className="text-center">
          <h1 className="text-2xl font-bold">Không thể mở server</h1>
          <p className="mt-2 text-[#b5bac1]">{error}</p>
          <button type="button" onClick={() => navigate("/app")} className="mt-5 rounded bg-[#5865f2] px-5 py-2 font-semibold">Về danh sách server</button>
        </div>
      </div>
    );
  }

  if (!server || server.id.toLowerCase() !== serverId.toLowerCase()) {
    return <div className="flex min-h-screen items-center justify-center bg-[#313338] text-white">Đang tải server...</div>;
  }

  return (
    <div className="flex min-h-screen bg-[#313338] text-white">
      <aside className="flex w-[76px] shrink-0 flex-col items-center gap-3 bg-[#1e1f22] py-3">
        <button type="button" title="Trang chủ" onClick={() => navigate("/app")} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] text-xl font-bold">D</button>
        <div className="h-px w-8 bg-[#35363c]" />
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] font-bold">{serverInitial(server.name)}</div>
      </aside>

      <aside className="flex w-72 shrink-0 flex-col bg-[#2b2d31]">
        <button type="button" onClick={() => navigate("/app")} className="border-b border-[#1f2023] px-4 py-4 text-left font-bold shadow hover:bg-[#35373c]">
          {server.name}
        </button>
        <div className="flex-1 overflow-y-auto px-2 py-4">
          {server.categories.map((category) => (
            <section key={category.id} className="mb-5">
              <h2 className="px-2 text-xs font-bold uppercase tracking-wide text-[#949ba4]">{category.name}</h2>
              <div className="mt-1 space-y-0.5">
                {category.channels.map((channel) => (
                  <button
                    key={channel.id}
                    type="button"
                    onClick={() => setSelectedChannel(channel)}
                    className={`flex w-full items-center gap-2 rounded px-2 py-1.5 text-left ${
                      selectedChannel?.id === channel.id
                        ? "bg-[#404249] text-white"
                        : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]"
                    }`}
                  >
                    <span className="text-xl" aria-hidden="true">{channel.type === "TEXT" ? "#" : "🔊"}</span>
                    <span className="truncate font-medium">{channel.name}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-[57px] items-center border-b border-[#26272d] px-5 shadow">
          <span className="mr-2 text-2xl text-[#949ba4]">{selectedChannel?.type === "VOICE" ? "🔊" : "#"}</span>
          <h1 className="font-bold">{selectedChannel?.name ?? "Server"}</h1>
        </header>
        <ServerMembershipPanel key={server.id} serverId={server.id} token={token}
          initialApproval={server.requiresApproval} onLeave={() => navigate("/app", { replace: true })} />
        <div className="flex flex-1 items-center justify-center p-8">
          <div className="max-w-lg text-center">
            <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#2b2d31] text-4xl">
              {selectedChannel?.type === "VOICE" ? "🎙️" : "💬"}
            </div>
            <h2 className="mt-5 text-2xl font-bold">
              {selectedChannel?.type === "VOICE" ? "Kênh thoại đã sẵn sàng" : `Chào mừng đến #${selectedChannel?.name ?? "channel"}`}
            </h2>
            <p className="mt-2 text-[#b5bac1]">
              {selectedChannel?.type === "VOICE"
                ? "Voice realtime sẽ được triển khai ở slice sau."
                : "Nhắn tin sẽ được triển khai ở slice sau. Đây là giao diện placeholder của Slice 1."}
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
