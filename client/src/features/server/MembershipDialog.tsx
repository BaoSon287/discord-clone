import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

export const actionButton = "rounded bg-[#404249] px-3 py-1.5 text-sm font-semibold hover:bg-[#4e5058] disabled:opacity-60";

export default function MembershipDialog({ title, busy, onClose, children }: {
  title: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const label = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const element = dialog.current;
    if (element && !element.open) {
      if (element.showModal) element.showModal();
      else element.open = true;
    }
  }, []);

  return (
    <dialog ref={dialog} aria-labelledby={label} onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
      className="m-auto w-[min(92vw,28rem)] rounded-xl bg-[#313338] p-5 text-white shadow-xl backdrop:bg-black/65">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={label} className="text-lg font-semibold">{title}</h2>
        <button type="button" className={actionButton} disabled={busy} onClick={onClose}>Đóng</button>
      </div>
      {children}
    </dialog>
  );
}
