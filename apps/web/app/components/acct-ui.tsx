"use client";
import { useEffect, useId, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Link from "next/link";
import { createPortal } from "react-dom";
import { Btn, Ico, menuPlace, usePop } from "./ds";
import { todayIso } from "../lib/dates";

/** Helpers shared by the stock and accounts screens (modal, drop-down filter, row menu, money and date formats). */

export const rs = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
export const qty = (n: number) => n.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-07 to "07 Dec" (or "07 Dec 2026"). */
export const dmy = (iso: string, year = false) => { const [y, m, d] = iso.split("-"); return `${d} ${MONTHS[Number(m) - 1]}${year ? ` ${y}` : ""}`; };
export const today = () => todayIso();
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export type Period = "month" | "last" | "year" | "all" | "today" | "week" | "quarter" | "lastyear";
export const PERIODS: { id: Period; label: string }[] = [{ id: "today", label: "Today" }, { id: "week", label: "Last 7 days" }, { id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "quarter", label: "This quarter" }, { id: "year", label: "This financial year" }, { id: "lastyear", label: "Last financial year" }, { id: "all", label: "All time" }];
/** From and to dates (inclusive) of a period; the financial year starts in April. */
export function range(p: Period, now = new Date()): { from: string; to: string } {
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "today") return { from: iso(now), to: iso(now) };
  if (p === "week") return { from: iso(new Date(y, m, now.getDate() - 6)), to: iso(now) };
  if (p === "quarter") { const qs = m - ((m + 9) % 3); return { from: iso(new Date(y, qs, 1)), to: iso(new Date(y, qs + 3, 0)) }; }
  if (p === "lastyear") { const fy = (m >= 3 ? y : y - 1) - 1; return { from: `${fy}-04-01`, to: `${fy + 1}-03-31` }; }
  if (p === "month") return { from: iso(new Date(y, m, 1)), to: iso(new Date(y, m + 1, 0)) };
  if (p === "last") return { from: iso(new Date(y, m - 1, 1)), to: iso(new Date(y, m, 0)) };
  if (p === "year") { const fy = m >= 3 ? y : y - 1; return { from: `${fy}-04-01`, to: `${fy + 1}-03-31` }; }
  return { from: "2000-01-01", to: "2099-12-31" };
}

/** A button that opens a list of choices, like the filter buttons in the design ("All modes", "This month"). */
export function Drop<T extends string>({ label, value, options, onChange, active }: { label: string; value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; active?: boolean }) {
  const p = usePop();
  const cur = options.find((o) => o.id === value);
  return (
    <div className="dd" ref={p.ref}>
      <button type="button" aria-haspopup="listbox" aria-expanded={p.open} aria-pressed={active} onClick={() => p.setOpen(!p.open)}>{cur?.label ?? label}<Ico n="chevron" size={16} /></button>
      {p.open && <div className="pop" role="listbox" aria-label={label}>{options.map((o) => <button type="button" role="option" aria-selected={o.id === value} key={o.id} className="pi" onClick={() => { onChange(o.id); p.setOpen(false); }}>{o.label}</button>)}</div>}
    </div>
  );
}

/** The search/filter/export strip above a list. On a phone everything but the search box folds behind one "Filters" button that shows how many filters are on. */
export function StkBar({ active = 0, children }: { active?: number; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`stk-bar${open ? " fopen" : ""}`}>
      <button type="button" className="tbtn fil-btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Filters{active ? <span className="fcount">{active}</span> : null}{open ? " ▴" : " ▾"}</button>
      {children}
    </div>
  );
}

/** The three-dot menu at the end of a table row. */
export function RowMenu({ items, label = "Row actions" }: { items: { label: string; onClick?: () => void; href?: string; danger?: boolean }[]; label?: string }) {
  const p = usePop();
  const [at, setAt] = useState<CSSProperties>();
  return (
    <div ref={p.ref} style={{ display: "inline-block", position: "relative" }}>
      <button type="button" className="iconbtn" aria-label={label} aria-haspopup="menu" aria-expanded={p.open} onClick={(e) => { setAt(menuPlace(e.currentTarget, items.length)); p.setOpen(!p.open); }}><Ico n="more" /></button>
      {p.open && <div className="pop r rowpop" role="menu" style={at}>{items.map((i) => i.href
        ? <Link key={i.label} role="menuitem" href={i.href}>{i.label}</Link>
        : <button type="button" role="menuitem" key={i.label} className="pi" style={i.danger ? { color: "var(--red)" } : undefined} onClick={() => { p.setOpen(false); i.onClick?.(); }}>{i.label}</button>)}</div>}
    </div>
  );
}

