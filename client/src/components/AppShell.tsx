import { useOutletContext } from "react-router";
import type { ServerSummary, UserDto } from "@discord-clone/shared";
import { useState, type ReactNode, type Ref } from "react";
import { Menu } from "./Menu";
import { Icon } from "./Icons";

const avatarColors = ["#5865f2", "#24805f", "#dc5477", "#c97530", "#9555cf", "#2989be"];

export function TitleBar({ name, inert }: { name?: string; inert?: boolean }) {
  return (
    <div className="title-bar" inert={inert}>
      <div className="flex min-w-0 items-center gap-2">
        {name ? <span className="title-server" aria-hidden="true">{name[0]}</span> : <Icon name={import.meta.env.PROD ? "users" : "discord"} size={18} />}
        <span className="truncate">{name ?? "Discord Clone"}</span>
      </div>
      <div className="absolute right-2 flex">
        <Menu label="Trợ giúp" align="end" trigger={<Icon name="help" size={18} />}>
          <strong className="block p-2">Phím tắt</strong>
          <p>Gửi tin nhắn <kbd>Enter</kbd></p>
          <p>Xuống dòng <kbd>Shift + Enter</kbd></p>
          <p>Đóng menu <kbd>Esc</kbd></p>
        </Menu>
      </div>
    </div>
  );
}

export function Avatar({ name, src, size = "md", status }: {
  name: string; src?: string | null; size?: "sm" | "md" | "lg"; status?: "online" | "offline";
}) {
  const sizes = size === "sm" ? "h-8 w-8 text-xs" : size === "lg" ? "h-12 w-12 text-base" : "h-10 w-10 text-sm";
  return (
    <span className={`relative inline-flex shrink-0 ${sizes}`}>
      {src ? <img src={src} alt="" className="h-full w-full rounded-full object-cover" />
        : <span aria-hidden="true" className="flex h-full w-full items-center justify-center rounded-full text-white"
          style={{ backgroundColor: avatarColors[Array.from(name).reduce((hash, ch) => hash + ch.charCodeAt(0), 0) % avatarColors.length] }}>
          {import.meta.env.PROD ? <span className="font-bold">{name.trim().slice(0, 2).toLocaleUpperCase() || "?"}</span> : <Icon name="discord" size={size === "sm" ? 21 : size === "lg" ? 31 : 26} />}
        </span>}
      {status && <span className={`absolute right-0 bottom-0 h-3 w-3 rounded-full border-[3px] border-[var(--surface-low)] ${
        status === "online" ? "bg-[var(--positive)]" : "bg-[var(--text-muted)]"
      }`} />}
    </span>
  );
}

export function ServerRail({ servers, activeId, onHome, onSelect, onCreate, inert }: {
  inert?: boolean;
  servers: ServerSummary[]; activeId?: string; onHome: () => void; onSelect: (id: string) => void; onCreate?: () => void;
}) {
  return (
    <aside aria-label="Điều hướng server" className="server-rail" inert={inert}>
      <button type="button" className={`server-pill server-pill-home ${activeId ? "" : "is-active"}`} aria-label="Trang chủ" aria-current={!activeId ? "page" : undefined} title="Trang chủ" onClick={onHome}>
        <Icon name={import.meta.env.PROD ? "home" : "discord"} size={26} />
      </button>
      <div className="server-divider" />
      <div className="server-stack">
        {servers.map((server) => (
          <button key={server.id} type="button" aria-label={`Mở server ${server.name}`} title={server.name} aria-current={activeId === server.id ? "page" : undefined}
            onClick={() => onSelect(server.id)} className={`server-pill ${activeId === server.id ? "is-active" : ""}`}>
            {server.imageUrl ? <img src={server.imageUrl} alt="" className="h-full w-full rounded-[inherit] object-cover" />
              : <span>{server.name.trim().split(/\s+/).filter((word) => /[\p{L}\d]/u.test(word)).slice(0, 3).map((word) => word.charAt(0).toUpperCase()).join("") || "S"}</span>}
          </button>
        ))}
        {onCreate && <button type="button" className="server-pill server-pill-add" aria-label="Tạo server" title="Tạo server" onClick={onCreate}>
          <Icon name="plus" />
        </button>}
      </div>
    </aside>
  );
}

