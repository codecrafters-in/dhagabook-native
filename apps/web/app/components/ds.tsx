"use client";
import { ArchiveToggle, type ArchiveView } from "./archive-list";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Children, isValidElement, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactElement, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ICONS, type IconName } from "./icons";
import { cameFrom } from "../lib/nav-trail";
import { useI18n } from "../lib/i18n";

/** Design-system building blocks. Class names map 1:1 to globals.css; sizes and colours come from the design canvas. */
export function Ico({ n, size = 20, className, stroke }: { n: IconName; size?: number; className?: string; stroke?: number }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke ?? 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n]} /></svg>;
}

/** One entry of a page's "More" menu. `keep` also shows it as a button beside the primary action on desktop (it stays in the menu on phones). */
export interface MoreItem { label: string; href?: string; onClick?: () => void; danger?: boolean; icon?: IconName; keep?: boolean; phone?: boolean; hidden?: boolean; disabled?: boolean }
/** `inline` keeps the action a normal button in the head on phones too (detail and form pages); otherwise phones get the round "+". */
export interface PrimaryAction { label: string; href?: string; onClick?: () => void; icon?: IconName; hidden?: boolean; inline?: boolean; noFab?: boolean; busy?: boolean; disabled?: boolean }

/**
 * A list's own Export / Print buttons (ExportPrint) are hidden on phones; they register here so the page's More menu offers the same two actions.
 */
let pageExport: { fn?: () => void } | null = null;
const exportSubs = new Set<() => void>();
export function registerPageExport(e: { fn?: () => void } | null) { pageExport = e; exportSubs.forEach((f) => f()); }
const usePageExport = () => useSyncExternalStore((f) => { exportSubs.add(f); return () => { exportSubs.delete(f); }; }, () => pageExport, () => null);

/** Export and print entries for a page's More menu. */
export const exportItems = (onExport?: () => void, disabled?: boolean): MoreItem[] => [
  ...(onExport ? [{ label: "Export to CSV", icon: "download" as IconName, onClick: onExport, disabled }] : []),
  { label: "Print this page", icon: "print" as IconName, onClick: () => window.print() },
];

/** The "⋯ More" button and its menu: every secondary action of a page lives here. 44px targets. */
function MoreMenu({ items, label = "More actions" }: { items: MoreItem[]; label?: string }) {
  const p = usePop();
  const [at, setAt] = useState<CSSProperties>();
  const shown = items.filter((i) => !i.hidden);
  if (!shown.length) return null;
  const onlyKept = shown.every((i) => i.keep || i.phone);
  return (
    <div ref={p.ref} className={`more-w${onlyKept ? " hide-lg" : ""}`}>
      <button type="button" className="btn secondary more-btn" aria-label={label} aria-haspopup="menu" aria-expanded={p.open} onClick={(e) => { setAt(menuPlace(e.currentTarget, shown.length)); p.setOpen(!p.open); }}><Ico n="more" size={20} /><span className="more-t">More</span></button>
      {p.open && <div className="pop r rowpop more-pop" role="menu" style={at}>{shown.map((i) => {
        const cls = i.keep || i.phone ? "sm-only" : undefined;
        const inner = <>{i.icon && <Ico n={i.icon} size={18} />}{i.label}</>;
        return i.href
          ? <Link key={i.label} role="menuitem" href={i.href} className={cls} onClick={() => p.setOpen(false)}>{inner}</Link>
          : <button type="button" role="menuitem" key={i.label} disabled={i.disabled} className={`pi${cls ? " " + cls : ""}`} style={i.danger ? { color: "var(--red)" } : undefined} onClick={() => { p.setOpen(false); i.onClick?.(); }}>{inner}</button>;
      })}</div>}
    </div>
  );
}

/**
 * The head of every page: title, one short subtitle, at most ONE primary action and one "More" menu.
 * `primary` is a button on desktop and the round "+" on phones; `more` holds everything else (`keep` items also stay visible on desktop).
 * `children` is still accepted for pages with their own header content.
 */
