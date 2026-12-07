"use client";
import Link from "next/link";
import { LanguageSwitch } from "../lib/i18n";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";

export function Brand() { return <span className="brand"><span className="logo" aria-hidden="true">D</span>Dhagabook</span>; }

export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <div className="auth">
      <aside className="auth-side" aria-hidden="true">
        <Brand />
        <h2>Billing, stock and parties for your textile business.</h2>
        <p>One team, one shared set of books. Your data is private to your team.</p>
        <ul><li>Shared with everyone on your team</li><li>Hidden from every other business</li><li>Fast on phones and slow networks</li></ul>
      </aside>
      <main className="auth-main">
        <div className="card">
          <Brand />
          <h1>{title}</h1>
          {subtitle && <p className="sub">{subtitle}</p>}
          {children}
          {footer && <div className="foot">{footer}</div>}
        </div>
        <div style={{ position: "fixed", insetBlockEnd: 12, insetInlineEnd: 12 }}><LanguageSwitch /></div>
      </main>
    </div>
  );
}

export function Field({ label, error, ...p }: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="field">{label}<input {...p} aria-invalid={!!error} /></label>;
}
export function Select({ label, children, ...p }: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  return <label className="field">{label}<select {...p}>{children}</select></label>;
}
export function Button({ busy, variant, block, size, children, ...p }: { busy?: boolean; variant?: "ghost" | "danger"; block?: boolean; size?: "sm" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} disabled={busy || p.disabled} className={["btn", variant, block && "block", size].filter(Boolean).join(" ")}>{busy ? "Please wait…" : children}</button>;
}
export function ErrorText({ children }: { children?: string }) { return children ? <p role="alert" className="err">{children}</p> : null; }
export function Notice({ children }: { children?: ReactNode }) { return children ? <p role="status" className="ok">{children}</p> : null; }
export function TextLink({ href, children }: { href: string; children: ReactNode }) { return <Link href={href}>{children}</Link>; }
export function Skeleton({ w = "100%", h = 20 }: { w?: number | string; h?: number }) { return <div className="skel" style={{ width: w, height: h }} />; }

const paths = {
  home: "M3 11l9-8 9 8M5 10v10h14V10",
  team: "M16 19v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M9.5 10a3.5 3.5 0 100-7 3.5 3.5 0 000 7zM21 19v-1a4 4 0 00-3-3.9M16 3.1a3.5 3.5 0 010 6.8",
  lock: "M6 11V8a6 6 0 1112 0v3M5 11h14v10H5z",
  box: "M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8",
  receipt: "M6 3h12v18l-3-2-3 2-3-2-3 2V3zM9 8h6M9 12h6",
  book: "M4 4h12a4 4 0 014 4v12H8a4 4 0 01-4-4V4zM8 4v16",
  gear: "M12 15a3 3 0 100-6 3 3 0 000 6zM19.4 15a1.7 1.7 0 00.3 1.8l.1.1a2 2 0 11-2.8 2.8l-.1-.1a1.7 1.7 0 00-1.8-.3 1.7 1.7 0 00-1 1.5V21a2 2 0 11-4 0v-.1a1.7 1.7 0 00-1.1-1.5 1.7 1.7 0 00-1.8.3l-.1.1a2 2 0 11-2.8-2.8l.1-.1a1.7 1.7 0 00.3-1.8 1.7 1.7 0 00-1.5-1H3a2 2 0 110-4h.1a1.7 1.7 0 001.5-1.1 1.7 1.7 0 00-.3-1.8l-.1-.1a2 2 0 112.8-2.8l.1.1a1.7 1.7 0 001.8.3H9a1.7 1.7 0 001-1.5V3a2 2 0 114 0v.1a1.7 1.7 0 001 1.5 1.7 1.7 0 001.8-.3l.1-.1a2 2 0 112.8 2.8l-.1.1a1.7 1.7 0 00-.3 1.8V9a1.7 1.7 0 001.5 1H21a2 2 0 110 4h-.1a1.7 1.7 0 00-1.5 1z",
  users: "M17 20v-1a4 4 0 00-4-4H7a4 4 0 00-4 4v1M10 11a4 4 0 100-8 4 4 0 000 8z",
} as const;
export function Icon({ name }: { name: keyof typeof paths }) { return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>; }
