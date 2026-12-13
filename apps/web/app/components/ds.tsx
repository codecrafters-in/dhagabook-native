"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type CSSProperties, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from "react";
import { ICONS, type IconName } from "./icons";
import { useI18n } from "../lib/i18n";

/** Design-system building blocks. Class names map 1:1 to globals.css; sizes and colours come from the design canvas. */
export function Ico({ n, size = 20, className, stroke }: { n: IconName; size?: number; className?: string; stroke?: number }) {
  return <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke ?? 1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[n]} /></svg>;
}

export function PageHead({ title, sub, crumbs, children }: { title: ReactNode; sub?: ReactNode; crumbs?: { href?: string; label: string }[]; children?: ReactNode }) {
  const { w } = useI18n();
  // Titles follow the language chosen on the account; the English text is the key.
  const shown = typeof title === "string" ? w(title) : title;
  // The browser tab says which page this is, not just the product name.
  useEffect(() => { if (typeof shown === "string" && shown) document.title = `${shown} - Dhagabook`; }, [shown]);
  return (
    <div className="ph">
      <div className="ph-t">
        {crumbs && <nav className="crumbs" aria-label="Breadcrumb">{crumbs.map((c, i) => <span key={i}>{c.href ? <Link href={c.href}>{c.label}</Link> : c.label}{i < crumbs.length - 1 && " / "}</span>)}</nav>}
        <h1>{shown}</h1>
        {sub && <span className="sub">{sub}</span>}
      </div>
      {children && <div className="ph-a">{children}</div>}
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

export function Kpi({ tone, label, value, note, testId }: { tone: "green" | "blue" | "orange" | "purple" | "red" | "yellow"; label: string; value: ReactNode; note?: ReactNode; testId?: string }) {
  return <div className={`kpi ${tone}`} data-testid={testId}><span className="k-l">{label}</span><span className="k-v">{value}</span>{note && <span className="k-n">{note}</span>}</div>;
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
export function Sel({ label, hint, children, ...p }: { label?: string; hint?: ReactNode } & SelectHTMLAttributes<HTMLSelectElement>) {
  return <Fld label={label} hint={hint} icon="chevron"><select {...p} aria-label={p["aria-label"] ?? label}>{children}</select></Fld>;
}
export function Area({ label, hint, ...p }: { label?: string; hint?: ReactNode } & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return <label className="fld">{label}<textarea className="area" {...p} aria-label={p["aria-label"] ?? label} />{hint && <span className="hint">{hint}</span>}</label>;
}
export function SearchBox({ value, onChange, placeholder, label, width }: { value: string; onChange: (v: string) => void; placeholder: string; label?: string; width?: number }) {
  return <label className="searchbox" style={width ? { width } : undefined}><Ico n="search" size={18} /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={label ?? placeholder} /></label>;
}

export function Pills<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return <div className="pills" role="group" aria-label={label}>{items.map((i) => <button type="button" key={i.id} aria-pressed={value === i.id} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
}
export function Seg<T extends string>({ items, value, onChange, label }: { items: { id: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return <div className="seg2" role="group" aria-label={label}>{items.map((i) => <button type="button" key={i.id} aria-pressed={value === i.id} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
}
export function TabsBar({ items, value, onChange }: { items: { id: string; label: string }[]; value: string; onChange: (v: string) => void }) {
  return <div className="tabsbar" role="tablist">{items.map((i) => <button type="button" role="tab" key={i.id} aria-selected={value === i.id} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>;
}

/** Phone only: the Buy tab's three lists side by side (the bottom bar has one Buy tab for all of them). */
export function BuyTabs({ current }: { current: "po" | "bill" | "dn" }) {
  const t = [["po", "Purchase orders", "/app/purchase-orders"], ["bill", "Vendor bills", "/app/vendor-bills"], ["dn", "Debit notes", "/app/debit-notes"]] as const;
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
    if (!cards || !ref.current) return;
    const names = [...ref.current.querySelectorAll("thead th")].map((th) => (th.textContent ?? "").replace(/\s*[▲▼]$/, "").trim());
    const slot = (n: string) => (compact ? (Object.entries(compact).find(([, v]) => v && new RegExp(`^(${v})$`, "i").test(n))?.[0] ?? "x") : undefined);
    ref.current.querySelectorAll("tbody tr").forEach((tr) => [...tr.children].forEach((td, i) => {
      const el = td as HTMLElement;
      if (el.dataset.label !== names[i] && names[i] && (td as HTMLTableCellElement).colSpan <= 1) el.dataset.label = names[i]!;
      if (compact && names[i] && (td as HTMLTableCellElement).colSpan <= 1 && !el.matches(".act,.chkc,.ck") && !el.querySelector("[aria-label='Row actions'],input[type=checkbox]")) { const sl = slot(names[i]!); const keep = sl === "x" && el.querySelector("button,a,input,select"); const v = keep ? "e" : sl; if (v && el.dataset.slot !== v) el.dataset.slot = v; }
    }));
  });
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
export const Empty = ({ children }: { children: ReactNode }) => <p className="empty">{children}</p>;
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
  const r = btn.getBoundingClientRect(), need = items * 40 + 24;
  const up = window.innerHeight - r.bottom < need && r.top > need;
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
    const t0 = Date.now(), close = () => { if (Date.now() - t0 > 300) setOpen(false); }; // a scroll right after opening is the page making room, not the user leaving
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc); window.addEventListener("scroll", close, true); window.addEventListener("resize", close);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); window.removeEventListener("scroll", close, true); window.removeEventListener("resize", close); };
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
  return bare ? <div aria-busy="true" aria-label="Loading">{table}</div> : <div className="tw" aria-busy="true" aria-label="Loading">{table}</div>;
}
/** A few shimmering lines for a card or a page. */
export function SkelBlock({ lines = 4, h = 18 }: { lines?: number; h?: number }) {
  return <div className="skelblock" aria-busy="true" aria-label="Loading">{Array.from({ length: lines }, (_, i) => <div key={i} className="skel" style={{ height: h, width: i === lines - 1 ? "55%" : "100%" }} />)}</div>;
}
