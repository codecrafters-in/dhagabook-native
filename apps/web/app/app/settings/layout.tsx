"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Ico } from "../../components/ds";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const s = useSession();
  const path = usePathname();
  const any = s.can("settings", "view") || s.can("masters", "edit");
  if (!any) return <div className="ph"><div className="ph-t"><h1>Settings</h1></div><p className="muted" role="alert">You do not have access to settings.</p></div>;
  if (path === "/app/settings") return <>{children}</>; // the hub has no side list
  const ok = (need?: string) => !need || s.can(need as "settings", "view");
  const cur = SET_GROUPS.flatMap((g) => g.items).find((i) => path === itemHref(i));
  return (
    <div className="set-wrap">
      <div className="set-back"><Link href="/app/settings"><Ico n="chevron" size={18} />Settings</Link>{cur && <b>{cur.label}</b>}</div>
      <nav className="set-nav" aria-label="Settings sections">
        {SET_GROUPS.map((g) => (
          <div key={g.title} style={{ display: "contents" }}>
            <h3>{g.title}</h3>
            {g.items.filter((i) => ok(i.need) && (i.k !== "books" || s.team.ch)).map((i) => (
              <Link key={i.k} href={itemHref(i)} aria-current={path === itemHref(i) ? "page" : undefined}><Ico n={i.icon} size={18} />{i.label}</Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="set-body">{children}</div>
    </div>
  );
}