export function PageHead({ title, sub, crumbs, children, primary, more }: { title: ReactNode; sub?: ReactNode; crumbs?: { href?: string; label: string }[]; children?: ReactNode; primary?: PrimaryAction; more?: MoreItem[] }) {
  const { w } = useI18n();
  // Titles follow the language chosen on the account; the English text is the key.
  const shown = typeof title === "string" ? w(title) : title;
  // The browser tab says which page this is, not just the product name.
  useEffect(() => { if (typeof shown === "string" && shown) document.title = `${shown} - Dhagabook`; }, [shown]);
  const reg = usePageExport();
  const path = usePathname(), router = useRouter();
  const parent = crumbs ? crumbs.map((c) => c.href).filter(Boolean).pop() : undefined; // the crumb just above this page
  const items = [...(more ?? []), ...(!more?.some((i) => i.label === "Print this list" || i.label === "Print this page") && reg ? exportItems(() => reg.fn?.()).map((i) => ({ ...i, phone: true })) : [])].filter((i) => !i.hidden);
  const pr = primary && !primary.hidden ? primary : undefined;
  const v2 = !!primary || items.length > 0;
  return (
    <div className={`ph${v2 ? " v2" : ""}`}>
      <div className="ph-t">
        {crumbs && <nav className="crumbs" aria-label="Breadcrumb">{crumbs.map((c, i) => <span key={i}>{c.href ? <Link href={c.href} onClick={(e) => { // the parent crumb goes back to where you came from (the order, the invoice, a report), not always to the list
          if (c.href !== parent || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          const prev = cameFrom(path);
          if (prev && prev.startsWith("/app") && prev !== c.href) { e.preventDefault(); router.back(); }
        }}>{c.label}</Link> : c.label}{i < crumbs.length - 1 && " / "}</span>)}</nav>}
        <h1>{shown}</h1>
        {sub && <span className="sub">{sub}</span>}
      </div>
      {(children || v2) && <div className="ph-a">
        {items.filter((i) => i.keep && !i.phone).map((i) => i.href
          ? <LinkBtn key={i.label} kind="secondary" icon={i.icon} href={i.href} className="hide-sm">{i.label}</LinkBtn>
          : <Btn key={i.label} kind="secondary" icon={i.icon} disabled={i.disabled} className="hide-sm" onClick={i.onClick}>{i.label}</Btn>)}
        <MoreMenu items={items} />
        {children}
        {pr && (pr.href ? <LinkBtn icon={pr.icon ?? "plus"} href={pr.href} className={pr.inline ? "ph-pri" : "hide-sm"}>{pr.label}</LinkBtn> : <Btn icon={pr.icon ?? "plus"} busy={pr.busy} disabled={pr.disabled} className={pr.inline ? "ph-pri" : "hide-sm"} onClick={pr.onClick}>{pr.label}</Btn>)}
      </div>}
      {pr && !pr.inline && !pr.noFab && <Fab href={pr.href} onClick={pr.onClick} label={pr.label} />}
    </div>
  );
}

/**
 * The one toolbar every list uses: a search box (flex 1) and a single "Filters" button with a count badge.
 * On phones the filters open in a panel under the row; on desktop they sit inline beside the search.
 * `actions` are desktop-only extras on the right; on phones those live in the page's More menu.
 */
export function ListToolbar({ search, filters, active = 0, onClear, actions, archive, children }: { /** Shows the "Archived" filter. */ archive?: ArchiveView; search?: { value: string; onChange: (v: string) => void; placeholder: string; label?: string }; filters?: ReactNode; active?: number; onClear?: () => void; actions?: ReactNode; children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`ltb${open ? " fopen" : ""}`}>
      {search && <SearchBox value={search.value} onChange={search.onChange} placeholder={search.placeholder} label={search.label} width={300} />}
      {filters && !archive?.on && <button type="button" className="tbtn fil-btn" aria-expanded={open} data-on={active ? "1" : undefined} onClick={() => setOpen((o) => !o)}>Filters{active ? <span className="fcount">{active}</span> : null}{open ? " ▴" : " ▾"}</button>}
      {filters && !archive?.on && <div className={`fil${open ? " open" : ""}`}>{filters}{active > 0 && onClear && <button type="button" className="lnk fil-clear" onClick={onClear}>Clear filters</button>}</div>}
      {archive && <ArchiveToggle a={archive} />}
      {children}
      {actions && !archive?.on && <div className="ltb-x">{actions}</div>}
    </div>
  );
}

