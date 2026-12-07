"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { TeamSummary } from "@dhagabook/shared";
import { ApiError, auth, teams, tokens } from "../lib/api";
import { AuthCard, Button, ErrorText, Field } from "../components/ui";
import { useSubmit } from "../components/use-form";

type State = { email: string; teamId: string | null; list: TeamSummary[] } | null;

export default function AppHome() {
  const r = useRouter();
  const [s, setS] = useState<State>(null);
  const [name, setName] = useState("");
  const create = useSubmit(async () => { await teams.create(name); await load(); });

  async function load() {
    try {
      const [me, list] = await Promise.all([auth.me(), teams.list()]); // parallel: no waterfall
      setS({ email: me.email, teamId: me.teamId, list });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { tokens.clear(); r.replace("/login"); }
    }
  }
  useEffect(() => { if (!tokens.get()) r.replace("/login"); else void load(); }, []);

  if (!s) return <main style={{ padding: 24 }} aria-busy="true"><div style={{ height: 24, width: 160, background: "var(--color-border)", borderRadius: 6 }} /></main>;
  const active = s.list.find((t) => t.id === s.teamId);

  if (!active) {
    return (
      <AuthCard title={s.list.length ? "Choose a team" : "Create your team"} subtitle="All data is shared with your team and hidden from everyone else.">
        {s.list.map((t) => (
          <button key={t.id} onClick={async () => { await teams.switchTo(t.id); await load(); }} style={{ display: "block", width: "100%", minHeight: 44, marginBottom: 8, textAlign: "start", padding: "0 12px", border: "1px solid var(--color-border)", borderRadius: 10, background: "#fff", fontSize: 15 }}>
            {t.name} <span style={{ color: "var(--color-text-muted)", fontSize: 12 }}>· {t.role}</span>
          </button>
        ))}
        <form onSubmit={create.submit} style={{ marginTop: 12 }}>
          <Field label="New team name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          <ErrorText>{create.error}</ErrorText>
          <Button busy={create.busy} type="submit">Create team</Button>
        </form>
      </AuthCard>
    );
  }
  return (
    <main style={{ padding: 24, maxWidth: 720, margin: "0 auto" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
        <h1 style={{ fontSize: 22, margin: 0 }}>{active.name}</h1>
        <button onClick={async () => { await auth.logOut(); r.replace("/login"); }} style={{ minHeight: 44, padding: "0 16px", border: "1px solid var(--color-border)", borderRadius: 10, background: "#fff" }}>Sign out</button>
      </header>
      <p style={{ color: "var(--color-text-muted)" }}>Signed in as {s.email} · {active.role}</p>
      <section style={{ background: "var(--color-surface)", border: "1px solid var(--color-border)", borderRadius: 16, padding: 16 }}>
        <h2 style={{ fontSize: 16, marginTop: 0 }}>Your team is ready</h2>
        <p style={{ margin: 0, color: "var(--color-text-muted)" }}>Products, parties, stock and invoices arrive in the next sprints. Everything you add here will be visible only to {active.name}.</p>
      </section>
    </main>
  );
}
