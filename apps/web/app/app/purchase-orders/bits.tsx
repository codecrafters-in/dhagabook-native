"use client";
import Link from "next/link";
import { useEffect, useId, useState, type CSSProperties, type ReactNode } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { parties } from "../../lib/api";
import { Ico, menuPlace, usePop } from "../../components/ds";
import { useSession } from "../session";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-06 -> "06 Dec" (the design's list date). */
export const fmtDay = (iso: string | null | undefined) => (iso ? `${iso.slice(8, 10)} ${MON[Number(iso.slice(5, 7)) - 1] ?? ""}` : "");

export type Period = "month" | "last" | "year" | "all";
export const PERIODS: { id: Period; label: string }[] = [{ id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "year", label: "This financial year" }, { id: "all", label: "All time" }];
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export function periodRange(p: Period, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "month") return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
  if (p === "last") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (p === "year") { const s = m >= 3 ? y : y - 1; return { from: `${s}-04-01`, to: `${s + 1}-03-31` }; }
  return {};
}

/** A toolbar button that opens a small list of choices (the design's "This month" / "All vendors"). */
export function FilterMenu({ label, value, options, onChange }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void }) {
  const { open, setOpen, ref } = usePop();
  const cur = options.find((o) => o.id === value);
  return (
    <div className="po-menu" ref={ref}>
      <button type="button" className="tbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => setOpen(!open)}>{cur?.label ?? label}<Ico n="chevron" size={16} /></button>
      {open && (
        <div className="pop" role="listbox" aria-label={label}>
          {options.map((o) => <button key={o.id} type="button" role="option" aria-selected={o.id === value} className={`pi${o.id === value ? " cur" : ""}`} onClick={() => { onChange(o.id); setOpen(false); }}>{o.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** Vendors for the "All vendors" filter. */
export function useVendors(): PartyListItem[] {
  const s = useSession();
  const [v, setV] = useState<PartyListItem[]>([]);
  useEffect(() => {
    let off = false;
    void (async () => { const all: PartyListItem[] = []; let cursor: string | undefined; for (let i = 0; i < 40; i++) { const p = await parties.list(s.team.id, { kind: "vendor", cursor }); all.push(...p.items); if (!p.nextCursor) break; cursor = p.nextCursor; if (off) return; } if (!off) setV(all); })().catch(() => undefined);
    return () => { off = true; };
  }, [s.team.id]);
  return v;
}

/** The kebab button of a table row. Items are links or buttons. */
export function RowMenu({ items }: { items: ({ label: string; href?: string; onClick?: () => void; danger?: boolean } | false | "-")[] }) {
  const { open, setOpen, ref } = usePop();
  const [at, setAt] = useState<CSSProperties>();
  return (
    <td className="act" ref={ref as never}>
      <button type="button" className="rowbtn" aria-label="Row actions" aria-haspopup="menu" aria-expanded={open} onClick={(e) => { setAt(menuPlace(e.currentTarget, items.length)); setOpen(!open); }}><Ico n="more" /></button>
      {open && (
        <div className="pop" role="menu" style={at}>
          {items.map((i, n) => i === "-" ? <hr key={n} /> : i && (i.href
            ? <Link key={n} href={i.href} role="menuitem">{i.label}</Link>
            : <button key={n} type="button" role="menuitem" className={`pi${i.danger ? " sl-danger" : ""}`} onClick={() => { setOpen(false); i.onClick?.(); }}>{i.label}</button>))}
        </div>
      )}
    </td>
  );
}

export const StatusChip = ({ status }: { status: string }) => {
  const m: Record<string, [string, string]> = { draft: ["grey", "Draft"], sent: ["blue", "Ordered"], part_received: ["blue", "Part received"], received: ["green", "Received"], cancelled: ["red", "Cancelled"] };
  const [tone, text] = m[status] ?? ["grey", status];
  return <span className={`pill ${tone}`}>{text}</span>;
};

/** Type-ahead picker in the design-system style (label above a box, results below). */
export function Combo<T extends { key: string }>({ label, value, onQuery, results, onPick, render, placeholder }: { label: string; value: string; onQuery: (q: string) => void; results: T[]; onPick: (t: T) => void; render: (t: T) => ReactNode; placeholder?: string }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  return (
    <div className="po-combo">
      <label className="fld" htmlFor={id}>{label}
        <span className="box"><input id={id} role="combobox" aria-expanded={open && results.length > 0} aria-controls={`${id}-l`} aria-autocomplete="list" autoComplete="off" value={value} placeholder={placeholder}
          onChange={(e) => { onQuery(e.target.value); setOpen(true); }} onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); }} onBlur={() => setTimeout(() => setOpen(false), 150)} /><Ico n="search" size={16} className="box-i" /></span>
      </label>
      {open && results.length > 0 && (
        <ul id={`${id}-l`} role="listbox" aria-label={label}>
          {results.map((r) => <li key={r.key} role="option" aria-selected={false} onMouseDown={(e) => { e.preventDefault(); onPick(r); setOpen(false); }}>{render(r)}</li>)}
        </ul>
      )}
    </div>
  );
}

/** ₹1,41,600 (Indian grouping, paise only when present), as in the design. */
export const rupee = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