type BtnProps = { kind?: "primary" | "secondary" | "soft" | "ghost" | "danger"; icon?: IconName; block?: boolean; busy?: boolean };
const bcls = (k: BtnProps["kind"] = "primary", block?: boolean) => `btn ${k}${block ? " block" : ""}`;
export function Btn({ kind, icon, block, busy, children, ...p }: BtnProps & ButtonHTMLAttributes<HTMLButtonElement>) {
  return <button type="button" {...p} disabled={busy || p.disabled} className={`${bcls(kind, block)}${p.className ? " " + p.className : ""}`}>{icon && <Ico n={icon} size={18} />}{busy ? "Please wait…" : children}</button>;
}
export function LinkBtn({ kind, icon, block, href, children, className }: BtnProps & { href: string; children: ReactNode; className?: string }) {
  return <Link href={href} className={`${bcls(kind, block)}${className ? " " + className : ""}`}>{icon && <Ico n={icon} size={18} />}{children}</Link>;
}
/** Phone only: a 56px round "+" above the tab bar for the page's main create action. Same name as the header button, which is hidden on phones. */
export function Fab({ href, onClick, label }: { href?: string; onClick?: () => void; label: string }) {
  return href ? <Link href={href} className="fab" aria-label={label}><Ico n="plus" size={26} stroke={2.2} /></Link>
    : <button type="button" className="fab" aria-label={label} onClick={onClick}><Ico n="plus" size={26} stroke={2.2} /></button>;
}

export function Card({ title, sub, action, children, className, tone }: { title?: ReactNode; sub?: ReactNode; action?: ReactNode; children?: ReactNode; className?: string; tone?: string }) {
  return (
    <section className={`card${className ? " " + className : ""}`} data-tone={tone}>
      {(title || action) && <div className="card-h"><div>{title && <h2>{title}</h2>}{sub && <p className="sub">{sub}</p>}</div>{action}</div>}
      {children}
    </section>
  );
}

export function Kpi({ tone, label, value, note, testId, onClick, active }: { tone: "green" | "blue" | "orange" | "purple" | "red" | "yellow"; label: string; value: ReactNode; note?: ReactNode; testId?: string; /** Makes the whole card touchable. */ onClick?: () => void; active?: boolean }) {
  const long = typeof value === "string" && value.length > 14 && /[^\d₹,.\s-]/.test(value); // a long name is written smaller, so the cards stay one height
  const inner = <><span className="k-l">{label}</span><span className="k-v">{value}</span>{note && <span className="k-n" title={typeof note === "string" ? note : undefined}>{note}</span>}</>;
  if (onClick) return <button type="button" className={`kpi ${tone} kpi-btn${active ? " on" : ""}`} data-testid={testId} aria-pressed={active} onClick={onClick}>{inner}</button>;
  return <div className={`kpi ${tone}${long ? " k-long" : ""}`} data-testid={testId} title={long ? String(value) : undefined}>{inner}</div>;
}

export function Chip({ tone = "green", children }: { tone?: "green" | "yellow" | "red" | "grey" | "blue" | "purple"; children: ReactNode }) { return <span className={`pill ${tone}`}>{children}</span>; }

