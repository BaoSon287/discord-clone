import type { ReactNode } from "react";
import { Icon } from "./Icons";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="auth-scene">
      <div className="auth-brand"><Icon name="discord" size={38} /> Discord Clone</div>
      <section className="w-full max-w-[480px] rounded-xl bg-[var(--floating)] p-6 shadow-2xl shadow-black/30 sm:p-8">
        <div className="mb-6 text-center">
          <h1 className="text-2xl font-bold text-[var(--text-strong)]">{title}</h1>
          {subtitle && <p className="mt-2 text-[var(--text-muted)]">{subtitle}</p>}
        </div>
        {children}
      </section>
    </main>
  );
}

export const authLabel = "mb-2 block text-sm font-semibold text-[var(--text-strong)]";
export const authInput = "app-input mb-5 h-11 px-3 text-[var(--text-strong)]";
