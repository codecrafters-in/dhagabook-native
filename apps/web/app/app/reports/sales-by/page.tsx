"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import type { SalesByRow } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { useReportPeriod } from "../../../components/report-period";
import { Empty, Kpi, PageHead, Sel, SkelRows, Tbl } from "../../../components/ds";
import { rs } from "../../../components/sales-bits";
import { useSession } from "../../session";
import { qtyText, unitShort } from "../../../lib/catalog";

const KINDS = {
  party: { title: "Sales by party", sub: "Who bought the most, before GST", col: "Customer", dim: "customer" },
  agent: { title: "Sales by agent", sub: "What each agent brought in, before GST", col: "Agent", dim: "agent" },
  vendor: { title: "Purchase by supplier", sub: "Who you bought from, before GST", col: "Supplier", dim: "" },
} as const;

/** The unit all the rows share, or "" when they are mixed (then the total carries none). */
const same = (rows: SalesByRow[]) => { const u = new Set(rows.map((r) => unitShort(r.unit, r.unitCode))); return u.size === 1 ? [...u][0]! : ""; };
function Inner() {
  const kind = (useSearchParams().get("kind") ?? "party") as keyof typeof KINDS;
  const k = KINDS[kind] ?? KINDS.party;
  const s = useSession();
  const period = useReportPeriod(), [book, setBook] = useState("gst");
  const [rows, setRows] = useState<SalesByRow[] | null>(null), [error, setError] = useState<string>();
  useEffect(() => {
    setRows(null); if (!period.ready) return; const [f, t] = period.range;
    const call = kind === "vendor" ? reports.purchaseByVendor(s.team.id, f, t, book) : reports.salesBy(s.team.id, k.dim, f, t, book);
    void call.then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the report."));
  }, [s.team.id, period.range[0], period.range[1], period.ready, book, kind, k.dim]);
  const total = rows?.reduce((a, r) => a + r.amount, 0) ?? 0;
  // "Direct (no agent)" is not an agent: it must not win Top agent or be counted as one.
  const real = kind === "agent" ? (rows ?? []).filter((r) => !r.label.startsWith("Direct")) : (rows ?? []);
  const top = real[0];
  return (
    <>
      <PageHead title={k.title} sub={k.sub} crumbs={[{ href: "/app/reports", label: "Reports" }, { label: k.title }]} more={[{ label: "Export to CSV", icon: "download", keep: true, onClick: () => rows && downloadCsv(`${kind}-report.csv`, [[k.col, "Qty", "Amount", "Share"], ...rows.map((r) => [r.label, r.qty, r.amount, `${total > 0 ? Math.round((r.amount / total) * 100) : 0}%`])]), disabled: !rows?.length }, { label: "Print", icon: "print", onClick: () => window.print(), keep: true }]} />
      <div className="pr-filters">
        {period.picker}
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {rows && rows.length > 0 && <div className="kpis">
        <Kpi tone="blue" label="Total" value={rs(total)} note="before GST" />
        <Kpi tone="green" label={`Top ${k.col.toLowerCase()}`} value={top ? top.label : "None"} note={top ? `${total > 0 ? Math.round((top.amount / total) * 100) : 0}% of the total` : "No agent sales in this period"} />
        <Kpi tone="orange" label={`${k.col}s`} value={real.length} note={kind === "agent" && real.length < rows.length ? "in this period, not counting direct sales" : "in this period"} />
      </div>}
      <Tbl min={420} head={[{ label: k.col }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Share", right: true }]}>
        {rows === null && !error ? <SkelRows cols={4} /> : rows?.length === 0 ? <tr><td colSpan={4}><Empty>Nothing in this period.</Empty></td></tr> : rows?.map((r) => (
          <tr key={r.label}><td>{r.label}</td><td className="r">{qtyText(r.qty, unitShort(r.unit, r.unitCode))}</td><td className="r">{rs(r.amount)}</td><td className="r"><span className="shr"><i style={{ width: `${total > 0 ? Math.max(2, Math.round((r.amount / total) * 100)) : 0}%` }} /><span>{total > 0 ? Math.round((r.amount / total) * 100) : 0}%</span></span></td></tr>))}
        {rows && rows.length > 0 && <tr><td><strong>Total</strong></td><td className="r"><strong>{qtyText(rows.reduce((a, r) => a + r.qty, 0), same(rows))}</strong></td><td className="r"><strong>{rs(total)}</strong></td><td className="r"><strong>{total > 0 ? "100%" : ""}</strong></td></tr>}
      </Tbl>
    </>
  );
}
export default function SalesByPage() { return <Suspense><Inner /></Suspense>; }