/** A label with an input-looking wrapper (icon slot on the right), exactly as in the design. */
export function Fld({ label, hint, icon, children, className, error }: { label?: string; hint?: ReactNode; icon?: IconName; children: ReactNode; className?: string; error?: string }) {
  return (
    <label className={`fld${className ? " " + className : ""}`}>
      {label}
      <span className="box" data-invalid={error ? "true" : undefined}>{children}{icon && <Ico n={icon} size={16} className="box-i" />}</span>
      {error ? <span className="hint err" role="alert">{error}</span> : hint && <span className="hint">{hint}</span>}
    </label>
  );
}
export function Input({ label, hint, icon, error, ...p }: { label?: string; hint?: ReactNode; icon?: IconName; error?: string } & InputHTMLAttributes<HTMLInputElement>) {
  return <Fld label={label} hint={hint} icon={icon} error={error}><input {...p} aria-label={p["aria-label"] ?? label} /></Fld>;
}
/** Every dropdown in the app: the soft list (same as the filters) instead of the browser's plain one. Written like a <select> so screens keep using <option>. */
export function Sel({ label, hint, children, value, onChange, disabled, ...p }: { label?: string; hint?: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  const options: { id: string; label: string }[] = [];
  const walk = (n: ReactNode) => Children.forEach(n, (c) => {
    if (!isValidElement(c)) return;
    const el = c as ReactElement<{ value?: string | number; children?: ReactNode }>;
    if (el.type === "option") { const lab = Children.toArray(el.props.children).join(""); options.push({ id: String(el.props.value ?? lab), label: lab }); }
    else if (el.props.children) walk(el.props.children);
  });
  walk(children);
  const pick = (v: string) => onChange?.({ target: { value: v }, currentTarget: { value: v } } as unknown as React.ChangeEvent<HTMLSelectElement>);
  const cur = String(value ?? "");
  const name = label ?? p["aria-label"] ?? "";
  if (label) return <DropSel label={label} hint={hint} value={cur} onChange={pick} options={options} disabled={disabled} />;
  return <PopSel label={name} value={cur} onChange={pick} options={options} disabled={disabled} />;
}
/** What a screen reader says for a choice button: the field and what is chosen now. */
const spoken = (label: string, chosen?: string) => chosen && chosen !== label ? `${label}: ${chosen}` : label;
/** The label-less version for toolbars: a button with the current choice that opens the soft list. */
function PopSel({ label, value, options, onChange, disabled }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void; disabled?: boolean }) {
  const { open, setOpen, ref } = usePop();
  const cur = options.find((o) => o.id === value);
  return (
    <div className="po-menu" ref={ref}>
      <button type="button" className="tbtn" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={spoken(label, cur?.label ?? options[0]?.label)} onClick={() => setOpen(!open)}>{cur?.label ?? options[0]?.label ?? label}<Ico n="chevron" size={16} /></button>
      {open && <div className="pop sl-pop" role="listbox" aria-label={label}>{options.map((o) => <button key={o.id} type="button" role="option" aria-selected={o.id === value} className={`pi${o.id === value ? " cur" : ""}`} onClick={() => { onChange(o.id); setOpen(false); }}>{o.label}</button>)}</div>}
    </div>
  );
}
/** A one-choice field that opens the same soft list as the filters (instead of the browser's plain list). Scrolls inside, closes on pick. */
export function DropSel({ label, hint, value, onChange, options, disabled, onAdd, addLabel }: { label: string; hint?: ReactNode; value: string; onChange: (v: string) => void; options: { id: string; label: string }[]; disabled?: boolean; /** The list gets a box to type in: it finds what is there, and a name that is not there can be added. The new one should be picked by onAdd. */ onAdd?: (name: string) => Promise<void>; addLabel?: string }) {
  const p = usePop();
  const [name, setName] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const typed = name.trim(), low = typed.toLowerCase();
  const shown = low ? options.filter((o) => o.id && o.label.toLowerCase().includes(low)) : options, exact = options.find((o) => o.id && o.label.toLowerCase() === low);
  const close = () => { setName(""); setErr(undefined); p.setOpen(false); };
  const add = async () => {
    if (!onAdd || !typed || busy) return;
    if (exact) { onChange(exact.id); return close(); }
    setBusy(true); setErr(undefined);
    try { await onAdd(typed); close(); } catch (e) { setErr(e instanceof Error ? e.message : "Could not add it."); } finally { setBusy(false); }
  };
  const cur = options.find((o) => o.id === value);
  return (
    <div className="fld dsel" ref={p.ref}>
      <span>{label}</span>
      <button type="button" className="dsel-btn" aria-haspopup="listbox" aria-expanded={p.open} aria-label={spoken(label, cur?.label ?? options[0]?.label)} disabled={disabled} onClick={() => { p.setOpen(!p.open); setName(""); setErr(undefined); }}><span>{cur?.label ?? options[0]?.label ?? ""}</span><Ico n="chevron" size={16} /></button>
      {p.open && (
        <div className="pop sl-pop mf-pop dsel-pop">
          {onAdd && <div className="dsel-add"><input autoFocus value={name} maxLength={60} placeholder={addLabel ?? "Search or type a new name"} aria-label={addLabel ?? `Search or add, ${label}`} onChange={(e) => { setName(e.target.value); setErr(undefined); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} /></div>}
          <div className="mf-list" role="listbox" aria-label={label}>{shown.map((o) => <button key={o.id} type="button" role="option" aria-selected={o.id === value} className={`pi mf-row${o.id === value ? " on" : ""}`} onClick={() => { onChange(o.id); close(); }}>{o.label}</button>)}</div>
          {onAdd && typed && !exact && <button type="button" className="dsel-new" disabled={busy} onClick={() => void add()}>{busy ? "Adding…" : `Add "${typed}"`}</button>}
          {err && <span className="err" role="alert" style={{ padding: "0 12px 10px" }}>{err}</span>}
        </div>
      )}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}
export function Area({ label, hint, ...p }: { label?: string; hint?: ReactNode } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <label className="fld">{label}<textarea className="area" {...p} aria-label={p["aria-label"] ?? label} />{hint && <span className="hint">{hint}</span>}</label>;
}
export function SearchBox({ value, onChange, placeholder, label, width }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string; width?: number }) {
  return <label className="searchbox" style={width ? { width } : undefined}><Ico n="search" size={18} /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label ?? placeholder} /></label>;
}

