import type { CategoryDto, ChannelType } from "@discord-clone/shared";
import { Menu } from "../../components/Menu";
import { Icon } from "../../components/Icons";
import { Fragment, useState, type Ref } from "react";
import ChannelLayoutDialog, { type LayoutAction } from "./ChannelLayoutDialog";
import { writeChannelLayout } from "./server.api";

const control = "rounded px-1.5 py-1 text-[var(--text-muted)] hover:bg-[var(--surface-high)] hover:text-[var(--text-strong)] disabled:opacity-40";
const categoryPath = (id: string) => `/${id}`;
const channelsPath = (id: string) => `${categoryPath(id)}/channels`;

function LayoutControls({ name, index, length, disabled, move, edit, remove }: {
  name: string; index: number; length: number; disabled: boolean;
  move: (position: number) => void; edit: (trigger: HTMLButtonElement) => void; remove: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <div className="row-actions">
      <Menu label={`Tùy chọn ${name}`} trigger={<Icon name="settings" size={16} />}>
        <button type="button" disabled={disabled} onClick={(event) => edit(event.currentTarget)} aria-label={`Đổi tên ${name}`}>Đổi tên <Icon name="edit" size={16} /></button>
        <button type="button" disabled={disabled || index === 0} onClick={() => move(index - 1)} aria-label={`Đưa ${name} lên`}>Đưa lên ↑</button>
        <button type="button" disabled={disabled || index === length - 1} onClick={() => move(index + 1)} aria-label={`Đưa ${name} xuống`}>Đưa xuống ↓</button>
        <hr />
        <button type="button" className="muted" disabled={disabled} onClick={(event) => remove(event.currentTarget)} aria-label={`Xóa ${name}`}>Xóa <Icon name="trash" size={16} /></button>
      </Menu>
    </div>
  );
}

