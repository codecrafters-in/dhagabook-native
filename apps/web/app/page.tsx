import Link from "next/link";
import { Brand } from "./components/ui";

export default function Home() {
  return (
    <main className="auth-main" style={{ minHeight: "100dvh" }}>
      <div className="card" style={{ maxWidth: 520, width: "100%" }}>
        <Brand />
        <h1 style={{ color: "var(--color-primary)", fontSize: 32, margin: "20px 0 8px" }}>Dhagabook</h1>
        <p className="muted" style={{ marginTop: 0 }}>Billing, stock and parties for your textile business. One team, one shared set of books, private from everyone else.</p>
        <p style={{ display: "flex", gap: 12, flexWrap: "wrap", marginBottom: 0 }}>
          <Link href="/signup" className="btn" style={{ color: "#fff" }}>Create account</Link>
          <Link href="/login" className="btn ghost" style={{ color: "var(--color-text)" }}>Sign in</Link>
        </p>
      </div>
    </main>
  );
}
