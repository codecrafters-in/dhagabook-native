"use client";
import Link from "next/link";
import { useRef } from "react";
import { useI18n, type Lang } from "../lib/i18n";
import { Ico } from "./ds";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function Brand() { return <span className="brand" style={{ padding: 0 }}><span className="lg" aria-hidden="true"><Ico n="logo" size={20} /></span><span className="bt"><strong>dhagabook</strong></span></span>; }

const PILLS: { l: Lang; t: string }[] = [{ l: "en", t: "English" }, { l: "hi", t: "हिन्दी" }, { l: "gu", t: "ગુજરાતી" }];
export function AuthLayout({ title, subtitle, children, footer, bare }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode; bare?: boolean }) {
  const { lang, setLang } = useI18n();
  return (
    <div className="auth2">
      <aside className="hero" aria-hidden="true">
        <div className="in">
          <Brand />
          <h2>Billing, stock and parties for your textile business.</h2>
          <p>One team, one shared set of books. Your data is private to your team.</p>
          <div className="ticks">
            <span><i><Ico n="check" size={14} stroke={2.6} /></i>Shared with everyone on your team</span>
            <span><i><Ico n="check" size={14} stroke={2.6} /></i>Hidden from every other business</span>
            <span><i><Ico n="check" size={14} stroke={2.6} /></i>Fast on phones and slow networks</span>
          </div>
        </div>
      </aside>
      <main className="form">
        <div className="fw">
          <div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>
          {bare ? children : <div className="panel">{children}</div>}
          {footer && <p className="foot">{footer}</p>}
          <div className="langs" role="group" aria-label="Language">{PILLS.map((x) => <button type="button" key={x.l} className={lang === x.l ? "on" : undefined} aria-pressed={lang === x.l} onClick={() => setLang(x.l)}>{x.t}</button>)}</div>
        </div>
      </main>
    </div>
  );
}

export function Field({ label, error, ...p }: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <label className="fld">{label}<span className="box" data-invalid={error ? "true" : undefined}><input {...p} aria-invalid={!!error} /></span></label>;
}
export function Button({ busy, variant, block, size, children, ...p }: { busy?: boolean; variant?: "ghost" | "danger" | "soft"; block?: boolean; size?: "sm" } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button {...p} disabled={busy || p.disabled} className={["btn", variant, block && "block", size].filter(Boolean).join(" ")}>{busy ? "Please wait…" : children}</button>;
}
export function ErrorText({ children }: { children?: string }) { return children ? <p role="alert" className="err">{children}</p> : null; }
export function Notice({ children }: { children?: ReactNode }) { return children ? <p role="status" className="ok">{children}</p> : null; }
export function TextLink({ href, children }: { href: string; children: ReactNode }) { return <Link href={href}>{children}</Link>; }
export function Skeleton({ w = "100%", h = 20 }: { w?: number | string; h?: number }) { return <div className="skel" style={{ width: w, height: h }} />; }


/** Six one-digit boxes (design .otp). Handles typing, backspace and pasting a whole code. */
export function Otp({ value, onChange, label = "6-digit code" }: { value: string; onChange: (v: string) => void; label?: string }) {
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const d = value.padEnd(6, " ").slice(0, 6).split("");
  const set = (i: number, c: string) => { const a = d.slice(); a[i] = c || " "; onChange(a.join("").replace(/\s+$/, "")); };
  return (
    <div role="group" aria-label={label} className="otp">
      {d.map((c, i) => (
        <input key={i} ref={(el) => { refs.current[i] = el; }} aria-label={`${label}, digit ${i + 1}`} inputMode="numeric" autoComplete={i === 0 ? "one-time-code" : "off"} maxLength={1} value={c.trim()}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(-1); set(i, v); if (v && i < 5) refs.current[i + 1]?.focus(); }}
          onKeyDown={(e) => { if (e.key === "Backspace" && !d[i]?.trim() && i > 0) refs.current[i - 1]?.focus(); }}
          onPaste={(e) => { const t = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6); if (t) { e.preventDefault(); onChange(t); refs.current[Math.min(t.length, 5)]?.focus(); } }} />
      ))}
    </div>
  );
}
