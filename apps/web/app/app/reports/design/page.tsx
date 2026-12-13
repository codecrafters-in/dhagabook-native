"use client";
import { useEffect, useState } from "react";
import type { SalesByDesignColour } from "@dhagabook/shared";
import { ApiError, api, reports } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { Btn, Card, Empty, PageHead, Sel, Swatch, Tbl } from "../../../components/ds";
import { rupee } from "../../parties/_c/fmt";
import { useSession } from "../../session";
import { qtyText, unitShort } from "../../../lib/catalog";
import { useReportPeriod } from "../../../components/report-period";

export default function ReportDesign() {
  const s = useSession();
  const period = useReportPeriod(), [cat, setCat] = useState(""), [book, setBook] = useState("gst");
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]), [rows, setRows] = useState<SalesByDesignColour[] | null>(null), [error, setError] = useState<string>();
  useEffect(() => { api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/categories`, { auth: true }).then(setCats, () => undefined); }, [s.team.id]);
  useEffect(() => { setRows(null); if (!period.ready) return; const [f, t] = period.range; reports.salesByDesignColour(s.team.id, f, t, book, cat || undefined).then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, period.range[0], period.range[1], period.ready, cat, book]);
  const label = (r: SalesByDesignColour) => (r.colour ? `${r.label}, ${r.colour}` : r.label);
  return (
    <>
      <PageHead title="Sales by design and color" sub="What sold, in quantity and rupees" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Sales by design and color" }]}>
        <Btn kind="secondary" icon="download" disabled={!rows?.length} onClick={() => rows && downloadCsv("sales-by-design-colour.csv", [["Design and color", "Qty", "Amount", "Share"], ...rows.map((r) => [label(r), r.qty, r.amount, `${r.share}%`])])}>Export</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        {period.picker}
        <Sel aria-label="All categories" value={cat} onChange={(e) => setCat(e.target.value)}><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
        <span className="pill grey">Group by design then color</span>
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!rows ? <Card><div className="skel" style={{ height: 140 }} aria-busy="true" /></Card> : rows.length === 0 ? <Card><Empty>No sales in this period.</Empty></Card> : (
        <Tbl min={560} head={[{ label: "Design and color" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Share", right: true }]}>
          {rows.map((r) => <tr key={r.designId + r.colour}><td><span className="cellp">{r.hex ? <Swatch hex={r.hex} size={20} /> : null}{label(r)}</span></td><td className="r">{qtyText(r.qty, unitShort(r.unit, r.unitCode))}</td><td className="r">{rupee(r.amount)}</td><td className="r">{r.share}%</td></tr>)}
        </Tbl>
      )}
    </>
  );
}
