import type { ServerDetailResponse, ServerSummary } from "@discord-clone/shared";
import { lazy, Suspense, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { ChannelHeader, ServerRail, SurfaceState, TitleBar, UserPanel } from "../../components/AppShell";
import { Icon } from "../../components/Icons";
import { ApiError } from "../../services/apiClient";
import CreateServerWizard from "./CreateServerWizard";
import ChannelChat from "./ChannelChat";
import ChannelSidebar from "./ChannelSidebar";
import { clearInviteCode } from "./invite-session";
import { getServerDetail, listServers } from "./server.api";
import ServerMembershipPanel from "./ServerMembershipPanel";

const VoiceChannelPanel = lazy(() => import("../voice/VoiceChannelPanel"));

type DetailResult = { id: string; token: string } & ({ detail: ServerDetailResponse; selectedId?: string } | { error: string });

function selection(detail: ServerDetailResponse, preferredId?: string) {
  const channels = detail.server.categories.flatMap((category) => category.channels);
  return channels.find((channel) => channel.id === preferredId) ?? channels.find((channel) => channel.type === "TEXT");
}

export default function ServerDetailPage() {
  const { serverId = "" } = useParams();
  const navigate = useNavigate();
  const token = sessionStorage.getItem("accessToken") ?? "";
  const [result, setResult] = useState<DetailResult>();
  const [servers, setServers] = useState<ServerSummary[]>([]);
  const [channelsOpen, setChannelsOpen] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [rosterSlot, setRosterSlot] = useState<HTMLDivElement | null>(null);
  const [micSlot, setMicSlot] = useState<HTMLDivElement | null>(null);
  const [deaf, setDeaf] = useState(false);
  const [wideScreen, setWideScreen] = useState(() => window.innerWidth >= 1280);
  const [membersOpen, setMembersOpen] = useState(wideScreen);
  const membersOverlay = membersOpen && !wideScreen;
  const restoreFocus = useRef<HTMLButtonElement | null>(null);
  const [search, setSearch] = useState("");
  const toggleRef = useRef<HTMLButtonElement>(null);
  const memberRef = useRef<HTMLButtonElement>(null);
  const memberClose = useRef<HTMLButtonElement>(null);
  const channelPanelId = useId();
  const channelPanel = useRef<HTMLElement>(null);
  const current = result?.id === serverId && result.token === token ? result : undefined;
  const ready = current && "detail" in current ? current : undefined;
  const error = current && "error" in current ? current.error : "";

  useEffect(() => {
    let active = true;
    getServerDetail(token, serverId)
      .then((detail) => {
        if (active) setResult({ id: serverId, token, detail, selectedId: selection(detail)?.id });
      })
      .catch((detailError) => {
        if (active) setResult({ id: serverId, token, error: detailError instanceof Error ? detailError.message : "Không thể tải server" });
      });
    return () => { active = false; };
  }, [serverId, token]);

  useEffect(() => {
    let active = true;
    listServers(token).then(({ servers }) => { if (active) setServers(servers); }).catch(() => undefined);
    return () => { active = false; };
  }, [token]);

  useEffect(() => {
    const wide = window.matchMedia?.("(min-width: 1280px)");
    function resize() {
      setWideScreen(!!wide?.matches);
      setMembersOpen(!!wide?.matches);
      setChannelsOpen(false);
      setSearch("");
    }
    wide?.addEventListener("change", resize);
    const desktop = window.matchMedia?.("(min-width: 1024px)");
    desktop?.addEventListener("change", resize);
    return () => {
      wide?.removeEventListener("change", resize);
      desktop?.removeEventListener("change", resize);
    };
  }, []);

  useLayoutEffect(() => {
    if (channelsOpen) channelPanel.current?.focus();
    else if (membersOverlay) memberClose.current?.focus();
    // The trigger can only receive focus once React removes inert from the background.
    else restoreFocus.current?.focus({ preventScroll: true });
    restoreFocus.current = null;
  }, [channelsOpen, membersOverlay]);

  async function reload() {
    try {
      const detail = await getServerDetail(token, serverId);
      setResult((current) => current?.id === serverId && current.token === token && "detail" in current
        ? { ...current, detail, selectedId: selection(detail, current.selectedId)?.id } : current);
    } catch (failure) {
      if (failure instanceof ApiError && (failure.status === 401 || failure.status === 404)) {
        setResult((current) => current?.id === serverId && current.token === token
          ? { id: serverId, token, error: failure.message } : current);
      }
      throw failure;
    }
  }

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

  if (!ready || ready.detail.server.id.toLowerCase() !== serverId.toLowerCase()) {
    return <div className="flex min-h-screen items-center justify-center bg-[#313338] text-white">Đang tải server...</div>;
  }

  const { detail, selectedId } = ready;
  const { server } = detail;
  const selectedChannel = selection(detail, selectedId);

  function closeChannels() {
    restoreFocus.current = toggleRef.current;
    setChannelsOpen(false);
  }

  function closeMembers() {
    restoreFocus.current = memberRef.current;
    setMembersOpen(false);
  }

  function handleEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("dialog[open]")) return;

    if (channelsOpen) closeChannels();
    else if (membersOverlay) closeMembers();
  }

  function selectChannel(selectedId: string) {
    setResult((current) => current?.id === serverId && current.token === token && "detail" in current
      ? { ...current, selectedId } : current);
    setSearch("");
    if (channelsOpen) closeChannels();
  }

  function logout() {
    sessionStorage.removeItem("accessToken");
    clearInviteCode();
    navigate("/login", { replace: true });
  }

  return (
    <div className={`workspace ${channelsOpen ? "channels-open" : ""}`} onKeyDown={handleEscape}>
      <TitleBar name={server.name} inert={channelsOpen || membersOverlay} />
      <ServerRail inert={membersOverlay} servers={servers.length ? servers : [{ ...server }]} activeId={server.id}
        onHome={() => navigate("/app")} onCreate={() => setShowWizard(true)} onSelect={(id) => { setChannelsOpen(false); setSearch(""); navigate(`/servers/${id}`); }} />

      {channelsOpen && <button type="button" aria-hidden="true" tabIndex={-1}
        className="fixed inset-0 z-20 bg-black/60 lg:hidden" onClick={closeChannels} />}
      <aside id={channelPanelId} ref={channelPanel} inert={membersOverlay} tabIndex={-1} aria-label="Kênh của server"
        className={`channel-pane ${channelsOpen ? "flex" : "hidden"} fixed inset-y-0 left-0 z-30 w-[min(86vw,270px)] min-w-0 flex-col bg-[var(--surface-low)] shadow-2xl md:left-[72px] lg:static lg:z-auto lg:flex lg:w-[266px] lg:shrink-0 lg:shadow-none`}>
        <ChannelSidebar rosterSlot={setRosterSlot} key={server.id} serverName={server.name} onHome={() => navigate("/app")}
          onMembers={() => { setChannelsOpen(false); setMembersOpen(true); }} onClose={closeChannels} serverId={server.id} token={token} categories={server.categories} search={search} onSearch={setSearch}
          canManage={detail.viewer?.canManageChannels === true} selectedId={selectedChannel?.id}
          select={selectChannel} reload={reload} />
        <UserPanel key={selectedChannel?.type} onLogout={logout} micSlot={selectedChannel?.type === "VOICE" ? setMicSlot : undefined}
          deaf={deaf} onDeafen={() => setDeaf((value) => !value)} />
      </aside>

      <main className="chat-area" inert={channelsOpen || membersOverlay}>
        <ChannelHeader name={selectedChannel?.name ?? server.name} type={selectedChannel?.type}
          channelPanelId={channelPanelId} channelsOpen={channelsOpen} toggleRef={toggleRef} memberRef={memberRef}
          search={search} onSearch={setSearch} onOpenChannels={() => setChannelsOpen(true)} membersOpen={membersOpen}
          onToggleMembers={() => setMembersOpen((open) => !open)} />
        {selectedChannel?.type === "TEXT" ? (
          <ChannelChat channelName={selectedChannel.name} key={`${server.id}:${selectedChannel.id}`} serverId={server.id} channelId={selectedChannel.id} token={token} />
        ) : selectedChannel ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
            <Suspense fallback={<p role="status" className="p-5">Đang tải kênh thoại…</p>}>
              <VoiceChannelPanel rosterSlot={rosterSlot} micSlot={micSlot} deaf={deaf} key={`${server.id}:${selectedChannel.id}`} serverId={server.id} channelId={selectedChannel.id} token={token} />
            </Suspense>
          </div>
        ) : <SurfaceState title={server.categories.some((category) => category.channels.length > 0)
          ? "Chọn một kênh để bắt đầu." : "Server chưa có kênh."} />}
      </main>

      {membersOpen && <button type="button" tabIndex={-1} aria-hidden="true" onClick={closeMembers}
        className="fixed inset-0 z-20 bg-black/60 xl:hidden" />}
      <aside id="server-members" aria-label="Danh sách thành viên" hidden={!membersOpen}
        className="member-pane fixed inset-y-0 right-0 z-30 w-[min(88vw,260px)] overflow-y-auto border-l border-[var(--line)] bg-[var(--surface-low)] shadow-2xl xl:static xl:z-auto xl:w-60 xl:shrink-0 xl:shadow-none">
        <div className="flex h-12 items-center justify-between border-b border-[var(--line)] px-3 xl:hidden">
          <strong>Thành viên</strong>
          <button className="icon-button" ref={memberClose} aria-label="Đóng danh sách thành viên" onClick={closeMembers}><Icon name="close" /></button>
        </div>
        <ServerMembershipPanel key={server.id} serverId={server.id} token={token}
          visible={membersOpen} initialApproval={server.requiresApproval} onLeave={() => navigate("/app", { replace: true })} />
      </aside>
      {showWizard && <CreateServerWizard token={token} onClose={() => setShowWizard(false)} onCreated={(created) => {
        setShowWizard(false);
        setServers((items) => [...items, created]);
        setSearch("");
        navigate(`/servers/${created.id}`);
      }} />}
    </div>
  );
}
