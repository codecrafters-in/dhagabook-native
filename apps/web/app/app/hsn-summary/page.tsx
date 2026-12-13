"use client";
import { useState } from "react";
import { Btn, Card, Empty, Kpi, PageHead, Tbl, ListSkel } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

export default function HsnSummary() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth());
  const { data: h, error } = useLoad(() => gst.hsn(s.team.id, month), [s.team.id, month]);
  // Quantities of different units are never added together: one total per unit.
  const qtyTotal = (rows: NonNullable<typeof h>["rows"]) => [...rows.reduce((m, r) => m.set(r.uqc, (m.get(r.uqc) ?? 0) + r.qty), new Map<string, number>())].map(([u, q]) => `${Math.round(q * 1000) / 1000} ${u}`.trim()).join(" + ");
  const csv = () => h && exportRows(`HSN-${month}.csv`, ["HSN", "Description", "UQC", "Quantity", "Rate", "Taxable value", "IGST", "CGST", "SGST"], [...h.rows.map((r) => [r.hsn, r.description, r.uqc, r.qty, `${r.rate}%`, r.taxable, r.igst, r.cgst, r.sgst]), ["Total", "", "", qtyTotal(h.rows), "", h.totals.taxable, h.totals.igst, h.totals.cgst, h.totals.sgst]]);
  const missing = h?.rows.filter((r) => !r.hsn).length ?? 0;
  return (
    <>
      <PageHead title="HSN summary" sub={`Sales by HSN code for ${monthName(month)}`}>
        <MonthPick value={month} onChange={setMonth} />
        <Btn kind="secondary" icon="download" onClick={csv} disabled={!h}>Download CSV</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()} disabled={!h}>Print</Btn>
      </PageHead>
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Taxable value" value={rs(h?.totals.taxable ?? 0)} note={`${h?.rows.length ?? 0} HSN lines`} testId="hsn-taxable" />
        <Kpi tone="blue" label="Tax" value={rs((h?.totals.igst ?? 0) + (h?.totals.cgst ?? 0) + (h?.totals.sgst ?? 0))} note={`IGST ${rs(h?.totals.igst ?? 0)} · CGST/SGST ${rs((h?.totals.cgst ?? 0) + (h?.totals.sgst ?? 0))}`} />
        <Kpi tone="orange" label="Items with no HSN" value={missing} note="add before filing" />
      </div>
      {!h && !error && <ListSkel cols={[12,28,8,12,10,16,12]} />}
      {h && h.rows.length === 0 ? <Card><Empty>No items sold in this month.</Empty></Card> : h && (
        <Tbl cards min={760} head={[{ label: "HSN" }, { label: "Description" }, { label: "UQC" }, { label: "Quantity", right: true }, { label: "Rate", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}
          foot={<tfoot><tr><td>Total</td><td /><td /><td className="r">{qtyTotal(h.rows)}</td><td /><td className="r">{rs(h.totals.taxable)}</td><td className="r">{rs(h.totals.igst)}</td><td className="r">{rs(h.totals.cgst)}</td><td className="r">{rs(h.totals.sgst)}</td></tr></tfoot>}>
          {h.rows.map((r) => <tr key={r.hsn + r.rate + r.uqc}><td className="b">{r.hsn || "Missing"}</td><td>{r.description}</td><td>{r.uqc}</td><td className="r">{r.qty}</td><td className="r">{r.rate}%</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}
        </Tbl>
      )}
    </>
  );
}
