"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { TeamSummary } from "@dhagabook/shared";
import { ApiError, auth, teams, tokens } from "../lib/api";
import { AuthLayout, Brand, Button, ErrorText, Field, Icon, Skeleton } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { SessionCtx, type Session } from "./session";

type Raw = { userId: string; email: string; emailVerified: boolean; teamId: string | null; list: TeamSummary[] };
const NAV = [{ href: "/app", label: "Home", icon: "home" }, { href: "/app/team", label: "Team", icon: "team" }, { href: "/app/security", label: "Security", icon: "lock" }] as const;

export default function Shell({ children }: { children: ReactNode }) {
  const r = useRouter();
  const path = usePathname();
  const [raw, setRaw] = useState<Raw | null>(null);
  const [name, setName] = useState("");

  const load = useCallback(async () => {
    try {
      const [me, list] = await Promise.all([auth.me(), teams.list()]); // parallel: no waterfall
      setRaw({ ...me, list });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { tokens.clear(); r.replace("/login"); }
    }
  }, [r]);
  useEffect(() => { if (!tokens.get()) r.replace("/login"); else void load(); }, [r, load]);

  const create = useSubmit(async () => { await teams.create(name); await load(); });

  if (!raw) return <div className="content" aria-busy="true"><Skeleton w={180} h={28} /><div style={{ height: 16 }} /><Skeleton h={120} /></div>;

  const team = raw.list.find((t) => t.id === raw.teamId);
  if (!team) {
    return (
      <AuthLayout title={raw.list.length ? "Choose a team" : "Create your team"} subtitle="Everything you add is shared with your team and hidden from everyone else.">
        {raw.list.map((t) => (
          <button key={t.id} className="btn ghost block" style={{ justifyContent: "space-between", marginBottom: 8 }} onClick={async () => { await teams.switchTo(t.id); await load(); }}>
            {t.name}<span className="badge">{t.role}</span>
          </button>
        ))}
        <form onSubmit={create.submit} style={{ marginTop: raw.list.length ? 16 : 0 }}>
          <Field label={raw.list.length ? "Or create a new team" : "Team name"} placeholder="e.g. Asha Textiles" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />
          <ErrorText>{create.error}</ErrorText>
          <Button block busy={create.busy} type="submit">Create team</Button>
        </form>
      </AuthLayout>
    );
  }

  const session: Session = { email: raw.email, emailVerified: raw.emailVerified, userId: raw.userId, team, teams: raw.list, reload: load };
  const links = NAV.map((n) => <Link key={n.href} href={n.href} aria-current={path === n.href ? "page" : undefined}><Icon name={n.icon} />{n.label}</Link>);
  const signOut = async () => { await auth.logOut(); r.replace("/login"); };
  return (
    <SessionCtx.Provider value={session}>
      <div className="shell">
        <aside className="side">
          <Brand />
          <nav className="nav" aria-label="Main">{links}</nav>
          <div style={{ marginTop: "auto" }}>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 8px", overflowWrap: "anywhere" }}>{raw.email}</p>
            <Button variant="ghost" block size="sm" onClick={signOut}>Sign out</Button>
          </div>
        </aside>
        <div>
          <header className="top"><Brand /><Button variant="ghost" size="sm" onClick={signOut}>Sign out</Button></header>
          <main className="content">{children}</main>
        </div>
        <nav className="tabbar" aria-label="Main">{links}</nav>
      </div>
    </SessionCtx.Provider>
  );
}
