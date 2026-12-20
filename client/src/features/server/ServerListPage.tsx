import type { ServerDetail, ServerSummary } from "@discord-clone/shared";
import { useEffect, useState, type MouseEvent } from "react";
import { useNavigate } from "react-router";
import { ServerRail, TitleBar, UserPanel } from "../../components/AppShell";
import { Icon } from "../../components/Icons";
import CreateServerWizard from "./CreateServerWizard";
import { listServers } from "./server.api";
import { clearInviteCode } from "./invite-session";

export default function ServerListPage() {
  const navigate = useNavigate();
  const token = sessionStorage.getItem("accessToken") ?? "";
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [search, setSearch] = useState("");
  const filtered = servers.filter((server) => server.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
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
    <div className="workspace home-workspace">
      <TitleBar />
      <ServerRail servers={servers} onHome={() => navigate("/app")}
        onSelect={(id) => navigate(`/servers/${id}`)} onCreate={() => setShowWizard(true)} />

      <aside className="channel-pane flex min-w-0 shrink-0 flex-col">
        <div className="server-heading px-2">
          <label className="flex h-10 w-full items-center gap-2 rounded-lg bg-[var(--surface-high)] px-3 text-sm text-[var(--text-muted)]">
            <Icon name="search" size={16} />
            <input type="search" aria-label="Tìm server" placeholder="Tìm server của bạn" className="min-w-0 flex-1"
              value={search} onChange={(event) => setSearch(event.target.value)} />
          </label>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          <div className="mb-3 flex h-10 items-center gap-3 rounded-lg bg-[var(--surface-high)] px-3 font-medium">
            <Icon name={import.meta.env.PROD ? "home" : "discord"} /> Trang chủ
          </div>
          <div className="mb-1 flex items-center justify-between px-2 text-[11px] font-bold uppercase tracking-wide text-[var(--text-muted)]">
            <span>Server của bạn</span>
            <button type="button" aria-label="Tạo server mới" onClick={openWizard}
              className="flex min-h-9 items-center gap-1 rounded-lg px-2 text-[var(--text-strong)] hover:bg-[var(--surface-high)]"><Icon name="plus" size={16} /> Tạo</button>
          </div>
          {loading && <p className="px-2 py-3 text-sm text-[var(--text-muted)]">Đang tải...</p>}
          {error && <p className="m-2 rounded bg-red-500/10 p-3 text-sm text-red-300">{error}</p>}
          {!loading && !error && servers.length === 0 && (
            <p className="px-2 py-3 text-sm leading-6 text-[var(--text-muted)]">Bạn chưa có server. Hãy tạo server đầu tiên từ một template.</p>
          )}
          <div className="space-y-1">
            {servers.length > 0 && !filtered.length && <p role="status" className="p-2 text-sm">Không tìm thấy server.</p>}
            {filtered.map((server) => (
              <button
                key={server.id}
                type="button"
                onClick={() => navigate(`/servers/${server.id}`)}
                className="flex min-h-12 w-full items-center gap-3 rounded px-2 py-1.5 text-left text-sm text-[var(--text-muted)] hover:bg-[var(--surface-high)] hover:text-[var(--text-strong)]"
              >
                <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--surface-high)] font-bold text-[var(--text-strong)]">
                  {server.name.trim().charAt(0).toLocaleUpperCase()}
                </span>
                <span className="truncate">{server.name}</span>
              </button>
            ))}
          </div>
        </div>
        <UserPanel onLogout={handleLogout} />
      </aside>

      <main className="hidden min-w-0 flex-1 flex-col md:flex">
        <header className="channel-header">
          <Icon name="users" size={21} />
          <h1 className="font-semibold text-[var(--text-strong)]">Server</h1>
          
          <button type="button" onClick={openWizard} className="primary-button ml-auto min-h-8 px-3 text-sm">Tạo server</button>
        </header>
        <div className="flex-1 overflow-y-auto px-7 py-6">
          <h2 className="mb-4 text-lg font-semibold text-[var(--text-strong)]">Server của bạn — {filtered.length}</h2>
          <div className="home-grid grid gap-3 xl:grid-cols-2 2xl:grid-cols-3">
          {filtered.map((server) => (
            <button key={server.id} className="home-row" aria-label={`Đi tới ${server.name}`}
              onClick={() => navigate(`/servers/${server.id}`)}>
              <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-[var(--accent)] font-bold">
                {server.imageUrl ? <img className="h-full w-full rounded-xl object-cover" src={server.imageUrl} alt="" /> : server.name[0]?.toUpperCase()}
              </span>
              <span className="truncate">{server.name}</span>
              <Icon name="forward" className="ml-auto shrink-0 text-[var(--text-muted)]" size={18} />
            </button>
          ))}
          </div>
          {!loading && !error && !servers.length && <div className="empty-home">
            <Icon name={import.meta.env.PROD ? "users" : "discord"} size={48} />
            <h2>Chào mừng bạn đến với Discord Clone!</h2>
            <p>Tạo server để trò chuyện, gọi thoại và xem YouTube cùng bạn bè.</p>
            <button type="button" onClick={openWizard} className="primary-button">Tạo server đầu tiên</button>
          </div>}
        </div>
      </main>

      {showWizard && (
        <CreateServerWizard token={token} onClose={() => setShowWizard(false)} onCreated={handleCreated} />
      )}
    </div>
  );
}
