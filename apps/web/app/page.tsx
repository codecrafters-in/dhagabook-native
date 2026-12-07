import Link from "next/link";

export default function Home() {
  const btn = { display: "inline-flex", alignItems: "center", minHeight: 44, padding: "0 20px", borderRadius: 10, fontWeight: 600, textDecoration: "none" } as const;
  return (
    <main style={{ padding: 24, maxWidth: 560, margin: "0 auto" }}>
      <h1 style={{ color: "var(--color-primary)" }}>Dhagabook</h1>
      <p style={{ color: "var(--color-text-muted)" }}>Billing, stock and parties for your textile business. One team, one shared set of books.</p>
      <p style={{ display: "flex", gap: 12 }}>
        <Link href="/signup" style={{ ...btn, background: "var(--color-primary)", color: "#fff" }}>Create account</Link>
        <Link href="/login" style={{ ...btn, border: "1px solid var(--color-border)", background: "#fff", color: "var(--color-text)" }}>Sign in</Link>
      </p>
    </main>
  );
}
