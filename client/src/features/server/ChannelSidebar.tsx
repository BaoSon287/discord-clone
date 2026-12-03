import type { CategoryDto, ChannelType } from "@discord-clone/shared";
import { useState } from "react";
import ChannelLayoutDialog, { type LayoutAction } from "./ChannelLayoutDialog";
import { writeChannelLayout } from "./server.api";

const control = "rounded px-1.5 py-1 text-[#b5bac1] hover:bg-[#404249] hover:text-white disabled:opacity-40";
const categoryPath = (id: string) => `/${id}`;
const channelsPath = (id: string) => `${categoryPath(id)}/channels`;

function LayoutControls({ name, index, length, disabled, move, edit, remove }: {
  name: string; index: number; length: number; disabled: boolean;
  move: (position: number) => void; edit: (trigger: HTMLButtonElement) => void; remove: (trigger: HTMLButtonElement) => void;
}) {
  return (
    <div className="flex shrink-0 items-center text-xs">
      <button type="button" className={control} disabled={disabled || index === 0} onClick={() => move(index - 1)} aria-label={`Đưa ${name} lên`} title="Lên">↑</button>
      <button type="button" className={control} disabled={disabled || index === length - 1} onClick={() => move(index + 1)} aria-label={`Đưa ${name} xuống`} title="Xuống">↓</button>
      <button type="button" className={control} disabled={disabled} onClick={(event) => edit(event.currentTarget)} aria-label={`Đổi tên ${name}`} title="Đổi tên">Sửa</button>
      <button type="button" className={control} disabled={disabled} onClick={(event) => remove(event.currentTarget)} aria-label={`Xóa ${name}`} title="Xóa">×</button>
    </div>
  );
}

export default function ChannelSidebar({ serverId, token, categories, selectedId, canManage, select, reload }: {
  serverId: string; token: string; categories: CategoryDto[]; selectedId?: string; canManage: boolean;
  select: (id: string) => void; reload: () => Promise<void>;
}) {
  const [action, setAction] = useState<LayoutAction>();
  const [busy, setBusy] = useState(false);
  const [needsRefresh, setNeedsRefresh] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const disabled = busy || needsRefresh;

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
    <div className="flex-1 overflow-y-auto px-2 py-4">
      {canManage && <button type="button" className={`${control} mb-2 text-sm`} disabled={disabled}
        onClick={(event) => open({ kind: "category" }, event.currentTarget)}>+ Tạo danh mục</button>}
      {busy && !action && <p role="status" className="px-2 text-sm">Đang cập nhật...</p>}
      {success && <p role="status" className="px-2 text-sm text-green-300">{success}</p>}
      {error && !action && <p role="alert" className="px-2 text-sm text-red-300">{error}</p>}
      {needsRefresh && <button type="button" className={control} disabled={busy} onClick={async () => {
        setBusy(true);
        await sync();
        setBusy(false);
      }}>Tải lại danh sách</button>}
      {categories.length === 0 && <p className="px-2 text-sm text-[#b5bac1]">Chưa có danh mục.</p>}
      {categories.map((category, index) => (
        <section key={category.id} className="mb-5">
          <div className="flex min-w-0 items-center justify-between">
            <h2 className="truncate px-2 text-xs font-bold uppercase tracking-wide text-[#949ba4]">{category.name}</h2>
            {canManage && <>
              <button type="button" className={control} disabled={disabled} onClick={(event) => open({ kind: "channel", categoryId: category.id }, event.currentTarget)}
                aria-label={`Tạo kênh trong ${category.name}`} title="Tạo kênh">+</button>
              <LayoutControls name={category.name} index={index} length={categories.length} disabled={disabled}
                move={(position) => { void move(categoryPath(category.id), position); }}
                edit={(trigger) => open({ kind: "category", item: category }, trigger)}
                remove={(trigger) => open({ kind: "delete", path: categoryPath(category.id), name: category.name }, trigger)} />
            </>}
          </div>
          {category.channels.length === 0 && <p className="px-2 text-sm text-[#949ba4]">Chưa có kênh.</p>}
          <div className="mt-1 space-y-0.5">
            {category.channels.map((channel, index) => {
              const path = `${channelsPath(category.id)}/${channel.id}`;
              return (
                <div key={channel.id} className="flex items-center">
                  <button type="button" onClick={() => select(channel.id)}
                    aria-pressed={selectedId === channel.id}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded px-2 py-1.5 text-left ${selectedId === channel.id
                      ? "bg-[#404249] text-white" : "text-[#949ba4] hover:bg-[#35373c] hover:text-[#dbdee1]"}`}>
                    <span className="text-xl" aria-hidden="true">{channel.type === "TEXT" ? "#" : "🔊"}</span>
                    <span className="truncate font-medium">{channel.name}</span>
                  </button>
                  {canManage && <LayoutControls name={channel.name} index={index} length={category.channels.length} disabled={disabled}
                    move={(position) => { void move(path, position); }}
                    edit={(trigger) => open({ kind: "channel", categoryId: category.id, item: channel }, trigger)}
                    remove={(trigger) => open({ kind: "delete", path, name: channel.name }, trigger)} />}
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {canManage && action && <ChannelLayoutDialog action={action} busy={busy} error={error}
        onClose={() => { setAction(undefined); setError(""); }} onSubmit={submit} />}
    </div>
  );
}
