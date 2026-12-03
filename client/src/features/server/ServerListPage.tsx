import type { ServerDetail, ServerSummary } from "@discord-clone/shared";
import { useEffect, useState, type MouseEvent } from "react";
import { useNavigate } from "react-router";
import CreateServerWizard from "./CreateServerWizard";
import { listServers } from "./server.api";
import { serverInitial } from "./server.ui";
import { clearInviteCode } from "./invite-session";

export default function ServerListPage() {
  const navigate = useNavigate();
  const token = sessionStorage.getItem("accessToken") ?? "";
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showWizard, setShowWizard] = useState(false);

  useEffect(() => {
    let active = true;
    listServers(token)
      .then((response) => {
        if (active) setServers(response.servers);
      })
      .catch((listError) => {
        if (active) setError(listError instanceof Error ? listError.message : "Không thể tải server");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [token]);

  function openWizard(event: MouseEvent<HTMLButtonElement>) {
    event.currentTarget.focus({ preventScroll: true });
    setShowWizard(true);
  }

  function handleCreated(server: ServerDetail) {
    setServers((current) => [...current, server]);
    setShowWizard(false);
    navigate(`/servers/${server.id}`);
  }

  function handleLogout() {
    sessionStorage.removeItem("accessToken");
    clearInviteCode();
    navigate("/login", { replace: true });
  }

  return (
    <div className="flex min-h-dvh flex-col bg-[#313338] text-white lg:flex-row">
      <aside className="hidden w-[76px] shrink-0 flex-col items-center gap-3 bg-[#1e1f22] py-3 lg:flex">
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] text-xl font-bold">D</div>
        <div className="h-px w-8 bg-[#35363c]" />
        {servers.map((server) => (
          <button
            key={server.id}
            type="button"
            aria-label={`Mở server ${server.name}`}
            title={server.name}
            onClick={() => navigate(`/servers/${server.id}`)}
            className="flex h-12 w-12 items-center justify-center rounded-3xl bg-[#313338] font-bold transition hover:rounded-2xl hover:bg-[#5865f2]"
          >
            {serverInitial(server.name)}
          </button>
        ))}
        <button
          type="button"
          aria-label="Tạo server"
          onClick={openWizard}
          className="flex h-12 w-12 items-center justify-center rounded-3xl bg-[#313338] text-2xl text-[#23a559] transition hover:rounded-2xl hover:bg-[#23a559] hover:text-white"
        >
          +
        </button>
      </aside>

      <aside className="flex min-w-0 shrink-0 flex-col bg-[#2b2d31] lg:w-72">
        <div className="border-b border-[#1f2023] px-5 py-4 font-bold shadow">Discord Clone</div>
        <div className="flex-1 p-4">
          <div className="mb-3 flex items-center justify-between text-xs font-bold uppercase tracking-wide text-[#949ba4]">
            <span>Server của bạn</span>
            <button type="button" aria-label="Tạo server mới" onClick={openWizard}
              className="min-h-11 min-w-11 rounded text-xl leading-none hover:text-white lg:min-h-0 lg:min-w-0">+</button>
          </div>
          {loading && <p className="text-sm text-[#b5bac1]">Đang tải...</p>}
          {error && <p className="rounded bg-red-500/15 p-3 text-sm text-red-300">{error}</p>}
          {!loading && !error && servers.length === 0 && (
            <p className="text-sm leading-6 text-[#949ba4]">Bạn chưa có server. Hãy tạo server đầu tiên từ một template.</p>
          )}
          <div className="space-y-1">
            {servers.map((server) => (
              <button
                key={server.id}
                type="button"
                onClick={() => navigate(`/servers/${server.id}`)}
                className="min-h-11 w-full rounded px-3 py-2 text-left text-sm wrap-anywhere text-[#b5bac1] hover:bg-[#35373c] hover:text-white lg:min-h-0"
              >
                {server.name}
              </button>
            ))}
          </div>
        </div>
        <div className="bg-[#232428] p-3">
          <button type="button" onClick={handleLogout} className="w-full rounded bg-[#35373c] px-3 py-2 text-sm font-semibold hover:bg-red-500">
            Đăng xuất
          </button>
        </div>
      </aside>

      <main className="flex min-w-0 flex-1 items-center justify-center px-4 py-6 lg:p-8">
        <div className="max-w-xl text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-3xl bg-[#5865f2]/20 text-4xl">👋</div>
          <h1 className="mt-6 text-3xl font-bold">Bắt đầu cộng đồng của bạn</h1>
          <p className="mt-3 text-[#b5bac1]">Chọn một template để tạo server với các kênh văn bản và thoại được sắp xếp sẵn.</p>
          <button type="button" onClick={openWizard} className="mt-6 rounded-md bg-[#5865f2] px-6 py-3 font-semibold hover:bg-[#4752c4]">
            Tạo server
          </button>
        </div>
      </main>

      {showWizard && (
        <CreateServerWizard token={token} onClose={() => setShowWizard(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}
