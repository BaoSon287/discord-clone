import { useId, useLayoutEffect, useRef, type ReactNode } from "react";

export const actionButton = "rounded bg-[#404249] px-3 py-1.5 text-sm font-semibold hover:bg-[#4e5058] disabled:opacity-60";

export function ModalDialog({ labelledBy, className, busy, onClose, children }: {
  labelledBy: string; className: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;

    const trigger = document.activeElement;
    if (element.showModal) element.showModal();
    else element.open = true;
    element.querySelector<HTMLElement>("[data-dialog-focus]")?.focus();

    return () => {
      if (element.close) element.close();
      else element.open = false;
      if (trigger instanceof HTMLElement && trigger.isConnected) trigger.focus({ preventScroll: true });
    };
  }, []);

  return (
    <dialog ref={dialog} aria-modal="true" aria-labelledby={labelledBy} className={className}
      onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}>
      {children}
    </dialog>
  );
}

export default function MembershipDialog({ title, busy, onClose, children }: {
  title: string; busy: boolean; onClose: () => void; children: ReactNode;
}) {
  const label = useId();

  return (
    <ModalDialog labelledBy={label} busy={busy} onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(92vw,28rem)] overflow-y-auto rounded-xl bg-[#313338] p-5 text-white shadow-xl backdrop:bg-black/65">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={label} tabIndex={-1} data-dialog-focus className="text-lg font-semibold">{title}</h2>
        <button type="button" className={actionButton} disabled={busy} onClick={onClose}>Đóng</button>
      </div>
      {children}
    </ModalDialog>
  );
}
