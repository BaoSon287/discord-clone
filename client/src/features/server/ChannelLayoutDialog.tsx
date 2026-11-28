import { createCategoryRequestSchema, type CategoryDto, type ChannelDto, type ChannelType } from "@discord-clone/shared";
import { useId, useState } from "react";
import MembershipDialog, { actionButton } from "./MembershipDialog";

export type LayoutAction =
  | { kind: "category"; item?: CategoryDto }
  | { kind: "channel"; categoryId: string; item?: ChannelDto }
  | { kind: "delete"; path: string; name: string };

export default function ChannelLayoutDialog({ action, busy, error, onClose, onSubmit }: {
  action: LayoutAction;
  busy: boolean;
  error: string;
  onClose: () => void;
  onSubmit: (name: string, type: ChannelType) => void;
}) {
  const [name, setName] = useState(action.kind === "delete" ? action.name : action.item?.name ?? "");
  const [type, setType] = useState<ChannelType>("TEXT");
  const [touched, setTouched] = useState(false);
  const errorId = useId();
  const deleting = action.kind === "delete";
  const validation = createCategoryRequestSchema.safeParse({ name });
  const nameError = !deleting && touched && !validation.success ? validation.error.issues[0]?.message : undefined;
  const title = deleting ? "Xác nhận xóa" : `${action.item ? "Đổi tên" : "Tạo"} ${action.kind === "category" ? "danh mục" : "kênh"}`;

  return (
    <MembershipDialog title={title} onClose={onClose} busy={busy}>
      <form className="space-y-4" onSubmit={(event) => {
        event.preventDefault();
        if (busy) return;
        if (deleting) onSubmit(action.name, type);
        else if (validation.success) onSubmit(validation.data.name, type);
      }}>
        {deleting ? <p>Bạn có muốn xóa “{action.name}”?</p> : (
          <label className="block">
            Tên {action.kind === "category" ? "danh mục" : "kênh"}
            <input className="mt-1 block w-full rounded bg-[#1e1f22] px-3 py-2" value={name}
              onChange={(event) => { setName(event.target.value); setTouched(true); }}
              onBlur={() => setTouched(true)} aria-invalid={Boolean(nameError)}
              aria-describedby={nameError ? errorId : undefined} required disabled={busy} />
          </label>
        )}
        {nameError && <p id={errorId} role="alert" className="text-sm text-red-300">{nameError}</p>}
        {action.kind === "channel" && !action.item && (
          <label className="block">
            Loại kênh
            <select className="mt-1 block w-full rounded bg-[#1e1f22] px-3 py-2" value={type}
              onChange={(event) => setType(event.target.value === "VOICE" ? "VOICE" : "TEXT")} disabled={busy}>
              <option value="TEXT">Văn bản (TEXT)</option>
              <option value="VOICE">Thoại (VOICE)</option>
            </select>
          </label>
        )}
        {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
        <button className={actionButton} disabled={busy || (!deleting && !validation.success)}>
          {busy ? "Đang lưu..." : deleting ? "Xác nhận xóa" : "Lưu"}
        </button>
      </form>
    </MembershipDialog>
  );
}