export default function ChannelSidebar({ rosterSlot, serverName, onMembers, onHome, onClose, serverId, token, categories, search, onSearch, selectedId, canManage, select, reload }: {
  rosterSlot: Ref<HTMLDivElement>; serverName: string; onMembers: () => void; onHome: () => void; onClose: () => void;
  serverId: string; token: string; categories: CategoryDto[]; search: string; onSearch?: (value: string) => void; selectedId?: string; canManage: boolean;
  select: (id: string) => void; reload: () => Promise<void>;
}) {
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [action, setAction] = useState<LayoutAction>();
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const disabled = busy || needsRefresh;
  const query = search.trim().toLocaleLowerCase();
  const matches = (name: string) => name.toLocaleLowerCase().includes(query);

  function open(value: LayoutAction, trigger: HTMLButtonElement) {
    trigger.focus({ preventScroll: true });
    setError("");
    setSuccess("");
    setAction(value);
  }

  async function sync() {
    try {
      await reload();
      setNeedsRefresh(false);
      setError("");
      setSuccess("Đã cập nhật danh sách kênh.");
    } catch {
      setNeedsRefresh(true);
      setError("Đã lưu thay đổi. Chưa tải được danh sách kênh.");
    }
  }

  async function mutate(write: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await write();
      setAction(undefined);
      await sync();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Không thể lưu thay đổi");
    } finally {
      setBusy(false);
    }
  }

  function submit(name: string, type: ChannelType) {
    if (!action) return;
    switch (action.kind) {
      case "delete":
        return mutate(() => writeChannelLayout(token, serverId, action.path, "DELETE"));
      case "category":
        return mutate(() => action.item
          ? writeChannelLayout(token, serverId, categoryPath(action.item.id), "PATCH", { name })
          : writeChannelLayout(token, serverId, "", "POST", { name }));
      case "channel":
        return mutate(() => action.item
          ? writeChannelLayout(token, serverId, `${channelsPath(action.categoryId)}/${action.item.id}`, "PATCH", { name })
          : writeChannelLayout(token, serverId, channelsPath(action.categoryId), "POST", { name, type }));
    }
  }

  function move(path: string, position: number) {
    return mutate(() => writeChannelLayout(token, serverId, path, "PATCH", { position }));
  }

  return (
    <>
      <div className="server-heading">
        <Menu label={serverName} className="server-name" trigger={<><span className="truncate">{serverName}</span><Icon name="chevronDown" size={16} /></>}>
          <button type="button" onClick={onMembers}>Thành viên <Icon name="users" size={17} /></button>
          {canManage && <button type="button" disabled={disabled}
            onClick={(event) => open({ kind: "category" }, event.currentTarget)}>Tạo danh mục <Icon name="plus" size={18} /></button>}
          <hr />
          <button type="button" onClick={onHome}>Trang chủ <Icon name="home" size={17} /></button>
        </Menu>
        <button type="button" className="icon-button lg:hidden" aria-label="Đóng danh sách kênh" onClick={onClose}><Icon name="close" /></button>
      </div>
      {import.meta.env.PROD && onSearch && <label className="mx-2 mt-3 flex min-h-10 items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface-lowest)] px-3 lg:hidden">
        <Icon name="search" size={16} />
        <input type="search" aria-label="Lọc danh sách kênh" placeholder="Tìm kênh" value={search} onChange={(event) => onSearch(event.target.value)} className="min-w-0 flex-1 text-sm" />
      </label>}
      <div className="channel-scroll min-h-0 flex-1 overflow-y-auto px-2 py-3">
        {busy && !action && <p role="status" className="px-2 text-sm">Đang cập nhật...</p>}
        {success && <p role="status" className="px-2 text-sm text-green-300">{success}</p>}
        {error && !action && <p role="alert" className="px-2 text-sm text-red-300">{error}</p>}
        {needsRefresh && <button type="button" className={control} disabled={busy} onClick={async () => {
          setBusy(true);
          await sync();
          setBusy(false);
        }}>Tải lại danh sách</button>}
        {categories.length === 0 && <p className="px-2 text-sm text-[#b5bac1]">Chưa có danh mục.</p>}
        {query && !categories.some((category) => category.channels.some((channel) => matches(channel.name))) &&
          <p role="status" className="px-2 text-sm">Không tìm thấy kênh.</p>}
        {categories.map((category, index) => (!query || category.channels.some((channel) => matches(channel.name))) && (
          <section key={category.id} className="channel-section">
            <details open={!!query || !collapsed.includes(category.id)} onToggle={(event) => {
              if (query) return;
              const expanded = event.currentTarget.open;
              setCollapsed((ids) => expanded ? ids.filter((id) => id !== category.id)
                : ids.includes(category.id) ? ids : [...ids, category.id]);
            }}>
              <summary className="group category-row">
                <h2 title={category.name} className="truncate">{category.name}</h2>
                <Icon name="chevronDown" size={13} className="category-chevron" />
                {canManage && <>
                  <button type="button" className={control} disabled={disabled} onClick={(event) => open({ kind: "channel", categoryId: category.id }, event.currentTarget)}
                    aria-label={`Tạo kênh trong ${category.name}`} title="Tạo kênh"><Icon name="plus" size={17} /></button>
                  <LayoutControls name={category.name} index={index} length={categories.length} disabled={disabled}
                    move={(position) => { void move(categoryPath(category.id), position); }}
                    edit={(trigger) => open({ kind: "category", item: category }, trigger)}
                    remove={(trigger) => open({ kind: "delete", path: categoryPath(category.id), name: category.name }, trigger)} />
                </>}
              </summary>
              {category.channels.length === 0 && <p className="px-2 text-sm text-[var(--text-muted)]">Chưa có kênh.</p>}
              <div className="mt-1 space-y-0.5">
                {category.channels.map((channel, index) => {
                  if (!matches(channel.name)) return null;
                  const path = `${channelsPath(category.id)}/${channel.id}`;
                  return (
                    <Fragment key={channel.id}>
                      <div className={`group channel-row ${selectedId === channel.id ? "selected" : ""}`}>
                        <button type="button" onClick={() => select(channel.id)}
                          title={channel.name} aria-pressed={selectedId === channel.id}
                          className="channel-select">
                          <Icon name={channel.type === "TEXT" ? "hash" : "volume"} size={19} className="shrink-0" />
                          <span className="truncate font-medium">{channel.name}</span>
                        </button>
                        {canManage && <LayoutControls name={channel.name} index={index} length={category.channels.length} disabled={disabled}
                          move={(position) => { void move(path, position); }}
                          edit={(trigger) => open({ kind: "channel", categoryId: category.id, item: channel }, trigger)}
                          remove={(trigger) => open({ kind: "delete", path, name: channel.name }, trigger)} />}
                      </div>
                      {channel.type === "VOICE" && selectedId === channel.id && <div ref={rosterSlot} />}
                    </Fragment>
                  );
                })}
              </div>
            </details>
          </section>
        ))}
        {canManage && action && <ChannelLayoutDialog action={action} busy={busy} error={error}
          onClose={() => { setAction(undefined); setError(""); }} onSubmit={submit} />}
      </div>
    </>
  );
}
