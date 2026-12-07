"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import type { TeamSummary } from "@dhagabook/shared";
import { ApiError, auth, teams, tokens } from "../lib/api";
import { AuthLayout, Brand, Button, ErrorText, Field, Icon, Skeleton } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { canDo, SessionCtx, type Session } from "./session";
import { LanguageSwitch, useI18n } from "../lib/i18n";

type Raw = { userId: string; email: string; emailVerified: boolean; teamId: string | null; list: TeamSummary[] };


export default function Shell({ children }: { children: ReactNode }) {
  const r = useRouter();
  const { t } = useI18n();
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

  const can: Session["can"] = (m, a) => canDo(team.role, m, a);
  const session: Session = { email: raw.email, emailVerified: raw.emailVerified, userId: raw.userId, team, teams: raw.list, reload: load, can };
  // Menus are hidden when the role or CH right is missing; the API refuses the same requests regardless.
  const nav = [
    { href: "/app", label: t("nav.home"), icon: "home" as const, show: true },
    { href: "/app/products", label: t("nav.products"), icon: "box" as const, show: can("products", "view"), match: "/app/products" },
    { href: "/app/pricelists", label: t("nav.pricelists"), icon: "receipt" as const, show: can("products", "view") },
    { href: "/app/sales", label: "Sales", icon: "receipt" as const, show: can("sales", "view"), match: "/app/sales" },
    { href: "/app/purchase", label: "Purchase", icon: "receipt" as const, show: can("purchase", "view"), match: "/app/purchase" },
    { href: "/app/payments", label: "Payments", icon: "receipt" as const, show: can("payments", "view"), match: "/app/payments" },
    { href: "/app/reports", label: "Reports", icon: "book" as const, show: can("reports", "view"), match: "/app/reports" },
    { href: "/app/stock", label: "Stock", icon: "box" as const, show: can("stock", "view"), match: "/app/stock" },
    { href: "/app/parties", label: "Parties", icon: "team" as const, show: can("parties", "view"), match: "/app/parties" },
    { href: "/app/ageing", label: "Ageing", icon: "receipt" as const, show: can("parties", "view") },
    { href: "/app/accounts", label: "Cash & bank", icon: "book" as const, show: can("parties", "view") },
    { href: "/app/team", label: t("nav.team"), icon: "team" as const, show: true },
    { href: "/app/ch", label: t("nav.ch"), icon: "book" as const, show: team.ch },
    { href: "/app/settings/company", label: t("nav.settings"), icon: "gear" as const, show: can("settings", "view") || can("masters", "edit"), match: "/app/settings" },
    { href: "/app/security", label: t("nav.security"), icon: "lock" as const, show: true },
  ].filter((n) => n.show);
  const links = nav.map((n) => <Link key={n.href} href={n.href} aria-current={(n.match ?? n.href) === "/app" ? (path === "/app" ? "page" : undefined) : path.startsWith(n.match ?? n.href) ? "page" : undefined}><Icon name={n.icon} />{n.label}</Link>);
  const signOut = async () => { await auth.logOut(); r.replace("/login"); };
  return (
    <SessionCtx.Provider value={session}>
      <div className="shell">
        <aside className="side">
          <Brand />
          <nav className="nav" aria-label="Main">{links}</nav>
          <div style={{ marginTop: "auto" }}>
            <p className="muted" style={{ fontSize: 13, margin: "0 0 8px", overflowWrap: "anywhere" }}>{raw.email}</p>
            <div style={{ marginBottom: 8 }}><LanguageSwitch /></div>
            <Button variant="ghost" block size="sm" onClick={signOut}>{t("nav.signout")}</Button>
          </div>
        </aside>
        <div>
          <header className="top"><Brand /><span style={{ display: "flex", gap: 8, alignItems: "center" }}><LanguageSwitch /><Button variant="ghost" size="sm" onClick={signOut}>{t("nav.signout")}</Button></span></header>
          <main className="content">{children}</main>
        </div>
        <nav className="tabbar" aria-label="Main" style={{ gridAutoFlow: "column", gridAutoColumns: "minmax(72px, 1fr)" }}>{links}</nav>
      </div>
    </SessionCtx.Provider>
  );
}
