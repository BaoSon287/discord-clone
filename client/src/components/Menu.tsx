import { useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export function Menu({ label, trigger, children, className = "icon-button", align = "start", above = false }: {
  label: string; trigger: ReactNode; children: ReactNode; className?: string; align?: "start" | "end"; above?: boolean;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const panel = menu.current;
    const r = button.current.getBoundingClientRect();
    const x = align === "start" ? r.left : r.right - panel.offsetWidth;
    const y = above || r.bottom + 12 + panel.offsetHeight > innerHeight ? r.top - panel.offsetHeight - 6 : r.bottom + 6;
    panel.style.left = Math.max(8, Math.min(innerWidth - panel.offsetWidth - 8, x)) + "px";
    panel.style.top = Math.max(8, y) + "px";
    panel.focus({ preventScroll: true });
    function outside(event: Event) {
      if (event.target instanceof Node && !panel.contains(event.target) && !button.current?.contains(event.target)) setOpen(false);
    }
    function close() { setOpen(false); }
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("resize", close);
    };
  }, [open, above, align]);

  function dismiss() {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }
  return <>
    <button type="button" className={className} ref={button} aria-expanded={open} aria-controls={open ? id : undefined}
      onClick={() => setOpen(!open)} title={label} aria-label={label}>{trigger}</button>
    {open && createPortal(<div id={id} ref={menu} tabIndex={-1} className="floating-menu"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.stopPropagation(); dismiss(); }
      }} onClick={(event) => {
        if (event.target instanceof Element && event.target.closest("button")) dismiss();
      }}>{children}</div>, document.body)}
  </>;
}
