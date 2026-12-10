"use client";
import { useState } from "react";
import { Btn, Card, Kpi, PageHead, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, dmy, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

export default function Gstr3b() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth());
  const { data: g, error } = useLoad(() => gst.gstr3b(s.team.id, month), [s.team.id, month]);
  const head = (first: string) => [{ label: first }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }];
  const csv = () => g && exportRows(`GSTR3B-${month}.csv`, ["Section", "Taxable value", "IGST", "CGST", "SGST"], [["3.1 Outward supplies", g.outward.taxable, g.outward.igst, g.outward.cgst, g.outward.sgst], ["4 Input tax credit", g.itc.taxable, g.itc.igst, g.itc.cgst, g.itc.sgst], ["6.1 Tax to pay", "", g.payable.igst, g.payable.cgst, g.payable.sgst]]);
  const itcTotal = g ? g.itc.igst + g.itc.cgst + g.itc.sgst : 0;
  return (
    <>
      <PageHead title="GSTR-3B" sub={`Monthly summary for ${monthName(month)}.${g ? ` Due ${dmy(g.due)}.` : ""}`}>
        <MonthPick value={month} onChange={setMonth} />
        <Btn kind="secondary" icon="download" onClick={csv} disabled={!g}>Download CSV</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()} disabled={!g}>Print</Btn>
        <Btn icon="check" disabled title="Filing on the GST portal needs a GSP provider, which is not connected">Mark as filed</Btn>
      </PageHead>
      <Err>{error}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Outward taxable value" value={rs(g?.outward.taxable ?? 0)} note="sales less credit notes" testId="g3-out" />
        <Kpi tone="blue" label="Input tax credit" value={rs(itcTotal)} note="purchase bills less debit notes" testId="g3-itc" />
        <Kpi tone="orange" label="Tax to pay" value={rs(g?.payable.total ?? 0)} note="after input credit" testId="g3-pay" />
      </div>
      <Card title="3.1 Outward supplies" sub="Taxable sales in the GST book. The CH book is not included.">
        <Tbl min={640} head={head("Nature of supply")}><tr><td className="b">Taxable outward supplies</td><td className="r">{rs(g?.outward.taxable ?? 0)}</td><td className="r">{rs(g?.outward.igst ?? 0)}</td><td className="r">{rs(g?.outward.cgst ?? 0)}</td><td className="r">{rs(g?.outward.sgst ?? 0)}</td></tr></Tbl>
      </Card>
      <Card title="4. Eligible input tax credit" sub="From vendor bills in the GST book.">
        <Tbl min={640} head={head("Details")}><tr><td className="b">Inward supplies, all other ITC</td><td className="r">{rs(g?.itc.taxable ?? 0)}</td><td className="r">{rs(g?.itc.igst ?? 0)}</td><td className="r">{rs(g?.itc.cgst ?? 0)}</td><td className="r">{rs(g?.itc.sgst ?? 0)}</td></tr></Tbl>
      </Card>
      <Card title="6.1 Payment of tax" sub="Tax on sales less input credit, per head. Cross-head set-off is done on the portal.">
        <Tbl min={640} head={head("Tax head")}><tr><td className="b">Tax payable</td><td className="r">{rs(g?.payable.total ?? 0)}</td><td className="r">{rs(g?.payable.igst ?? 0)}</td><td className="r">{rs(g?.payable.cgst ?? 0)}</td><td className="r">{rs(g?.payable.sgst ?? 0)}</td></tr></Tbl>
      </Card>
    </>
  );
}
