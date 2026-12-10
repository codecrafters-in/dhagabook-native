"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Btn, Card, Empty, Kpi, PageHead, TabsBar, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, dmy, downloadJson, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

const mask = (g: string) => (g ? `${g.slice(0, 2)} •••••••••• ${g.slice(-3)}` : "No GSTIN");
type Tab = "b2b" | "b2c" | "cn" | "hsn" | "docs";

export default function Gstr1() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [tab, setTab] = useState<Tab>("b2b"), [err, setErr] = useState<string>();
  const { data: g, error } = useLoad(() => gst.gstr1(s.team.id, month), [s.team.id, month]);
  const picked = useRef(false);
  // Open on the first tab that has something in it, unless the user already chose one.
  useEffect(() => { if (g && !picked.current) setTab(g.b2b.length ? "b2b" : g.b2c.length ? "b2c" : g.creditNotes.length ? "cn" : "b2b"); }, [g]);
  const json = async () => { try { downloadJson(`GSTR1-${month}.json`, await gst.gstr1Json(s.team.id, month)); } catch (e) { setErr(errMsg(e)); } };
  const csv = () => {
    if (!g) return;
    exportRows(`GSTR1-${month}.csv`, ["Section", "Invoice / GSTIN", "Date", "Party", "Place", "Taxable value", "IGST", "CGST", "SGST", "Total"], [
      ...g.invoices.map((i) => [i.gstin ? "B2B" : "B2C", i.number, i.date, i.party, i.place, i.taxable, i.igst, i.cgst, i.sgst, i.total]),
      ...g.creditNotes.map((n) => ["Credit note", n.number, n.date, n.party, "", n.taxable, n.igst, n.cgst, n.sgst, n.total]),
    ]);
  };
  const t = (rows: { taxable: number; igst: number; cgst: number; sgst: number; invoices?: number }[]) => ({ n: rows.reduce((a, r) => a + (r.invoices ?? 0), 0), taxable: rows.reduce((a, r) => a + r.taxable, 0), igst: rows.reduce((a, r) => a + r.igst, 0), cgst: rows.reduce((a, r) => a + r.cgst, 0), sgst: rows.reduce((a, r) => a + r.sgst, 0) });
  const foot = (x: ReturnType<typeof t>, label = "Total", inv = true) => <tfoot><tr><td>{label}</td>{inv && <td className="r">{x.n}</td>}<td className="r">{rs(x.taxable)}</td><td className="r">{rs(x.igst)}</td><td className="r">{rs(x.cgst)}</td><td className="r">{rs(x.sgst)}</td></tr></tfoot>;
  const hdr = (first: string) => [{ label: first }, { label: "Invoices", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }];
  return (
    <>
      <PageHead title="GSTR-1" sub={`Outward supplies (your sales) for ${monthName(month)}.${g ? ` Due ${dmy(g.due)}.` : ""}`}>
        <MonthPick value={month} onChange={setMonth} />
        <Btn kind="secondary" icon="download" onClick={() => void json()} disabled={!g}>Download JSON</Btn>
        <Btn kind="secondary" icon="download" onClick={csv} disabled={!g}>Download Excel</Btn>
        <Btn icon="check" disabled title="Filing on the GST portal needs a GSP provider, which is not connected">Mark as filed</Btn>
        <span className="hint" style={{ flexBasis: "100%" }}>Filing from here needs a GST provider connection, which is not set up. Download the JSON and upload it on the GST portal.</span>
      </PageHead>
      <Err>{error ?? err}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Taxable value" value={rs(g?.taxable ?? 0)} note={`${g?.invoiceCount ?? 0} invoices`} testId="g1-taxable" />
        <Kpi tone="blue" label="Tax" value={rs(g?.tax ?? 0)} note={`IGST ${rs(g?.igst ?? 0)} · CGST/SGST ${rs((g?.cgst ?? 0) + (g?.sgst ?? 0))}`} testId="g1-tax" />
        <Kpi tone="orange" label="To fix" value={g?.issues.length ?? 0} note="before filing" />
      </div>
      {g && g.issues.length > 0 && (
        <Card title={`${g.issues.length} thing${g.issues.length === 1 ? "" : "s"} to fix`}>
          <div className="xt-fix">{g.issues.map((i) => (
            <div key={i.ref + i.title} className="attn orange"><span><b>{i.title}</b><small>{i.hint}</small></span><Link className="btn secondary" href={i.title.includes("HSN") ? "/app/products" : "/app/customers"}>Fix</Link></div>
          ))}</div>
        </Card>
      )}
      <TabsBar items={[{ id: "b2b", label: "B2B" }, { id: "b2c", label: "B2C" }, { id: "cn", label: "Credit notes" }, { id: "hsn", label: "HSN summary" }, { id: "docs", label: "Documents" }]} value={tab} onChange={(v) => { picked.current = true; setTab(v as Tab); }} />
      {g && tab === "b2b" && (g.b2b.length === 0 ? <Card><Empty>No B2B invoices in this month.</Empty></Card> : <Tbl min={720} head={hdr("Customer GSTIN")} foot={foot(t(g.b2b))}>
        {g.b2b.map((r) => <tr key={r.gstin}><td className="b">{mask(r.gstin)} · {r.name}</td><td className="r">{r.invoices}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "b2c" && (g.b2c.length === 0 ? <Card><Empty>No B2C sales in this month.</Empty></Card> : <Tbl min={720} head={[{ label: "Place of supply · rate" }, ...hdr("").slice(1)]} foot={foot(t(g.b2c), "Total", true)}>
        {g.b2c.map((r) => <tr key={r.place + r.rate}><td className="b">{r.place} · {r.rate}%</td><td className="r">{r.invoices}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "cn" && (g.creditNotes.length === 0 ? <Card><Empty>No credit notes in this month.</Empty></Card> : <Tbl min={820} head={[{ label: "Credit note" }, { label: "Date" }, { label: "Customer" }, { label: "Against" }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}>
        {g.creditNotes.map((n) => <tr key={n.number}><td className="b">{n.number}</td><td>{dmy(n.date)}</td><td>{n.gstin ? `${mask(n.gstin)} · ` : ""}{n.party}</td><td>{n.against}</td><td className="r">{rs(n.taxable)}</td><td className="r">{rs(n.igst)}</td><td className="r">{rs(n.cgst)}</td><td className="r">{rs(n.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "hsn" && (g.hsn.length === 0 ? <Card><Empty>No items sold in this month.</Empty></Card> : <Tbl min={760} head={[{ label: "HSN" }, { label: "Description" }, { label: "Quantity", right: true }, { label: "Rate", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}>
        {g.hsn.map((h) => <tr key={h.hsn + h.rate}><td className="b">{h.hsn || "Missing"}</td><td>{h.description}</td><td className="r">{h.qty}</td><td className="r">{h.rate}%</td><td className="r">{rs(h.taxable)}</td><td className="r">{rs(h.igst)}</td><td className="r">{rs(h.cgst)}</td><td className="r">{rs(h.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "docs" && <Tbl min={560} head={[{ label: "Document type" }, { label: "From" }, { label: "To" }, { label: "Total", right: true }, { label: "Cancelled", right: true }]}>
        {g.documents.map((d) => <tr key={d.type}><td className="b">{d.type}</td><td>{d.from || "-"}</td><td>{d.to || "-"}</td><td className="r">{d.total}</td><td className="r">{d.cancelled}</td></tr>)}</Tbl>}
    </>
  );
}
