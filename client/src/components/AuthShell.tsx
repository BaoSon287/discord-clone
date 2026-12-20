import type { ReactNode } from "react";
import { Icon } from "./Icons";

export function AuthShell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  return (
    <main className="auth-scene">
      <div className="auth-brand"><Icon name={import.meta.env.PROD ? "users" : "discord"} size={38} /> Discord Clone</div>
      {import.meta.env.PROD && <aside className="auth-intro hidden">
        <h2 className="text-4xl font-bold tracking-tight text-[var(--text-strong)]">Trò chuyện, gọi và xem cùng nhau.</h2>
        <ul className="space-y-4 text-[var(--text)]">
          <li className="flex items-center gap-3"><Icon name="hash" /> Nhắn tin trong các kênh riêng</li>
          <li className="flex items-center gap-3"><Icon name="headphones" /> Gọi thoại và video cùng bạn bè</li>
          <li className="flex items-center gap-3"><Icon name="apps" /> Xem YouTube cùng nhau trong Watch Party</li>
        </ul>
      </aside>}
      <section className="auth-card w-full max-w-[480px] rounded-xl bg-[var(--floating)] p-6 shadow-2xl shadow-black/30 sm:p-8">
        <div className="auth-card-header mb-6 text-center">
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
