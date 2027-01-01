"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { partyWord, roleTitle, type Module } from "@dhagabook/shared";
import { catalog, parties as partiesApi, sales as salesApi, teams as teamsApi } from "../lib/api";
import { sx } from "../app/settings/api";
import { useI18n } from "../lib/i18n";
import { buildAlerts, unseen, type Note } from "../lib/alerts";
import { useSession, type Session } from "../app/session";
import { Btn, Ico, Input, usePop } from "./ds";
import { Modal } from "./acct-ui";
import type { IconName } from "./icons";

/** The menu, exactly as in the design (Dashboard.dc.html). `mod` gates the entry by role; the API refuses the same requests anyway. */
type Opt = "production" | "staff" | "eInvoice";
type Leaf = { href: string; label: string; opt?: Opt; /** What the role must be allowed to see, when it is more than the group asks. */ mod?: Module };
type Group = { id: string; label: string; icon: IconName; mod?: Module; opt?: Opt; items: Leaf[] } | { id: string; label: string; icon: IconName; mod?: Module; opt?: Opt; href: string };
const MENU: Group[] = [
  { id: "me", label: "My attendance", icon: "staff", href: "/app/my-attendance" },
  { id: "home", label: "Home", icon: "home", href: "/app" },
  { id: "sales", label: "Sales", icon: "receipt", mod: "sales", items: [
    { href: "/app/sales-docs?type=quote", label: "Estimates" }, { href: "/app/sales-docs?type=order", label: "Sales orders" }, { href: "/app/sales-docs?type=invoice", label: "Bills" },
    { href: "/app/challans", label: "Delivery challans" }, { href: "/app/credit-notes", label: "Sale returns" }, { href: "/app/pos", label: "Point of sale" }] },
  { id: "purchase", label: "Purchase", icon: "cart", mod: "purchase", items: [
    { href: "/app/purchase-orders", label: "Purchase orders" }, { href: "/app/vendor-bills", label: "Purchase bills" }, { href: "/app/debit-notes", label: "Purchase returns" }] },
  { id: "inventory", label: "Inventory", icon: "box", mod: "products", items: [
    { href: "/app/products", label: "Products" }, { href: "/app/categories", label: "Categories and options" }, { href: "/app/stock", label: "Stock", mod: "stock" },
    { href: "/app/transfers", label: "Transfers", mod: "stock" }, { href: "/app/stock-count", label: "Stock count", mod: "stock" }, { href: "/app/bundles", label: "Sets and bundles" },
    { href: "/app/barcode-labels", label: "Labels" }] },
  { id: "parties", label: "Parties", icon: "users", mod: "parties", items: [
    { href: "/app/customers", label: "Customers" }, { href: "/app/vendors", label: "Suppliers" }, { href: "/app/agents", label: "Agents" }, { href: "/app/transporters", label: "Transporters" }] },
  { id: "money", label: "Accounts", icon: "wallet", mod: "payments", items: [
    { href: "/app/payments", label: "Payments" }, { href: "/app/expenses", label: "Expenses" }, { href: "/app/ledger", label: "Ledger", mod: "reports" },
    { href: "/app/day-book", label: "Day book", mod: "reports" }, { href: "/app/cash-bank", label: "Cash and bank" }, { href: "/app/followups", label: "Follow-ups", mod: "crm" }] },
  { id: "followups", label: "Follow-ups", icon: "target", mod: "crm", href: "/app/followups" }, // only for people who cannot see Accounts, where it normally is
  { id: "gst", label: "GST and e-way", icon: "gst", mod: "reports", items: [
    { href: "/app/e-invoice", label: "e-Invoice", opt: "eInvoice" }, { href: "/app/e-way-bill", label: "e-Way bill" }, { href: "/app/gstr-1", label: "GSTR-1" },
    { href: "/app/gstr-3b", label: "GSTR-3B" }, { href: "/app/hsn-summary", label: "HSN summary" }] },
  { id: "mfg", label: "Production", icon: "factory", mod: "production", opt: "production", items: [
    { href: "/app/production-plan", label: "Production" }, { href: "/app/shop-floor", label: "Shop floor" }, { href: "/app/bom", label: "Bill of materials" }, { href: "/app/work-centers", label: "Work centers" }, { href: "/app/job-work", label: "Job work" }] },
  { id: "hr", label: "Staff and payroll", icon: "staff", mod: "hr", opt: "staff", items: [
    { href: "/app/employees", label: "Employees" }, { href: "/app/attendance", label: "Attendance" }, { href: "/app/leave", label: "Leave" }, { href: "/app/payroll", label: "Payroll" }] },
  { id: "wa", label: "WhatsApp", icon: "chat", items: [{ href: "/app/whatsapp/chats", label: "Chats" }, { href: "/app/whatsapp/share", label: "Send designs" }, { href: "/app/whatsapp/broadcast", label: "Broadcasts" }, { href: "/app/whatsapp/automation", label: "Automatic messages" }, { href: "/app/whatsapp/messages", label: "Messages" }, { href: "/app/whatsapp/templates", label: "Templates" }, { href: "/app/whatsapp/connection", label: "Number and limits" }] },
  { id: "reports", label: "Reports", icon: "chart", mod: "reports", href: "/app/reports" },
  { id: "archive", label: "Archive", icon: "box", href: "/app/archive" },
  { id: "settings", label: "Settings", icon: "settings", href: "/app/settings" },
];
/** Phone only (shown by CSS): the places used most, as big buttons above the full menu. */
const QUICK: { href: string; label: string; icon: IconName; mod?: Module }[] = [
  { href: "/app/payments", label: "Payments", icon: "wallet", mod: "payments" }, { href: "/app/expenses", label: "Expenses", icon: "tag", mod: "payments" }, { href: "/app/reports", label: "Reports", icon: "chart", mod: "reports" },
  { href: "/app/stock", label: "Stock", icon: "box", mod: "stock" }, { href: "/app/whatsapp/chats", label: "WhatsApp", icon: "chat" }, { href: "/app/invoices/new", label: "New bill", icon: "receipt", mod: "sales" },
  { href: "/app/ledger", label: "Ledger", icon: "users", mod: "reports" }, { href: "/app/settings", label: "Settings", icon: "settings" },
];
const on = (path: string, href: string) => (href === "/app" ? path === href : path === href || path.startsWith(href + "/"));

