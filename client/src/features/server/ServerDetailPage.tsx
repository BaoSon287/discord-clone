import type { ServerDetailResponse } from "@discord-clone/shared";
import { lazy, Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useNavigate, useParams } from "react-router";
import { ApiError } from "../../services/apiClient";
import ChannelChat from "./ChannelChat";
import ChannelSidebar from "./ChannelSidebar";
import { getServerDetail } from "./server.api";
import { serverInitial } from "./server.ui";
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
  const [channelsOpen, setChannelsOpen] = useState(false);
  const channelPanelId = useId();
  const channelToggle = useRef<HTMLButtonElement>(null);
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
    setChannelsOpen(false);
    channelToggle.current?.focus();
  }

  function handleChannelEscape(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.defaultPrevented || !channelsOpen) return;
    const target = event.target;
    if (!(target instanceof Element) || target.closest("dialog[open]")) return;

    const toggle = channelToggle.current;
    if (!toggle?.getClientRects().length || (target !== toggle && !channelPanel.current?.contains(target))) return;
    event.preventDefault();
    closeChannels();
  }

  function selectChannel(selectedId: string) {
    setResult((current) => current?.id === serverId && current.token === token && "detail" in current
      ? { ...current, selectedId } : current);
    if (channelsOpen) closeChannels();
  }

  return (
    <div className="grid h-dvh grid-cols-[minmax(0,1fr)] grid-rows-[auto_auto_minmax(0,1fr)] bg-[#313338] text-white lg:grid-cols-[76px_18rem_minmax(0,1fr)] lg:grid-rows-[auto_minmax(0,1fr)]"
      onKeyDown={handleChannelEscape}>
      <aside className="hidden flex-col items-center gap-3 bg-[#1e1f22] py-3 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:flex">
        <button type="button" aria-label="Trang chủ" onClick={() => navigate("/app")} className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] text-xl font-bold">D</button>
        <div className="h-px w-8 bg-[#35363c]" />
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#5865f2] font-bold">{serverInitial(server.name)}</div>
      </aside>

      <header className="col-start-1 row-start-1 flex min-h-[57px] min-w-0 items-center gap-2 border-b border-[#26272d] px-3 shadow lg:col-start-3 lg:px-5">
        <button type="button" aria-label="Về danh sách server" onClick={() => navigate("/app")}
          className="min-h-11 shrink-0 rounded px-2 text-sm text-[#b5bac1] hover:bg-[#35373c] lg:hidden">Server</button>
        {selectedChannel && <span aria-hidden="true" className="shrink-0 text-2xl text-[#949ba4]">{selectedChannel.type === "VOICE" ? "🔊" : "#"}</span>}
        <h1 className="min-w-0 flex-1 truncate font-bold">{selectedChannel?.name ?? "Server"}</h1>
        <button type="button" ref={channelToggle} aria-controls={channelPanelId} aria-expanded={channelsOpen}
          onClick={() => setChannelsOpen((open) => !open)}
          className="min-h-11 shrink-0 rounded bg-[#404249] px-3 text-sm font-semibold hover:bg-[#4e5058] lg:hidden">Kênh</button>
      </header>

      <aside id={channelPanelId} ref={channelPanel} aria-label="Kênh của server"
        className={`col-start-1 row-start-2 max-h-[30dvh] min-h-0 min-w-0 flex-col bg-[#2b2d31] lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:flex lg:max-h-none ${channelsOpen ? "flex" : "hidden"}`}>
        <button type="button" onClick={() => navigate("/app")} className="shrink-0 truncate border-b border-[#1f2023] px-4 py-2 text-left font-bold shadow hover:bg-[#35373c] lg:py-4">
          {server.name}
        </button>
        <ChannelSidebar key={server.id} serverId={server.id} token={token} categories={server.categories}
          canManage={detail.viewer?.canManageChannels === true} selectedId={selectedChannel?.id}
          select={selectChannel} reload={reload} />
      </aside>

      <main className="col-start-1 row-start-3 flex min-h-0 min-w-0 flex-col lg:col-start-3 lg:row-start-2">
        <div className="max-h-[35%] shrink-0 overflow-y-auto wrap-anywhere lg:max-h-[50%]">
          <ServerMembershipPanel key={server.id} serverId={server.id} token={token}
            initialApproval={server.requiresApproval} onLeave={() => navigate("/app", { replace: true })} />
        </div>
        {selectedChannel?.type === "TEXT" ? (
          <ChannelChat key={`${server.id}:${selectedChannel.id}`} serverId={server.id} channelId={selectedChannel.id} token={token} />
        ) : selectedChannel ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-y-auto wrap-anywhere">
            <Suspense fallback={<p role="status" className="p-5">Đang tải kênh thoại…</p>}>
              <VoiceChannelPanel key={`${server.id}:${selectedChannel.id}`} serverId={server.id} channelId={selectedChannel.id} token={token} />
            </Suspense>
          </div>
        ) : <div className="flex min-h-0 flex-1 items-center justify-center overflow-y-auto p-4 lg:p-8">
          <p className="text-[#b5bac1]">{server.categories.some((category) => category.channels.length > 0)
            ? "Chọn một kênh để bắt đầu." : "Server chưa có kênh."}</p>
        </div>}
      </main>
    </div>
  );
}
