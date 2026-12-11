"use client";
import Link from "next/link";
import { useEffect, useState, type CSSProperties } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { parties } from "../lib/api";
import { Ico, menuPlace, usePop } from "./ds";
import { useSession } from "../app/session";

const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** 2026-12-06 -> "06 Dec" (list date); with year -> "06 Dec 2026" (form and invoice date). */
export const fmtDay = (iso: string | null | undefined, year = false) => (iso ? `${iso.slice(8, 10)} ${MON[Number(iso.slice(5, 7)) - 1] ?? ""}${year ? ` ${iso.slice(0, 4)}` : ""}` : "");
export const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const addDays = (iso: string, n: number) => ymd(new Date(Date.parse(`${iso}T00:00:00`) + n * 86400000));

export type Period = "month" | "last" | "year" | "all";
export const PERIODS: { id: Period; label: string }[] = [{ id: "month", label: "This month" }, { id: "last", label: "Last month" }, { id: "year", label: "This financial year" }, { id: "all", label: "All time" }];
export function periodRange(p: Period, now = new Date()): { from?: string; to?: string } {
  const y = now.getFullYear(), m = now.getMonth();
  if (p === "month") return { from: ymd(new Date(y, m, 1)), to: ymd(new Date(y, m + 1, 0)) };
  if (p === "last") return { from: ymd(new Date(y, m - 1, 1)), to: ymd(new Date(y, m, 0)) };
  if (p === "year") { const s = m >= 3 ? y : y - 1; return { from: `${s}-04-01`, to: `${s + 1}-03-31` }; }
  return {};
}

/** A toolbar button that opens a small list of choices (the design's "This month", "All customers"). */
export function FilterMenu({ label, value, options, onChange }: { label: string; value: string; options: { id: string; label: string }[]; onChange: (v: string) => void }) {
  const { open, setOpen, ref } = usePop();
  const [find, setFind] = useState("");
  const cur = options.find((o) => o.id === value);
  const shown = options.filter((o) => o.id === "all" || !find.trim() || o.label.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <div className="po-menu" ref={ref}>
      <button type="button" className="tbtn" aria-haspopup="listbox" aria-expanded={open} onClick={() => { setOpen(!open); setFind(""); }}>{cur?.label ?? label}<Ico n="chevron" size={16} /></button>
      {open && (
        <div className="pop sl-pop" role="listbox" aria-label={label}>
          {options.length > 8 && <input className="pop-find" type="search" autoFocus placeholder="Type to find" aria-label={`Find in ${label}`} value={find} onChange={(e) => setFind(e.target.value)} />}
          {shown.length === 0 && <span className="sub" style={{ padding: "6px 12px" }}>No match</span>}
          {shown.map((o) => <button key={o.id} type="button" role="option" aria-selected={o.id === value} className={`pi${o.id === value ? " cur" : ""}`} onClick={() => { onChange(o.id); setOpen(false); }}>{o.label}</button>)}
        </div>
      )}
    </div>
  );
}

/** The kebab button of a table row. Items are links or buttons; a "-" item draws a divider. */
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

/** Customers (or vendors) and agents for the list filters. */
export function useParties(kind: "customer" | "vendor" | "agent" | "transporter"): PartyListItem[] {
  const s = useSession();
  const [v, setV] = useState<PartyListItem[]>([]);
  useEffect(() => { void parties.list(s.team.id, { kind }).then((p) => setV(p.items), () => undefined); }, [s.team.id, kind]);
  return v;
}

const PAY: Record<string, ["green" | "grey" | "blue", string]> = { paid: ["green", "Paid"], due: ["grey", "Due"], part: ["blue", "Part paid"] };
export function payState(d: { paid: number; outstanding: number }): string { return d.outstanding <= 0 ? "paid" : d.paid > 0 ? "part" : "due"; }
export const PayChip = ({ d }: { d: { paid: number; outstanding: number; chDue?: number } }) => {
  const st = payState(d), [t, l] = PAY[st]!;
  return <span style={{ display: "inline-flex", gap: 6, flexWrap: "wrap" }}><span className={`pill ${t}`}>{st === "paid" ? l : `${l} ${rs(d.outstanding)}`}</span>{(d.chDue ?? 0) > 0 && <span className="pill yellow" title="Still to receive on the CH bill">CH due {rs(d.chDue!)}</span>}</span>;
};
export const EinvChip = ({ s }: { s: string }) => s === "done" ? <span className="pill green">IRN done</span> : s === "pending" ? <span className="pill yellow">e-invoice pending</span> : <span className="pill grey">Not needed</span>;

/** ₹1,26,500 (whole rupees drop the decimals, as in the design's lists) and ₹17,760.00 (always two decimals, as in the forms). */
export const rs = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
export const rs2 = (n: number) => `${n < 0 ? "-" : ""}₹${Math.abs(n).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