export function Sidebar({ path, session, onNavigate }: { path: string; session: Session; onNavigate: () => void }) {
  const emp = session.team.role === "employee"; // employees see only their own attendance
  const [mods, setMods] = useState<Record<Opt, boolean> | null>(null);
  useEffect(() => { if (!emp) void sx.modules(session.team.id).then(setMods, () => undefined); }, [emp, session.team.id, path]);
  const shown = (o?: Opt) => !o || !!mods?.[o];
  const groups = MENU.filter((g) => (emp ? g.id === "me" : g.id !== "me" || !!session.team.punches) && (!g.mod || session.can(g.mod, "view")) && shown(g.opt) && (g.id !== "followups" || !session.can("payments", "view"))).map((g) => ("items" in g ? { ...g, items: g.items.filter((i) => shown(i.opt) && (!i.mod || session.can(i.mod, "view"))) } : g));
  const { w: tl } = useI18n();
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
      {!emp && (
        <div className="more-grid" role="group" aria-label="Quick links">
          {QUICK.filter((q) => !q.mod || session.can(q.mod, "view")).map((q) => <Link key={q.href} href={q.href} onClick={onNavigate}><Ico n={q.icon} size={22} /><span>{tl(q.label)}</span></Link>)}
        </div>)}
      <nav aria-label="Menu" style={{ display: "contents" }}>
        {groups.map((g) => "href" in g ? (
          <Link key={g.id} href={g.href} className="nv" aria-current={on(path, g.href) ? "page" : undefined} onClick={onNavigate}><Ico n={g.icon} /><span className="nvl">{tl(g.label)}</span></Link>
        ) : (
          <div key={g.id} style={{ display: "contents" }}>
            <button type="button" className={`nv${activeGroup === g.id ? " on" : ""}`} aria-expanded={!!open[g.id]} onClick={() => setOpen((o) => ({ ...o, [g.id]: !o[g.id] }))}>
              <Ico n={g.icon} /><span className="nvl">{tl(g.label)}</span><Ico n="chevron" size={16} className="cv" />
            </button>
            {open[g.id] && <div className="sub-nav">{g.items.map((i) => <Link key={i.href} href={i.href} className="sn" aria-current={on(path, i.href) ? "page" : undefined} onClick={onNavigate}>{tl(i.label)}</Link>)}</div>}
          </div>
        ))}
      </nav>
    </aside>
  );
}

