"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { Module } from "@dhagabook/shared";
import { parties as partiesApi, teams as teamsApi } from "../lib/api";
import { useSession, type Session } from "../app/session";
import { Btn, Ico, Input, usePop } from "./ds";
import { Modal } from "./acct-ui";
import type { IconName } from "./icons";

/** The menu, exactly as in the design (Dashboard.dc.html). `mod` gates the entry by role; the API refuses the same requests anyway. */
type Leaf = { href: string; label: string };
type Group = { id: string; label: string; icon: IconName; mod?: Module; items: Leaf[] } | { id: string; label: string; icon: IconName; mod?: Module; href: string };
const MENU: Group[] = [
  { id: "me", label: "My attendance", icon: "staff", href: "/app/my-attendance" },
  { id: "home", label: "Home", icon: "home", href: "/app" },
  { id: "sales", label: "Sales", icon: "receipt", mod: "sales", items: [
    { href: "/app/quotations", label: "Quotations" }, { href: "/app/sales-orders", label: "Sales orders" }, { href: "/app/invoices", label: "Invoices" },
    { href: "/app/credit-notes", label: "Credit notes" }, { href: "/app/pos", label: "Point of sale" }] },
  { id: "purchase", label: "Purchase", icon: "cart", mod: "purchase", items: [
    { href: "/app/purchase-orders", label: "Purchase orders" }, { href: "/app/vendor-bills", label: "Vendor bills" }, { href: "/app/debit-notes", label: "Debit notes" }] },
  { id: "inventory", label: "Inventory", icon: "box", mod: "products", items: [
    { href: "/app/products", label: "Products" }, { href: "/app/categories", label: "Categories and options" }, { href: "/app/stock", label: "Stock" },
    { href: "/app/transfers", label: "Transfers" }, { href: "/app/stock-count", label: "Stock count" }, { href: "/app/bundles", label: "Bundles and rolls" },
    { href: "/app/barcode-labels", label: "Barcode labels" }, { href: "/app/qr-labels", label: "QR labels" }] },
  { id: "parties", label: "Parties", icon: "users", mod: "parties", items: [
    { href: "/app/customers", label: "Customers" }, { href: "/app/vendors", label: "Vendors" }, { href: "/app/agents", label: "Agents" }, { href: "/app/transporters", label: "Transporters" }] },
  { id: "money", label: "Accounts", icon: "wallet", mod: "payments", items: [
    { href: "/app/payments", label: "Payments" }, { href: "/app/expenses", label: "Expenses" }, { href: "/app/ledger", label: "Ledger" },
    { href: "/app/day-book", label: "Day book" }, { href: "/app/cash-bank", label: "Cash and bank" }] },
  { id: "gst", label: "GST and e-way", icon: "gst", mod: "reports", items: [
    { href: "/app/e-invoice", label: "e-Invoice" }, { href: "/app/e-way-bill", label: "e-Way bill" }, { href: "/app/gstr-1", label: "GSTR-1" },
    { href: "/app/gstr-3b", label: "GSTR-3B" }, { href: "/app/hsn-summary", label: "HSN summary" }] },
  { id: "mfg", label: "Production", icon: "factory", items: [
    { href: "/app/production-plan", label: "Production plan" }, { href: "/app/bom", label: "Bill of materials" }, { href: "/app/job-work", label: "Job work" }] },
  { id: "hr", label: "Staff and payroll", icon: "staff", items: [
    { href: "/app/employees", label: "Employees" }, { href: "/app/attendance", label: "Attendance" }, { href: "/app/leave", label: "Leave" }, { href: "/app/payroll", label: "Payroll" }] },
  { id: "crm", label: "CRM", icon: "target", items: [{ href: "/app/leads", label: "Leads" }, { href: "/app/followups", label: "Follow-ups" }] },
  { id: "wa", label: "WhatsApp", icon: "chat", items: [{ href: "/app/whatsapp", label: "Overview" }, { href: "/app/whatsapp/templates", label: "Templates" }, { href: "/app/whatsapp/log", label: "Message log" }, { href: "/app/whatsapp/broadcast", label: "Broadcasts" }, { href: "/app/whatsapp/automation", label: "Automatic messages" }] },
  { id: "reports", label: "Reports", icon: "chart", mod: "reports", href: "/app/reports" },
  { id: "settings", label: "Settings", icon: "settings", href: "/app/settings" },
];
const on = (path: string, href: string) => (href === "/app" || href === "/app/whatsapp" ? path === href : path === href || path.startsWith(href + "/"));

