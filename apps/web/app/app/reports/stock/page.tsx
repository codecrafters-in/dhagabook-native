"use client";
import { useEffect, useState } from "react";
import type { StockByCategory } from "@dhagabook/shared";
import { ApiError, api, reports } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { Btn, Card, Empty, Ico, PageHead, Sel, Tbl } from "../../../components/ds";
import { longDate, rupee } from "../../parties/_c/fmt";
import { useSession } from "../../session";
import { todayIso } from "../../../lib/dates";
import { qtyText, unitShort } from "../../../lib/catalog";

const n = (v: number) => v.toLocaleString("en-IN");
export default function ReportStock() {
  const s = useSession();
  const [g, setG] = useState(""), [gs, setGs] = useState<{ id: string; name: string }[]>([]), [rows, setRows] = useState<StockByCategory[] | null>(null), [error, setError] = useState<string>();
  useEffect(() => { api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then(setGs, () => undefined); }, [s.team.id]);
  useEffect(() => { setRows(null); reports.stockByCategory(s.team.id, g || undefined).then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, g]);
  const sum = (k: "onHand" | "value" | "sold30") => (rows ?? []).reduce((t, r) => t + r[k], 0);
  // One unit for every category goes in the heading; mixed units go beside each figure and the totals carry none.
  const us = new Set((rows ?? []).map((r) => unitShort(r.unit, r.unitCode))), one = us.size === 1 ? [...us][0]! : "", suf = one ? ` (${one})` : "";
  const q = (v: number, r: StockByCategory) => (one ? n(v) : qtyText(v, unitShort(r.unit, r.unitCode)));
  /** Metres and pieces are never added together: with mixed units the total is shown once per unit. */
  const byUnit = (k: "onHand" | "sold30") => { const m = new Map<string, number>(); for (const r of rows ?? []) { const u = unitShort(r.unit, r.unitCode); m.set(u, (m.get(u) ?? 0) + r[k]); } return [...m].map(([u, v]) => qtyText(v, u)).join(" + "); };
  const tot = (k: "onHand" | "sold30") => (one ? n(sum(k)) : byUnit(k));
  const days = one && sum("sold30") > 0 ? Math.round((sum("onHand") / sum("sold30")) * 30) : null;
  return (
    <>
      <PageHead title="Stock summary" sub="On hand, value and movement by category" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Stock summary" }]}>
        <Btn kind="secondary" icon="download" disabled={!rows?.length} onClick={() => rows && downloadCsv("stock-summary.csv", [["Category", `On hand${suf}`, "Value", `Sold last 30 days${suf}`, "Days of stock"], ...rows.map((r) => [r.category, r.onHand, r.value, r.sold30, r.days ?? ""])])}>Export</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        <span className="tbtn"><Ico n="calendar" size={18} />As on {longDate(todayIso())}</span>
        <Sel aria-label="All godowns" value={g} onChange={(e) => setG(e.target.value)}><option value="">All godowns</option>{gs.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>
        <span className="pill grey">Group by category</span>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!rows ? <Card><div className="skel" style={{ height: 140 }} aria-busy="true" /></Card> : rows.length === 0 ? <Card><Empty>No stock yet.</Empty></Card> : (
        <Tbl min={640} head={[{ label: "Category" }, { label: `On hand${suf}`, right: true }, { label: "Value", right: true }, { label: `Sold last 30 days${suf}`, right: true }, { label: "Days of stock", right: true }]}
          foot={<tfoot><tr><td>All categories</td><td className="r">{tot("onHand")}</td><td className="r">{rupee(sum("value"))}</td><td className="r">{tot("sold30")}</td><td className="r">{days ?? "–"}</td></tr></tfoot>}>
          {rows.map((r) => <tr key={r.category}><td className="b">{r.category}</td><td className="r">{q(r.onHand, r)}</td><td className="r">{rupee(r.value)}</td><td className="r">{q(r.sold30, r)}</td><td className="r">{r.days ?? "–"}</td></tr>)}
        </Tbl>
      )}
    </>
  );
}
