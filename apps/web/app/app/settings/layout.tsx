"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";
import { Ico } from "../../components/ds";
import { useSession } from "../session";
import { itemHref, SET_GROUPS } from "./nav";

export default function SettingsLayout({ children }: { children: ReactNode }) {
  const s = useSession();
  const path = usePathname(), r = useRouter(), body = useRef<HTMLDivElement>(null);
  // On a computer only this part scrolls and the list stays still, so a newly opened page has to be brought to its top.
  useEffect(() => { body.current?.scrollTo(0, 0); }, [path]);
  const any = s.can("settings", "view") || s.can("masters", "edit");
  if (!any) return <div className="ph"><div className="ph-t"><h1>Settings</h1></div><p className="muted" role="alert">You do not have access to settings.</p></div>;
  if (path === "/app/settings") return <>{children}</>; // sends the person to the first page
  const groups = SET_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => s.can(i.need, "view")) })).filter((g) => g.items.length > 0);
  const cur = groups.flatMap((g) => g.items).find((i) => path === itemHref(i));
  return (
    <div className="set-wrap">
      <label className="set-pick"><span>Section</span>
        <select aria-label="Settings section" value={cur ? itemHref(cur) : ""} onChange={(e) => r.push(e.target.value)}>
          {groups.map((g) => <optgroup key={g.title} label={g.title}>{g.items.map((i) => <option key={i.k} value={itemHref(i)}>{i.label}</option>)}</optgroup>)}
          <optgroup label="Account"><option value="/app/profile">My account</option><option value="/delete-account">Delete my account</option></optgroup>
        </select></label>
      <nav className="set-nav" aria-label="Settings sections">
        <strong className="set-nt">Settings</strong>
        {groups.map((g) => (
          <div key={g.title} role="group" aria-label={g.title}>
            <span className="set-gt" aria-hidden="true">{g.title}</span>
            {g.items.map((i) => <Link key={i.k} href={itemHref(i)} aria-current={path === itemHref(i) ? "page" : undefined}><Ico n={i.icon} size={18} />{i.label}</Link>)}
          </div>
        ))}
        <div role="group" aria-label="Account">
          <span className="set-gt" aria-hidden="true">Account</span>
          <Link href="/app/profile"><Ico n="user" size={18} />My account</Link>
          <Link href="/delete-account"><Ico n="trash" size={18} />Delete my account</Link>
        </div>
      </nav>
      <div className="set-body" ref={body}>{children}</div>
    </div>
  );
}