export function Sidebar({ path, session, onNavigate }: { path: string; session: Session; onNavigate: () => void }) {
  const emp = session.team.role === "employee"; // employees see only their own attendance
  const groups = MENU.filter((g) => (emp ? g.id === "me" : g.id !== "me") && (!g.mod || session.can(g.mod, "view")));
  const activeGroup = groups.find((g) => "items" in g && g.items.some((i) => on(path, i.href)))?.id;
  const [open, setOpen] = useState<Record<string, boolean>>({});
  useEffect(() => { if (activeGroup) setOpen((o) => ({ ...o, [activeGroup]: true })); }, [activeGroup]);
  return (
    <aside className="side" aria-label="Main">
      <Link href="/app" className="brand" onClick={onNavigate}>
        <span className="lg"><Ico n="logo" size={22} stroke={2} /></span>
        <span className="bt"><strong>dhagabook</strong><span className="s">{session.team.name}</span></span>
      </Link>
      {session.teams.length > 1 && (
        <label className="team-sw" style={{ display: "block", margin: "0 12px 8px" }}>
          <span className="sr">Switch company</span>
          <select aria-label="Switch company" value={session.team.id} style={{ width: "100%", padding: "6px 8px", borderRadius: 8 }}
            onChange={(e) => { void teamsApi.switchTo(e.target.value).then(() => { window.location.href = "/app"; }); }}>
            {session.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select>
        </label>
      )}
      <nav aria-label="Menu" style={{ display: "contents" }}>
        {groups.map((g) => "href" in g ? (
          <Link key={g.id} href={g.href} className="nv" aria-current={on(path, g.href) ? "page" : undefined} onClick={onNavigate}><Ico n={g.icon} /><span className="nvl">{g.label}</span></Link>
        ) : (
          <div key={g.id} style={{ display: "contents" }}>
            <button type="button" className={`nv${activeGroup === g.id ? " on" : ""}`} aria-expanded={!!open[g.id]} onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>
              <Ico n={g.icon} /><span className="nvl">{g.label}</span><Ico n="chevron" size={16} className="cv" />
            </button>
            {open[g.id] && <div className="sub-nav">{g.items.map((i) => <Link key={i.href} href={i.href} className="sn" aria-current={on(path, i.href) ? "page" : undefined} onClick={onNavigate}>{i.label}</Link>)}</div>}
          </div>
        ))}
      </nav>
      <div className="help"><b>Need help?</b><span>Our team replies on WhatsApp in a few minutes.</span><Link href="/app/whatsapp" onClick={onNavigate}><Ico n="chat" size={18} />Chat with us</Link></div>
    </aside>
  );
}

/** Phone only: the five places used all day, one tap away. The rest stays in the menu behind More. */
export function BottomNav({ path, session, onMore, moreOpen }: { path: string; session: Session; onMore: () => void; moreOpen: boolean }) {
  if (session.team.role === "employee") return null;
  const tabs: { href: string; label: string; icon: IconName; also?: string[]; mod?: Module }[] = [
    { href: "/app", label: "Home", icon: "home" },
    { href: "/app/invoices", label: "Sales", icon: "receipt", mod: "sales", also: ["/app/quotations", "/app/sales-orders", "/app/credit-notes", "/app/pos"] },
    { href: "/app/customers", label: "Parties", icon: "users", mod: "parties", also: ["/app/vendors", "/app/parties", "/app/agents"] },
    { href: "/app/products", label: "Items", icon: "box", mod: "products", also: ["/app/stock", "/app/transfers", "/app/stock-count"] },
  ];
  const shown = tabs.filter((t) => !t.mod || session.can(t.mod, "view"));
  const cur = (t: (typeof tabs)[number]) => !moreOpen && [t.href, ...(t.also ?? [])].some((h) => on(path, h));
  return (
    <nav className="tabbar" aria-label="Main tabs">
      {shown.map((t) => <Link key={t.href} href={t.href} className="tb-i" aria-current={cur(t) ? "page" : undefined}><Ico n={t.icon} size={22} /><span>{t.label}</span></Link>)}
      <button type="button" className="tb-i" aria-expanded={moreOpen} onClick={onMore}><Ico n="menu" size={22} /><span>More</span></button>
    </nav>
  );
}

const NEW_ITEMS: { href: string; label: string; icon: IconName; mod?: Module }[] = [
  { href: "/app/invoices/new", label: "New invoice", icon: "receipt", mod: "sales" }, { href: "/app/quotations/new", label: "New quotation", icon: "edit", mod: "sales" },
  { href: "/app/vendor-bills/new", label: "New vendor bill", icon: "cart", mod: "purchase" }, { href: "/app/products/new", label: "Add product", icon: "box", mod: "products" },
  { href: "/app/parties/new", label: "Add party", icon: "users", mod: "parties" }, { href: "/app/payments/new", label: "Receive payment", icon: "wallet", mod: "payments" },
  { href: "/app/expenses/new", label: "Add expense", icon: "tag", mod: "payments" }, { href: "/app/barcode-labels", label: "Print labels", icon: "barcode", mod: "products" },
];

export function Topbar({ session, onSignOut, onMenu }: { session: Session; onSignOut: () => void; onMenu: () => void }) {
  const s = useSession();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<{ id: string; name: string; sub: string }[]>([]);
  const search = usePop(), neu = usePop(), bell = usePop(), user = usePop();
  useEffect(() => {
    if (q.trim().length < 2 || !s.can("parties", "view")) { setHits([]); return; }
    const ac = new AbortController();
    const h = setTimeout(() => { partiesApi.search(s.team.id, q.trim(), undefined, ac.signal).then((r) => setHits(r.slice(0, 5).map((p) => ({ id: p.id, name: p.name, sub: `${p.kinds.join(", ")}${p.city ? " · " + p.city : ""}` })))).catch(() => undefined); }, 200);
    return () => { clearTimeout(h); ac.abort(); };
  }, [q, s]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); document.getElementById("gsearch")?.focus(); } };
    document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k);
  }, []);
  const initials = (session.email.split("@")[0] ?? "U").slice(0, 2).toUpperCase();
  return (
    <header className="topbar">
      <button type="button" className="tbtn icon menu-btn" aria-label="Open menu" onClick={onMenu}><Ico n="menu" /></button>
      <div className="tsearch rel" ref={search.ref}>
        <label><Ico n="search" size={18} /><input id="gsearch" aria-label="Search everything" placeholder="Search" value={q} onFocus={() => search.setOpen(true)} onChange={(e) => { setQ(e.target.value); search.setOpen(true); }} /><kbd>/</kbd></label>
        {search.open && q.trim().length >= 2 && (
          <div className="pop" style={{ insetInline: 0, padding: 12, gap: 4 }}>
            <span className="ph2">PARTIES</span>
            {hits.length === 0 && <span className="sub" style={{ padding: "6px 12px" }}>No match</span>}
            {hits.map((h) => <Link key={h.id} href={`/app/parties/${h.id}`} onClick={() => search.setOpen(false)}><span className="two"><b style={{ fontWeight: 600 }}>{h.name}</b><small>{h.sub}</small></span></Link>)}
          </div>
        )}
      </div>
      <div className="spacer" />
      <span className="fy">FY 2026-27</span>
      <div className="rel" ref={neu.ref}>
        <button type="button" className="tbtn new" aria-expanded={neu.open} onClick={() => neu.setOpen(!neu.open)}><Ico n="plus" size={18} />New<Ico n="chevron" size={16} /></button>
        {neu.open && <div className="pop r" style={{ width: 260 }}>{NEW_ITEMS.filter((i) => !i.mod || s.can(i.mod, "create")).map((i) => <Link key={i.label} href={i.href} onClick={() => neu.setOpen(false)}><Ico n={i.icon} size={18} />{i.label}</Link>)}</div>}
      </div>
      <div className="rel" ref={bell.ref}>
        <button type="button" className="tbtn icon" aria-label="Notifications" aria-expanded={bell.open} onClick={() => bell.setOpen(!bell.open)}><Ico n="bell" /></button>
        {bell.open && <div className="pop r bellpop" style={{ width: 320 }}><div className="flex sb" style={{ padding: "6px 12px" }}><strong>Notifications</strong><Link href="/app/notifications" onClick={() => bell.setOpen(false)} style={{ minHeight: 0, padding: 0, width: "auto" }}>See all</Link></div><span className="sub" style={{ padding: "6px 12px 10px" }}>You are all caught up.</span></div>}
      </div>
      <div className="rel" ref={user.ref}>
        <button type="button" className="tbtn" aria-label={`${initials}, account menu`} aria-expanded={user.open} onClick={() => user.setOpen(!user.open)} style={{ borderRadius: 999, paddingInlineStart: 6 }}><span className="avt">{initials}</span><Ico n="chevron" size={16} className="hide-sm" /></button>
        {user.open && (
          <div className="pop r" style={{ width: 260 }}>
            <div className="two" style={{ padding: "8px 12px" }}><strong>{session.email.split("@")[0]}</strong><small>{session.team.role} · {session.team.name}</small></div>
            <hr />
            <Link href="/app/profile" onClick={() => user.setOpen(false)}><Ico n="user" size={18} />My profile</Link>
            <Link href="/app/settings" onClick={() => user.setOpen(false)}><Ico n="settings" size={18} />Settings</Link>
            <Link href="/app/team" onClick={() => user.setOpen(false)}><Ico n="users" size={18} />Team</Link>
            <Link href="/app/subscription" onClick={() => user.setOpen(false)}><Ico n="star" size={18} /><span className="two"><span>Plan and billing</span><small>5 users included</small></span></Link>
            <Link href="/app/whatsapp" onClick={() => user.setOpen(false)}><Ico n="help" size={18} />Help and support</Link>
            <hr />
            <button type="button" className="pi" onClick={onSignOut}><Ico n="logout" size={18} />Sign out</button>
          </div>
        )}
      </div>
    </header>
  );
}