export function Seg<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return <div className="seg2" role="group" aria-label={label}>{items.map((i) => <button type="button" key={i.id} aria-pressed={value === i.id} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
}
export function TabsBar({ items: all, value, onChange, max }: { items: { id: string; label: string }[]; value: string; onChange: (v: string) => void; /** With more tabs than this, the rest go into a More list. */ max?: number }) {
  const { open, setOpen, ref } = usePop();
  const cut = max && all.length > max + 1 ? max : all.length, items = all.slice(0, cut), rest = all.slice(cut), inMore = rest.find((i) => i.id === value);
  const bar = <div className="tabsbar" role="tablist">{items.map((i) => <button type="button" role="tab" key={i.id} aria-selected={value === i.id} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
  if (!rest.length) return bar;
  return (
    <div className="tabsmore">
      {bar}
      <div className="tm" ref={ref}>
        <button type="button" className="tm-b" data-on={inMore ? "1" : undefined} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{inMore ? inMore.label : "More"}<Ico n="chevron" size={16} /></button>
        {open && <div className="pop r" role="menu">{rest.map((i) => <button key={i.id} type="button" className="pi" role="menuitemradio" aria-checked={value === i.id} onClick={() => { setOpen(false); onChange(i.id); }}>{i.label}</button>)}</div>}
      </div>
    </div>
  );
}

/** Phone only: the Buy tab's three lists side by side (the bottom bar has one Buy tab for all of them). */
export function BuyTabs({ current }: { current: "po" | "bill" | "dn" }) {
  const t = [["po", "Purchase orders", "/app/purchase-orders"], ["bill", "Purchase bills", "/app/vendor-bills"], ["dn", "Purchase returns", "/app/debit-notes"]] as const;
  return <nav className="tabsbar buy-seg" aria-label="Buying">{t.map(([k, l, h]) => <Link key={k} href={h} aria-current={current === k ? "page" : undefined}>{l}</Link>)}</nav>;
}

/** A click anywhere on a row (not on a button, field or its own link) opens the row's main link. */
function openRow(e: React.MouseEvent<HTMLTableSectionElement>, go: (href: string) => void) {
  const t = e.target as HTMLElement;
  if (t.closest("a,button,input,select,textarea,label,summary,[role=menu],[role=menuitem],[role=button]")) return;
  const tr = t.closest("tr");
  const a = tr?.querySelector<HTMLAnchorElement>('a[href^="/app/"]');
  if (!a || a.target === "_blank" || (e.metaKey || e.ctrlKey)) return;
  go(a.getAttribute("href")!);
}
/** Phone rows: which column goes where. t = title (top left), a = amount (top right), s = sub line start (number), d = date, p = status pill, u = extra detail beside the date (shown with its column name, e.g. "Due 11 Jan"), v = a full third line. Other columns stay in the page for screen readers but are not drawn. */
export type RowSlots = Partial<Record<"t" | "a" | "s" | "d" | "p" | "u" | "v", string>>;
export interface SortState { key: string; dir: "asc" | "desc" }
/** `sortKey` on a heading turns it into a button; `sort` and `onSort` carry the choice. A second click flips the direction. */
export function Tbl({ head, children, min = 640, foot, cards, compact, sort, onSort }: { head: { label: ReactNode; right?: boolean; w?: number; sortKey?: string }[]; children: ReactNode; min?: number; foot?: ReactNode; cards?: boolean; compact?: RowSlots; sort?: SortState | null; onSort?: (key: string) => void }) {
  const router = useRouter();
  const ref = useRef<HTMLTableElement>(null);
  // On a phone a "cards" table shows each row as a card: every cell gets its column name as a small label.
  useEffect(() => {
    // Short cells (dates, numbers, status pills) never wrap onto two lines; long text such as names still can.
    ref.current?.querySelectorAll("tbody td").forEach((td) => { const el = td as HTMLElement; if ((td as HTMLTableCellElement).colSpan <= 1 && !el.querySelector("a:not(.num),button,input,select,textarea") && (el.textContent ?? "").trim().length <= 18) el.dataset.nw = "1"; else delete el.dataset.nw; });
    // A cell with nothing in it shows a dash (see .tb td[data-blank]), so every empty value in the app looks the same.
    const cols = [...(ref.current?.querySelectorAll("thead th") ?? [])].map((th) => (th.querySelector("input") || /^(Actions)?$/.test((th.textContent ?? "").trim()) ? "" : "1"));
    ref.current?.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => { const el = td as HTMLElement; if (cols[i] && (td as HTMLTableCellElement).colSpan <= 1 && tr.children.length === cols.length && !el.firstElementChild && !(el.textContent ?? "").trim()) el.dataset.blank = "1"; else delete el.dataset.blank; }));
    if (!cards || !ref.current) return;
    const names = [...ref.current.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").replace(/\s*[▲▼]$/, "").trim());
    const slot = (n: string) => (compact ? (Object.entries(compact).find(([, v]) => v && new RegExp(`^(${v})$`, "i").test(n))?.[0] ?? "x") : undefined);
    ref.current.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => {
      const el = td as HTMLElement;
      if (el.dataset.label !== names[i] && names[i] && (td as HTMLTableCellElement).colSpan <= 1) el.dataset.label = names[i]!;
      if (compact && names[i] && (td as HTMLTableCellElement).colSpan <= 1 && !el.matches(".act,.chkc,.ck") && !el.querySelector("[aria-label='Row actions'],input[type=checkbox]")) { const sl = slot(names[i]!); const keep = sl === "x" && el.querySelector("button,a,input,select"); const v = keep ? "e" : sl; if (v && el.dataset.slot !== v) el.dataset.slot = v; }
    }));
    // On a phone the total row is a card too: each figure carries its column name.
    ref.current.querySelectorAll("tfoot tr").forEach((tr) => { let col = 0; [...tr.children].forEach((td) => { const el = td as HTMLTableCellElement; if (col > 0 && names[col] && el.colSpan <= 1) el.dataset.label = names[col]!; col += el.colSpan; }); });
  });
  // A table that fits its box lets the heading row stay at the top while the page scrolls (a wide one keeps its own sideways scroll).
  useEffect(() => {
    const t = ref.current, box = t?.parentElement;
    if (!t || !box) return;
    const fit = () => { box.toggleAttribute("data-fits", t.offsetWidth <= box.clientWidth + 1); box.style.setProperty("--rows", `${t.offsetHeight + 2}px`); };
    const ro = new ResizeObserver(fit); ro.observe(t); ro.observe(box); fit();
    return () => ro.disconnect();
  }, []);
  return (
    <div className={cards ? "tw cards" : "tw"} tabIndex={0}>
      <table className={cards ? (compact ? "tb cards cmp" : "tb cards") : "tb"} style={{ minWidth: min }} ref={ref}>
        <thead><tr>{head.map((h, i) => {
          const on = !!h.sortKey && sort?.key === h.sortKey;
          return <th key={i} className={h.right ? "r" : undefined} style={h.w ? { width: h.w } : undefined} aria-sort={on ? (sort!.dir === "asc" ? "ascending" : "descending") : undefined}>
            {h.sortKey && onSort ? <button type="button" className="th-sort" onClick={() => onSort(h.sortKey!)}>{h.label}<span aria-hidden="true">{on ? (sort!.dir === "asc" ? " ▲" : " ▼") : ""}</span></button> : h.label}</th>;
        })}</tr></thead>
        <tbody onClick={(e) => openRow(e, (h) => router.push(h))}>{children}</tbody>
        {foot}
      </table>
    </div>
  );
}
/** Nothing to show. A main list passes `icon` and `add`, so an empty page says what belongs there and starts it in one tap. */
export function Empty({ children, icon, add }: { children: ReactNode; icon?: IconName; add?: { label: string; href?: string; onClick?: () => void; hidden?: boolean } }) {
  if (!icon) return <p className="empty">{children}</p>;
  return (
    <div className="empty empty-big">
      <span className="empty-ic" aria-hidden="true"><Ico n={icon} size={26} /></span>
      <p>{children}</p>
      {add && !add.hidden && (add.href ? <LinkBtn kind="secondary" icon="plus" href={add.href}>{add.label}</LinkBtn> : <Btn kind="secondary" icon="plus" onClick={add.onClick}>{add.label}</Btn>)}
    </div>
  );
}
export function Avatar({ name, src }: { name: string; src?: string | null }) {
  if (src) return <img className="av" src={src} alt="" style={{ objectFit: "cover" }} />;
  return <span className="av" aria-hidden="true">{name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>;
}
export const Swatch = ({ hex, size = 36 }: { hex: string; size?: number }) => <span className="sw" style={{ background: hex, width: size, height: size }} aria-hidden="true" />;

/**
 * Where to put a menu opened from a button so it is never cut off: fixed to the screen, opening upward when there is no room below.
 * (A table scrolls sideways, which clips anything hanging below its last row.)
 */
export function menuPlace(btn: HTMLElement, items: number): CSSProperties {
  const r = btn.getBoundingClientRect(), need = items * 46 + 28;
  const up = window.innerHeight - r.bottom < need && r.top > window.innerHeight - r.bottom;
  return { position: "fixed", insetInlineEnd: "auto", insetInlineStart: "auto", left: "auto", right: Math.max(8, window.innerWidth - r.right), ...(up ? { top: "auto", bottom: window.innerHeight - r.top + 4 } : { top: r.bottom + 4, bottom: "auto" }), maxHeight: Math.max(160, (up ? r.top : window.innerHeight - r.bottom) - 16), overflowY: "auto" };
}

/** Popover that closes on outside click / Escape. */
export function usePop() {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    const t0 = Date.now(), close = (e: Event) => { if (ref.current && e.target instanceof Node && ref.current.contains(e.target)) return; if (Date.now() - t0 > 300) setOpen(false); }; // scrolling the list inside the menu keeps it open // a scroll right after opening is the page making room, not the user leaving
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc); window.addEventListener("scroll", close, true); window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
  }, [open]);
  // A list that would run off the bottom of the screen opens upwards (or shrinks to the room there is), so it is never cut off.
  useLayoutEffect(() => {
    if (!open) return;
    const el = ref.current?.querySelector<HTMLElement>(".pop"), host = ref.current;
    if (!el || !host) return;
    if (getComputedStyle(el).position === "fixed") return; // already placed by menuPlace; moving it again threw it off the screen
    el.classList.remove("pop-up"); el.style.maxHeight = "";
    const r = el.getBoundingClientRect();
    if (r.bottom <= window.innerHeight - 8) return;
    const h = host.getBoundingClientRect(), above = h.top - 12, below = window.innerHeight - h.bottom - 12;
    if (above > below) { el.classList.add("pop-up"); el.style.maxHeight = `${Math.max(140, Math.min(360, above))}px`; } else el.style.maxHeight = `${Math.max(140, below)}px`;
  }, [open]);
  return { open, setOpen, ref };
}

