import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { Icon } from "../../components/Icons";

export const actionButton = "secondary-button min-h-9 px-3 py-1.5 text-sm disabled:opacity-60";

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
      className="m-auto max-h-[92dvh] w-[min(92vw,30rem)] overflow-y-auto rounded-lg border border-white/5 bg-[var(--surface)] p-5 text-[var(--text)] shadow-2xl">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 id={label} tabIndex={-1} data-dialog-focus className="text-xl font-semibold text-[var(--text-strong)]">{title}</h2>
        <button type="button" className="icon-button" disabled={busy} onClick={onClose} aria-label="Đóng" title="Đóng"><Icon name="close" /></button>
      </div>
      {children}
    </ModalDialog>
  );
}
