"use client";
import { useEffect, useState } from "react";
import type { SalesByDesignColour } from "@dhagabook/shared";
import { ApiError, api, reports } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { Btn, Card, Empty, PageHead, Sel, Swatch, Tbl } from "../../../components/ds";
import { rupee } from "../../parties/_c/fmt";
import { useSession } from "../../session";
import { qtyText, unitShort } from "../../../lib/catalog";
import { isoLocal } from "../../../lib/dates";

const iso = (d: Date) => isoLocal(d);
function range(id: string): [string, string] {
  const n = new Date(), y = n.getUTCFullYear(), m = n.getUTCMonth(), D = (yy: number, mm: number, dd: number) => iso(new Date(Date.UTC(yy, mm, dd)));
  if (id === "today") return [iso(n), iso(n)];
  if (id === "week") return [D(y, m, n.getUTCDate() - 6), iso(n)];
  if (id === "last") return [D(y, m - 1, 1), D(y, m, 0)];
  if (id === "fy") return [D(m >= 3 ? y : y - 1, 3, 1), iso(n)];
  return [D(y, m, 1), iso(n)];
}

export default function ReportDesign() {
  const s = useSession();
  const [per, setPer] = useState("month"), [cat, setCat] = useState(""), [book, setBook] = useState("gst");
  const [cats, setCats] = useState<{ id: string; name: string }[]>([]), [rows, setRows] = useState<SalesByDesignColour[] | null>(null), [error, setError] = useState<string>();
  useEffect(() => { api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/categories`, { auth: true }).then(setCats, () => undefined); }, [s.team.id]);
  useEffect(() => { setRows(null); const [f, t] = range(per); reports.salesByDesignColour(s.team.id, f, t, book, cat || undefined).then((r) => { setRows(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")); }, [s.team.id, per, cat, book]);
  const label = (r: SalesByDesignColour) => (r.colour ? `${r.label}, ${r.colour}` : r.label);
  return (
    <>
      <PageHead title="Sales by design and color" sub="What sold, in quantity and rupees" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Sales by design and color" }]}>
        <Btn kind="secondary" icon="download" disabled={!rows?.length} onClick={() => rows && downloadCsv("sales-by-design-colour.csv", [["Design and color", "Qty", "Amount", "Share"], ...rows.map((r) => [label(r), r.qty, r.amount, `${r.share}%`])])}>Export</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        <Sel aria-label="Period" value={per} onChange={(e) => setPer(e.target.value)}><option value="month">This month</option><option value="today">Today</option><option value="week">Last 7 days</option><option value="last">Last month</option><option value="fy">This financial year</option></Sel>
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