/** Grey shimmering rows while a table loads, in place of the word "Loading". */
export function SkelRows({ cols, rows = 6 }: { cols: number; rows?: number }) {
  return <>{Array.from({ length: rows }, (_, r) => <tr key={r} aria-busy="true" className="skelrow">{Array.from({ length: cols }, (_, c) => <td key={c}><div className="skel" style={{ height: 16, width: c === 0 ? 24 : c === 1 ? "70%" : `${45 + ((r * 7 + c * 13) % 40)}%` }} /></td>)}</tr>)}</>;
}
/** A table-shaped skeleton: grey header bars, then shimmering rows. `cols` is a number or a list of widths (%), a negative-free list where 0 = narrow. */
export function ListSkel({ cols = 6, rows = 8, head = true, compact = false, bare = false }: { cols?: number | number[]; rows?: number; head?: boolean; compact?: boolean; bare?: boolean }) {
  const n = typeof cols === "number" ? cols : cols.length;
  const w = (c: number, r: number) => (Array.isArray(cols) ? cols[c]! : c === 0 ? 70 : 40 + ((r * 7 + c * 13) % 40));
  const table = (
    <table className={compact ? "tb skeltb compact" : "tb skeltb"} aria-hidden="true" style={{ minWidth: 0 }}>
      {head && <thead><tr>{Array.from({ length: n }, (_, c) => <th key={c}><div className="skel" style={{ height: 10, width: `${Math.min(70, w(c, 1))}%` }} /></th>)}</tr></thead>}
      <tbody>{Array.from({ length: rows }, (_, r) => <tr key={r} className="skelrow">{Array.from({ length: n }, (_, c) => <td key={c}><div className="skel" style={{ height: 14, width: `${w(c, r)}%` }} /></td>)}</tr>)}</tbody>
    </table>
  );
  return bare ? <div role="group" aria-busy="true" aria-label="Loading">{table}</div> : <div className="tw" role="group" aria-busy="true" aria-label="Loading">{table}</div>;
}
/** A few shimmering lines for a card or a page. */
export function SkelBlock({ lines = 4, h = 18 }: { lines?: number; h?: number }) {
  return <div className="skelblock" role="group" aria-busy="true" aria-label="Loading">{Array.from({ length: lines }, (_, i) => <div key={i} className="skel" style={{ height: h, width: i === lines - 1 ? "55%" : "100%" }} />)}</div>;
}
