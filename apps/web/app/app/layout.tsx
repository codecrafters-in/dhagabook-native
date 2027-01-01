"use client";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { roleTitle, type TeamSummary } from "@dhagabook/shared";
import { ApiError, auth, teams, tokens } from "../lib/api";
import { AuthLayout, Button, ErrorText, Field, Skeleton } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { canDo, SessionCtx, type Session } from "./session";
import { BottomNav, QuietSwitch, Sidebar, Topbar } from "../components/shell";
import { PrintMeta } from "../components/print";
import { PlanBar } from "../components/plan-bar";
import { Setup } from "../components/setup";
import { useI18n, type Lang } from "../lib/i18n";
import { noteVisit } from "../lib/nav-trail";

type Raw = { userId: string; email: string; emailVerified: boolean; teamId: string | null; list: TeamSummary[]; language?: Lang; avatar?: string | null };


export default function Shell({ children }: { children: ReactNode }) {
  const r = useRouter();
  const path = usePathname();
  useEffect(() => { noteVisit(path); }, [path]);
  const [raw, setRaw] = useState<Raw | null>(null);
  const [name, setName] = useState("");
  const [menu, setMenu] = useState(false);
  const { setLang } = useI18n();

  const load = useCallback(async () => {
    try {
      const [first, list] = await Promise.all([auth.me(), teams.list()]); // parallel: no waterfall
      let me = first;
      // Signing in does not pick a team: open the one used last (or the only one) instead of asking every time.
      if (!me.teamId && list.length > 0) {
        const last = teams.lastUsed();
        const pick = list.find((t) => t.id === last) ?? list[0]!;
        try { await teams.switchTo(pick.id); me = await auth.me(); } catch { /* fall back to the chooser below */ }
      }
      setLang(me.language ?? "en"); // the language saved on the account, on every device
      setRaw({ ...me, list });
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) { tokens.clear(); r.replace("/login"); }
    }
  }, [r, setLang]);
  useEffect(() => { if (!tokens.get()) r.replace("/login"); else void load(); }, [r, load]);
  // An employee login is for punching in and out only: everything else is out of reach, so send them to their own screen.
  const isEmployee = raw?.list.find((t) => t.id === raw.teamId)?.role === "employee";
  useEffect(() => { if (isEmployee && path !== "/app/my-attendance" && !path.startsWith("/app/profile")) r.replace("/app/my-attendance"); }, [isEmployee, path, r]);

  const create = useSubmit(async () => { await teams.create({ name }); await load(); });

  if (!raw) return <div className="main" aria-busy="true"><Skeleton w={180} h={28} /><div style={{ height: 16 }} /><Skeleton h={120} /></div>;

  const team = raw.list.find((t) => t.id === raw.teamId);
  if (!team && raw.list.length === 0) return <Setup onDone={load} />;
  if (!team) {
    return (
      <AuthLayout title={raw.list.length ? "Choose a team" : "Create your team"} subtitle="Everything you add is shared with your team and hidden from everyone else.">
        {raw.list.map((t) => (
          <button key={t.id} className="btn ghost block" style={{ justifyContent: "space-between", marginBottom: 8 }} onClick={async () => { await teams.switchTo(t.id); await load(); }}>
            {t.name}<span className="badge">{roleTitle(t.role, t.roleName)}</span>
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

  const can: Session["can"] = (m, a) => canDo(team.access ?? team.role, m, a);
  const session: Session = { email: raw.email, emailVerified: raw.emailVerified, userId: raw.userId, team, teams: raw.list, reload: load, can, avatar: raw.avatar ?? null };
  const signOut = async () => { await auth.logOut(); r.replace("/login"); };
  return (
    <SessionCtx.Provider value={session}>
      <div className="app" data-menu={menu ? "open" : "closed"}>
        <Sidebar path={path} session={session} onNavigate={() => setMenu(false)} />
        <div className="col">
          <QuietSwitch session={session} />
          <Topbar session={session} onSignOut={signOut} onMenu={() => setMenu((m) => !m)} />
          <main className="main" id="main"><PrintMeta team={session.team.name} /><PlanBar team={session.team} />{children}</main>
        </div>
        {menu && <div className="scrim" role="presentation" onClick={() => setMenu(false)} />}
        <BottomNav path={path} session={session} moreOpen={menu} onMore={() => setMenu((m) => !m)} />
      </div>
    </SessionCtx.Provider>
  );
}
