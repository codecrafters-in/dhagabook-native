"use client";
import { useEffect, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { onPrint } from "./print";

const stamp = () => new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
export interface RCol { label: string; right?: boolean }

/**
 * A report's own printed page: company, title, period, printed-on, the table with a totals row, and (through the page margin box) page numbers.
 * It exists only on paper (`.rs-only`); the screen layout is wrapped in `.rs-hide`. `land` prints the sheet on landscape A4.
 */
export function RSheet({ company, title, period, head, rows, foot, land, children }: { company: string; title: string; period: string; head: RCol[]; rows: ReactNode[][]; foot?: ReactNode[]; land?: boolean; children?: ReactNode }) {
  const [at, setAt] = useState(stamp);
  useEffect(() => onPrint(() => flushSync(() => setAt(stamp())), () => undefined), []);
  const cell = (c: ReactNode, i: number, tag: "td" | "th" = "td") => { const T = tag; return <T key={i} className={head[i]?.right ? "r" : undefined}>{c}</T>; };
  return (
    <div className={land ? "rs-only rs-land" : "rs-only"}>
      <div className="rs-top"><b>{company}</b><span>Printed {at}</span></div>
      <h2>{title}</h2>
      <p>{period}</p>
      <table className="tb">
        <thead><tr>{head.map((h, i) => cell(h.label, i, "th"))}</tr></thead>
        <tbody>{rows.map((r, n) => <tr key={n}>{r.map((c, i) => cell(c, i))}</tr>)}</tbody>
        {foot && <tfoot><tr>{foot.map((c, i) => cell(c, i))}</tr></tfoot>}
      </table>
      {children}
    </div>
  );
}