/** Dialog over the page: Escape closes it, focus goes into it and comes back afterwards. */
export function Modal({ title, onClose, children, footer, wide }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; wide?: boolean }) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    (ref.current?.querySelector<HTMLElement>(".mdl-b input:not([readonly]),.mdl-b select,.mdl-b textarea") ?? ref.current?.querySelector<HTMLElement>(".mdl-b button,.mdl-f button"))?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); prev?.focus?.(); };
  }, []);
  return (
    <div className="mdl-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`mdl${wide ? " wide" : ""}`} role="dialog" aria-modal="true" aria-labelledby={id} ref={ref}>
        <div className="mdl-h"><h2 id={id}>{title}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">{children}</div>
        {footer && <div className="mdl-f">{footer}</div>}
      </div>
    </div>
  );
}
export function ModalActions({ onCancel, save, busy, disabled, onSave, onSaveAgain }: { onCancel: () => void; save: string; busy?: boolean; disabled?: boolean; onSave: () => void; /** Adds a "Save and add another" button. */ onSaveAgain?: () => void }) {
  return <><Btn kind="secondary" onClick={onCancel}>Cancel</Btn>{onSaveAgain && <Btn kind="secondary" busy={busy} disabled={disabled} onClick={onSaveAgain}>Save and add another</Btn>}<Btn busy={busy} disabled={disabled} onClick={onSave}>{save}</Btn></>;
}

/** Type to search, press a result to choose. `load` returns the matches for the typed text. The list floats above the page (never clipped by a dialog), flips up when there is no room below, and works with the arrow keys. */
export function Pick<T>({ label, value, load, text, onPick, onText, placeholder, hint }: { onText?: (t: string) => void; label: string; value: string; load: (q: string, signal: AbortSignal) => Promise<T[]>; text: (t: T) => ReactNode; onPick: (t: T) => void; placeholder?: string; hint?: ReactNode }) {
  const id = useId();
  const [q, setQ] = useState(value);
  const [list, setList] = useState<T[] | null>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number; max: number } | null>(null);
  const ac = useRef<AbortController | null>(null);
  const box = useRef<HTMLSpanElement>(null);
  const ul = useRef<HTMLUListElement>(null);
  useEffect(() => { setQ(value); }, [value]);
  useEffect(() => {
    if (!open) return;
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    const h = setTimeout(() => { load(q, c.signal).then((r) => { setList(r); setHi(0); }, () => undefined); }, 200);
    return () => { clearTimeout(h); c.abort(); };
  }, [q, open]);
  const place = () => {
    const r = box.current?.getBoundingClientRect();
    if (!r) return;
    const below = window.innerHeight - r.bottom - 16, above = r.top - 16;
    const up = below < 200 && above > below;
    setPos({ left: r.left, width: r.width, ...(up ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }), max: Math.max(140, Math.min(320, up ? above : below)) });
  };
  useEffect(() => {
    if (!open) return;
    place();
    const f = (e: Event) => { if (!(e.target instanceof Node && ul.current?.contains(e.target))) place(); };
    window.addEventListener("resize", f); window.addEventListener("scroll", f, true);
    return () => { window.removeEventListener("resize", f); window.removeEventListener("scroll", f, true); };
  }, [open, list]);
  useEffect(() => { ul.current?.children[hi]?.scrollIntoView({ block: "nearest" }); }, [hi]);
  const choose = (t: T) => { onPick(t); setOpen(false); };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); return; }
    if (!open || !list?.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setHi((i) => Math.min(list.length - 1, i + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((i) => Math.max(0, i - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const t = list[hi]; if (t !== undefined) choose(t); }
  };
  const show = open && pos && list !== null;
  return (
    <div className="fld combo2">
      <label htmlFor={id}>{label}</label>
      <span className="box" ref={box}><input id={id} role="combobox" aria-expanded={open} aria-autocomplete="list" autoComplete="off" value={q} placeholder={placeholder} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={onKey} onChange={(e) => { setQ(e.target.value); onText?.(e.target.value); setOpen(true); }} /><Ico n="chevron" size={16} className="box-i" /></span>
      {show && createPortal(
        <ul ref={ul} className="pick-list" role="listbox" aria-label={label} style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.max }}>
          {list.length === 0 ? <li className="pick-empty" role="presentation">No match. Keep typing, or use what you typed.</li>
            : list.map((t, i) => <li key={i} role="option" aria-selected={i === hi} onMouseEnter={() => setHi(i)} onMouseDown={(e) => { e.preventDefault(); choose(t); }}>{text(t)}</li>)}
        </ul>, document.body)}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** One page of rows as CSV, so "Export" works on exactly what is on screen. */
export { downloadCsv } from "../lib/csv";
