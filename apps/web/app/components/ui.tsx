"use client";
import Link from "next/link";
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from "react";

export function AuthCard({ title, subtitle, children, footer }: { title: string; subtitle?: string; children: ReactNode; footer?: ReactNode }) {
  return (
    <main style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 16 }}>
      <div style={{ width: "100%", boxSizing: "border-box", maxWidth: 400, background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 16, padding: 24 }}>
        <p style={{ margin: 0, fontWeight: 700, color: "var(--color-primary)" }}>Dhagabook</p>
        <h1 style={{ fontSize: 22, margin: "8px 0 4px" }}>{title}</h1>
        {subtitle && <p style={{ margin: "0 0 16px", color: "var(--color-text-muted)", fontSize: 14 }}>{subtitle}</p>}
        {children}
        {footer && <div style={{ marginTop: 16, fontSize: 14, textAlign: "center", color: "var(--color-text-muted)" }}>{footer}</div>}
      </div>
    </main>
  );
}

export function Field({ label, error, ...p }: { label: string; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label style={{ display: "block", marginBottom: 12, fontSize: 13, fontWeight: 500 }}>
      {label}
      <input {...p} aria-invalid={!!error} style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, minHeight: 44, padding: "0 12px", fontSize: 15, border: `1px solid ${error ? "var(--color-alert)" : "var(--color-border)"}`, borderRadius: 10, background: "#fff", color: "var(--color-text)" }} />
    </label>
  );
}

export function Button({ busy, children, ...p }: { busy?: boolean } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button {...p} disabled={busy || p.disabled} style={{ width: "100%", minHeight: 44, border: 0, borderRadius: 10, fontSize: 15, fontWeight: 600, cursor: "pointer", background: "var(--color-primary)", color: "#fff", opacity: busy ? 0.7 : 1 }}>
      {busy ? "Please wait…" : children}
    </button>
  );
}

export function ErrorText({ children }: { children?: string }) {
  return children ? <p role="alert" style={{ color: "#A8324A", fontSize: 13, margin: "0 0 12px" }}>{children}</p> : null;
}

export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return <Link href={href} style={{ color: "var(--color-primary)", fontWeight: 600 }}>{children}</Link>;
}