/** Phone only: the five places used all day, one tap away. The rest stays in the menu behind More. */
export function BottomNav({ path, session, onMore, moreOpen }: { path: string; session: Session; onMore: () => void; moreOpen: boolean }) {
  if (session.team.role === "employee") return null;
  const tabs: { href: string; label: string; icon: IconName; also?: string[]; mod?: Module }[] = [
    { href: "/app", label: "Home", icon: "home" },
    { href: "/app/sales-docs?type=invoice", label: "Sales", icon: "receipt", mod: "sales", also: ["/app/sales-docs", "/app/quotations", "/app/sales-orders", "/app/invoices", "/app/challans", "/app/credit-notes", "/app/pos"] },
    { href: "/app/customers", label: "Parties", icon: "users", mod: "parties", also: ["/app/vendors", "/app/parties", "/app/agents"] },
    { href: "/app/purchase-orders", label: "Buy", icon: "cart", mod: "purchase", also: ["/app/vendor-bills", "/app/debit-notes", "/app/purchase-orders"] },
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
  { href: "/app/invoices/new", label: "New bill", icon: "receipt", mod: "sales" }, { href: "/app/quotations/new", label: "New estimate", icon: "edit", mod: "sales" },
  { href: "/app/vendor-bills/new", label: "New purchase bill", icon: "cart", mod: "purchase" }, { href: "/app/products/new", label: "Add product", icon: "box", mod: "products" },
  { href: "/app/parties/new", label: "Add party", icon: "users", mod: "parties" }, { href: "/app/payments/new", label: "Receive payment", icon: "wallet", mod: "payments" },
  { href: "/app/expenses/new", label: "Add expense", icon: "tag", mod: "payments" }, { href: "/app/barcode-labels", label: "Print labels", icon: "barcode", mod: "products" },
];

type Hit = { group: string; key: string; href: string; title: string; sub: string };
const DOC_BASE: Record<string, string> = { invoice: "/app/invoices", quotation: "/app/quotations", order: "/app/sales-orders", credit_note: "/app/credit-notes", bill: "/app/vendor-bills", debit_note: "/app/debit-notes" };
const PAGES: { href: string; label: string; mod?: Module }[] = [
  { href: "/app/settings/numbering", label: "Settings: Numbering" }, { href: "/app/settings/company", label: "Settings: Company" }, { href: "/app/settings/users", label: "Settings: Team" },
  { href: "/app/archive", label: "Archive (deleted things)" }, { href: "/app/reports", label: "Reports", mod: "reports" }, { href: "/app/gstr-1", label: "GSTR-1", mod: "reports" }, { href: "/app/gstr-3b", label: "GSTR-3B", mod: "reports" },
  { href: "/app/payments", label: "Payments", mod: "payments" }, { href: "/app/expenses", label: "Expenses", mod: "payments" }, { href: "/app/stock", label: "Stock", mod: "products" },
  { href: "/app/e-way-bill", label: "e-Way bill", mod: "reports" }, { href: "/app/whatsapp/chats", label: "WhatsApp chats" },
];

export function Topbar({ session, onSignOut, onMenu }: { session: Session; onSignOut: () => void; onMenu: () => void }) {
  const s = useSession();
  const [q, setQ] = useState("");
  const router = useRouter();
  const [hits, setHits] = useState<Hit[]>([]);
  const [alerts, setAlerts] = useState<Note[]>([]);
  const search = usePop(), neu = usePop(), bell = usePop(), user = usePop();
  const [newCo, setNewCo] = useState(false), [coName, setCoName] = useState(""), [coBusy, setCoBusy] = useState(false), [coErr, setCoErr] = useState("");
  const addCompany = async () => { if (coName.trim().length < 2) return setCoErr("Type the company name."); setCoBusy(true); setCoErr(""); try { await teamsApi.create({ name: coName.trim() }); window.location.href = "/app"; } catch { setCoErr("Could not add the company. Try again."); setCoBusy(false); } };
  useEffect(() => {
    const t = q.trim();
    if (t.length < 2) { setHits([]); return; }
    const ac = new AbortController();
    const h = setTimeout(() => {
      const none = Promise.resolve<Hit[]>([]);
      const pages: Hit[] = PAGES.filter((p) => p.label.toLowerCase().includes(t.toLowerCase()) && (!p.mod || s.can(p.mod, "view"))).slice(0, 3).map((p) => ({ group: "Pages", key: p.href, href: p.href, title: p.label, sub: "" }));
      const parts = s.can("parties", "view") ? partiesApi.search(s.team.id, t, undefined, ac.signal).then((r) => r.slice(0, 4).map<Hit>((p) => ({ group: "Parties", key: p.id, href: `/app/parties/${p.id}`, title: p.name, sub: `${p.kinds.map(partyWord).join(", ")}${p.city ? " · " + p.city : ""}` }))).catch(() => []) : none;
      const prods = s.can("products", "view") ? catalog.list(s.team.id, { q: t, limit: "4" }, ac.signal).then((r) => r.items.map<Hit>((p) => ({ group: "Products", key: p.id, href: `/app/products/${p.id}`, title: `${p.designNo} ${p.name}`.trim(), sub: p.categoryName ?? "" }))).catch(() => []) : none;
      const docs = s.can("sales", "view") ? salesApi.list(s.team.id, { q: t }, ac.signal).then((r) => r.items.slice(0, 4).map<Hit>((d) => ({ group: "Bills and estimates", key: d.id, href: `${DOC_BASE[d.kind]}/${d.id}`, title: d.number || "Draft", sub: `${d.partyName} · ${d.status}` }))).catch(() => []) : none;
      const bills = s.can("purchase", "view") ? salesApi.list(s.team.id, { q: t, kind: "bill" }, ac.signal).then((r) => r.items.slice(0, 3).map<Hit>((d) => ({ group: "Bills and estimates", key: d.id, href: `${DOC_BASE[d.kind]}/${d.id}`, title: d.number || d.vendorBillNo || "Draft", sub: `${d.partyName} · ${d.status}` }))).catch(() => []) : none;
      void Promise.all([pages, parts, prods, docs, bills].map((x) => Promise.resolve(x))).then((r) => { if (!ac.signal.aborted) setHits(r.flat()); });
    }, 200);
    return () => { clearTimeout(h); ac.abort(); };
  }, [q, s]);
  useEffect(() => {
    if (session.team.role === "employee") return;
    void buildAlerts(s.team.id, { email: s.email, emailVerified: s.emailVerified, ch: s.team.ch }).then(setAlerts).catch(() => undefined);
  }, [s.team.id, s.email, s.emailVerified, bell.open, session.team.role]);
  const unreadAlerts = unseen(alerts);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "/" && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement)) { e.preventDefault(); document.getElementById("gsearch")?.focus(); } };
    document.addEventListener("keydown", k); return () => document.removeEventListener("keydown", k);
  }, []);
  const initials = (session.email.split("@")[0] ?? "U").slice(0, 2).toUpperCase();
  return (
    <header className="topbar">
      <button type="button" className="tbtn icon menu-btn" aria-label="Open menu" onClick={onMenu}><Ico n="menu" /></button>
      <div className="tsearch rel" ref={search.ref}>
        <label><Ico n="search" size={18} /><input id="gsearch" aria-label="Search everything" placeholder="Search" value={q} onFocus={() => search.setOpen(true)} onChange={(e) => { setQ(e.target.value); search.setOpen(true); }}
          onKeyDown={(e) => { if (e.key === "Enter" && hits[0]) { e.preventDefault(); router.push(hits[0].href); search.setOpen(false); setQ(""); } }} /><kbd>/</kbd></label>
        {search.open && q.trim().length >= 2 && (
          <div className="pop sres" style={{ insetInline: 0, padding: 12, gap: 4 }}>
            {hits.length === 0 && <span className="sub" style={{ padding: "6px 12px" }}>No match</span>}
            {hits.map((h, i) => (
              <div key={h.group + h.key} style={{ display: "contents" }}>
                {(i === 0 || hits[i - 1]!.group !== h.group) && <span className="ph2">{h.group.toUpperCase()}</span>}
                <Link href={h.href} onClick={() => { search.setOpen(false); setQ(""); }}><span className="two"><b style={{ fontWeight: 600 }}>{h.title}</b>{h.sub && <small>{h.sub}</small>}</span></Link>
              </div>))}
          </div>
        )}
      </div>
      <div className="spacer" />
      <div className="rel" ref={neu.ref}>
        <button type="button" className="tbtn new" aria-label="New" aria-expanded={neu.open} onClick={() => neu.setOpen(!neu.open)}><Ico n="plus" size={18} /><span className="hide-sm">New</span><Ico n="chevron" size={16} className="hide-sm" /></button>
        {neu.open && <div className="pop r" style={{ width: 260 }}>{NEW_ITEMS.filter((i) => !i.mod || s.can(i.mod, "create")).map((i) => <Link key={i.label} href={i.href} onClick={() => neu.setOpen(false)}><Ico n={i.icon} size={18} />{i.label}</Link>)}</div>}
      </div>
      <div className="rel" ref={bell.ref}>
        <button type="button" className="tbtn icon" aria-label={unreadAlerts.length ? `Notifications, ${unreadAlerts.length} new` : "Notifications"} aria-expanded={bell.open} onClick={() => bell.setOpen(!bell.open)} style={{ position: "relative" }}><Ico n="bell" />{unreadAlerts.length > 0 && <span aria-hidden="true" style={{ position: "absolute", top: 2, insetInlineEnd: 2, minWidth: 16, height: 16, borderRadius: 999, background: "#C0392B", color: "#fff", fontSize: 10, lineHeight: "16px", textAlign: "center", padding: "0 4px" }}>{unreadAlerts.length}</span>}</button>
        {bell.open && <div className="pop r bellpop" style={{ width: 320 }}><div className="flex sb" style={{ padding: "6px 12px" }}><strong>Notifications</strong><Link href="/app/notifications" onClick={() => bell.setOpen(false)} style={{ minHeight: 0, padding: 0, width: "auto" }}>See all</Link></div>
          {unreadAlerts.length === 0 ? <span className="sub" style={{ padding: "6px 12px 10px" }}>You are all caught up.</span> : unreadAlerts.slice(0, 3).map((n) => <Link key={n.id} href={n.href} onClick={() => bell.setOpen(false)}><span className="two"><b style={{ fontWeight: 600 }}>{n.title}</b><small>{n.text}</small></span></Link>)}</div>}
      </div>
      <div className="rel" ref={user.ref}>
        <button type="button" className="tbtn" aria-label={`${initials}, account menu`} aria-expanded={user.open} onClick={() => user.setOpen(!user.open)} style={{ borderRadius: 999, paddingInlineStart: 6 }}>{session.avatar ? <img className="avt" src={session.avatar} alt="" style={{ objectFit: "cover" }} /> : <span className="avt">{initials}</span>}<Ico n="chevron" size={16} className="hide-sm" /></button>
        {user.open && (
          <div className="pop r" style={{ width: 260 }}>
            <div className="two" style={{ padding: "8px 12px" }}><strong>{session.email.split("@")[0]}</strong><small>{roleTitle(session.team.role, session.team.roleName)} · {session.team.name}</small></div>
            <hr />
            <Link href="/app/profile" onClick={() => user.setOpen(false)}><Ico n="user" size={18} />My account</Link>
            <Link href="/app/settings" onClick={() => user.setOpen(false)}><Ico n="settings" size={18} />Settings</Link>
            <Link href="/app/settings/users" onClick={() => user.setOpen(false)}><Ico n="users" size={18} />Team</Link>
            {session.teams.filter((t) => t.id !== session.team.id).map((t) => <button type="button" key={t.id} className="pi" onClick={() => { void teamsApi.switchTo(t.id).then(() => { window.location.href = "/app"; }); }}><Ico n="users" size={18} />Switch to {t.name}</button>)}
            {session.team.role === "owner" && <button type="button" className="pi" onClick={() => { user.setOpen(false); setNewCo(true); }}><Ico n="plus" size={18} />Add another company</button>}
            <hr />
            <button type="button" className="pi" onClick={onSignOut}><Ico n="logout" size={18} />Sign out</button>
            <Link href="/delete-account" onClick={() => user.setOpen(false)} style={{ color: "var(--red)" }}><Ico n="trash" size={18} />Delete my account</Link>
          </div>
        )}
      </div>
      {newCo && (
        <Modal title="Add another company" onClose={() => setNewCo(false)} footer={<><Btn kind="secondary" onClick={() => setNewCo(false)}>Cancel</Btn><Btn busy={coBusy} onClick={() => void addCompany()}>Add company</Btn></>}>
          <form onSubmit={(e) => { e.preventDefault(); void addCompany(); }} className="stack" style={{ gap: 10 }}>
            <Input label="Company name" value={coName} onChange={(e) => setCoName(e.target.value)} />
            <p className="sub" style={{ margin: 0 }}>It gets its own books, stock and numbers. You can switch between your companies from this menu.</p>
            {coErr && <p className="err" role="alert" style={{ margin: 0 }}>{coErr}</p>}
            <button type="submit" hidden />
          </form>
        </Modal>)}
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
    const open = () => { void teamsApi.books(session.team.id).then((b) => { if (b.locked) return; setCode(""); setAgain(""); setNext(""); setErr(""); setChange(false); setAsk({ hasCode: b.hasCode, on: b.chEnabled }); }, () => undefined); };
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