export function UserPanel({ onLogout, micSlot, deaf, onDeafen }: {
  onLogout: () => void; micSlot?: Ref<HTMLDivElement>; deaf?: boolean; onDeafen?: () => void;
}) {
  const user = useOutletContext<UserDto | null>();
  const [muted, setMuted] = useState(() => sessionStorage.getItem("voice:self-muted") === "true");
  const [ash, setAsh] = useState(() => document.documentElement.dataset.theme === "ash");
  const name = user?.username ?? "Bạn";
  const micLabel = muted ? "Bật mic khi vào phòng" : "Tắt mic khi vào phòng";
  const soundLabel = deaf ? "Bật âm thanh thoại" : "Tắt âm thanh thoại";
  return (
    <div className="user-panel">
      <Avatar name={name} src={user?.avatarUrl} size="sm" status="online" />
      <div className="mr-auto min-w-0 px-1">
        <strong className="block truncate text-sm text-[var(--text-strong)]" title={name}>{name}</strong>
        <span className="block truncate text-xs text-[var(--text-muted)]">Trực tuyến</span>
      </div>
      {micSlot ? <div ref={micSlot} /> :
        <button type="button" className={`icon-button ${muted ? "muted" : ""}`} aria-label={micLabel} title={micLabel}
          onClick={() => { sessionStorage.setItem("voice:self-muted", String(!muted)); setMuted(!muted); }}>
          <Icon name={muted ? "micOff" : "mic"} />
        </button>}
      {onDeafen && <button type="button" className={`icon-button ${deaf ? "muted" : ""}`} aria-label={soundLabel}
        title={soundLabel} aria-pressed={deaf} onClick={onDeafen}><Icon name={deaf ? "muted" : "headphones"} /></button>}
      <Menu label="Cài đặt người dùng" above align="end" trigger={<Icon name="settings" />}>
        <p className="truncate font-semibold">{name}</p>
        <button type="button" onClick={() => {
          const theme = ash ? "dark" : "ash";
          document.documentElement.dataset.theme = theme;
          localStorage.setItem("appearance", theme);
          setAsh(!ash);
        }}>Chuyển sang {ash ? "Dark" : "Ash"}<Icon name="sparkles" size={16} /></button>
        <hr />
        <button type="button" className="muted" onClick={onLogout}>Đăng xuất <Icon name="logout" size={18} /></button>
      </Menu>
    </div>
  );
}

export function ChannelHeader({ name, type, onOpenChannels, onToggleMembers, membersOpen, channelsOpen, channelPanelId, toggleRef, memberRef, search, onSearch }: {
  channelPanelId: string; channelsOpen: boolean; toggleRef: Ref<HTMLButtonElement>; memberRef: Ref<HTMLButtonElement>;
  search: string; onSearch: (text: string) => void;
  name: string; type?: "TEXT" | "VOICE"; onOpenChannels: () => void; onToggleMembers: () => void; membersOpen: boolean;
}) {
  return (
    <header className="channel-header">
      <button type="button" className="icon-button lg:hidden" ref={toggleRef} aria-controls={channelPanelId} aria-expanded={channelsOpen} aria-label="Mở danh sách kênh" onClick={onOpenChannels}>
        <Icon name="menu" />
      </button>
      <span className="text-[var(--text-muted)]"><Icon name={type === "VOICE" ? "volume" : "hash"} size={23} /></span>
      <h1 className="min-w-0 flex-1 truncate text-base font-semibold text-[var(--text-strong)]">{name}</h1>
      {!import.meta.env.PROD && <div className="hidden items-center gap-1 sm:flex">
        <button type="button" className="icon-button" disabled aria-label="Thông báo" title="Thông báo chưa khả dụng"><Icon name="bell" /></button>
        <button type="button" className="icon-button" disabled aria-label="Tin ghim" title="Tin ghim chưa khả dụng"><Icon name="pin" /></button>
      </div>}
      <button type="button" className={`icon-button ${membersOpen ? "text-[var(--text-strong)]" : ""}`}
        aria-label={membersOpen ? "Ẩn danh sách thành viên" : "Hiện danh sách thành viên"}
        ref={memberRef} aria-expanded={membersOpen} aria-controls="server-members" title="Danh sách thành viên" onClick={onToggleMembers}>
        <Icon name="users" />
      </button>
      <label className="header-search hidden lg:flex">
        <input type="search" className="min-w-0 flex-1" placeholder="Tìm kênh" aria-label="Tìm kênh"
          value={search} onChange={(event) => onSearch(event.target.value)} />
        <Icon name="search" size={16} />
      </label>
    </header>
  );
}

export function SurfaceState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex min-h-0 flex-1 items-center justify-center p-6 text-center">
      <div className="max-w-md">
        <span className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-[var(--surface-high)] text-[var(--text-muted)]">
          <Icon name="sparkles" size={30} />
        </span>
        <h2 className="text-xl font-semibold text-[var(--text-strong)]">{title}</h2>
        {children && <div className="mt-2 text-sm leading-6 text-[var(--text-muted)]">{children}</div>}
        {action && <div className="mt-5">{action}</div>}
      </div>
    </div>
  );
}
