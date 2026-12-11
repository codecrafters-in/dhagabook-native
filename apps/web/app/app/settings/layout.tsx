"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { Ico } from "../../components/ds";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const s = useSession();
  const path = usePathname(), r = useRouter();
  const any = s.can("settings", "view") || s.can("masters", "edit");
  if (!any) return <div className="ph"><div className="ph-t"><h1>Settings</h1></div><p className="muted" role="alert">You do not have access to settings.</p></div>;
  if (path === "/app/settings") return <>{children}</>; // sends the person to the first page
  const ok = (need?: string) => !need || s.can(need as "settings", "view");
  const cur = SET_GROUPS.flatMap((g) => g.items).find((i) => path === itemHref(i));
  return (
    <div className="set-wrap">
      <label className="set-pick"><span>Section</span>
        <select aria-label="Settings section" value={cur ? itemHref(cur) : ""} onChange={(e) => r.push(e.target.value)}>
          {SET_GROUPS.map((g) => <optgroup key={g.title} label={g.title}>{g.items.filter((i) => ok(i.need)).map((i) => <option key={i.k} value={itemHref(i)}>{i.label}</option>)}</optgroup>)}
        </select></label>
      <nav className="set-nav" aria-label="Settings sections">
        {SET_GROUPS.map((g) => (
          <div key={g.title} style={{ display: "contents" }}>
            <h3>{g.title}</h3>
            {g.items.filter((i) => ok(i.need) && i.k !== "books").map((i) => (
              <Link key={i.k} href={itemHref(i)} aria-current={path === itemHref(i) ? "page" : undefined}><Ico n={i.icon} size={18} />{i.label}</Link>
            ))}
          </div>
        ))}
      </nav>
      <div className="set-body">{children}</div>
    </div>
  );
}