/**
 * A quiet switch for the owner, on purpose with no menu item and no wording, so nobody looking at the screen learns that a second book exists:
 * press Ctrl+Alt+H, or press and hold the logo for two seconds. A small box asks for the owner's code (the first time it asks to make one), so a
 * stray key press changes nothing. It flips the cash book (CH) on or off for the whole team and only says "Saved".
 */
export function QuietSwitch({ session }: { session: Session }) {
  const [ask, setAsk] = useState<{ hasCode: boolean; on: boolean } | null>(null), [note, setNote] = useState(false);
  const [code, setCode] = useState(""), [again, setAgain] = useState(""), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [change, setChange] = useState(false), [next, setNext] = useState("");
  useEffect(() => {
    if (session.team.role !== "owner") return;
    let timer: ReturnType<typeof setTimeout> | undefined, held = false;
    const open = () => { void teamsApi.books(session.team.id).then((b) => { setCode(""); setAgain(""); setNext(""); setErr(""); setChange(false); setAsk({ hasCode: b.hasCode, on: b.chEnabled }); }, () => undefined); };
    const key = (e: KeyboardEvent) => { if (e.ctrlKey && e.altKey && e.code === "KeyH") { e.preventDefault(); open(); } };
    const down = (e: PointerEvent) => { if ((e.target as HTMLElement).closest(".brand .lg")) { held = false; timer = setTimeout(() => { held = true; open(); }, 2000); } };
    const up = () => { if (timer) clearTimeout(timer); };
    const click = (e: MouseEvent) => { if (held && (e.target as HTMLElement).closest(".brand")) { e.preventDefault(); e.stopPropagation(); held = false; } };
    document.addEventListener("keydown", key); document.addEventListener("pointerdown", down); document.addEventListener("pointerup", up); document.addEventListener("pointercancel", up); document.addEventListener("click", click, true);
    return () => { document.removeEventListener("keydown", key); document.removeEventListener("pointerdown", down); document.removeEventListener("pointerup", up); document.removeEventListener("pointercancel", up); document.removeEventListener("click", click, true); if (timer) clearTimeout(timer); };
  }, [session.team.id, session.team.role]);
  async function go() {
    if (!ask) return;
    if (!ask.hasCode && (code.length < 4 || code !== again)) return setErr(code.length < 4 ? "Use at least 4 characters." : "The two codes do not match.");
    if (change && next.length < 4) return setErr("Use at least 4 characters.");
    setBusy(true); setErr("");
    try {
      const body = !ask.hasCode ? { chEnabled: !ask.on, newCode: code } : change ? { code, newCode: next } : { chEnabled: !ask.on, code };
      const r = await teamsApi.setBooks(session.team.id, body);
      if (r.error) { setErr(r.error); setBusy(false); return; }
      setAsk(null); setBusy(false); await session.reload(); setNote(true); setTimeout(() => setNote(false), 1500);
    } catch { setErr("Could not save. Try again."); setBusy(false); }
  }
  return (
    <>
      {ask && (
        <Modal title={ask.hasCode ? (change ? "Change code" : "Enter code") : "Set a code"} onClose={() => setAsk(null)} footer={<><Btn kind="secondary" onClick={() => setAsk(null)}>Cancel</Btn><Btn busy={busy} onClick={() => void go()}>OK</Btn></>}>
          <form onSubmit={(e) => { e.preventDefault(); void go(); }} className="stack" style={{ gap: 10 }}>
            <Input label={ask.hasCode ? (change ? "Current code" : "Code") : "New code"} type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />
            {!ask.hasCode && <Input label="Type it again" type="password" autoComplete="off" value={again} onChange={(e) => setAgain(e.target.value)} />}
            {change && <Input label="New code" type="password" autoComplete="off" value={next} onChange={(e) => setNext(e.target.value)} />}
            {err && <p className="err" role="alert" style={{ margin: 0 }}>{err}</p>}
            {ask.hasCode && !change && <button type="button" className="lnk" onClick={() => { setChange(true); setErr(""); }}>Change code</button>}
            <button type="submit" hidden />
          </form>
        </Modal>)}
      {note && <p role="status" style={{ position: "fixed", insetInline: 0, bottom: 20, margin: "0 auto", width: "fit-content", background: "#16302A", color: "#fff", padding: "8px 16px", borderRadius: 999, zIndex: 60 }}>Saved</p>}
    </>
  );
}
