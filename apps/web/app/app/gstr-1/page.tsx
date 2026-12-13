"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { r2 } from "@dhagabook/shared";
import { Btn, Card, Empty, Kpi, PageHead, TabsBar, Tbl, ListSkel } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, dmy, downloadJson, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

const mask = (g: string) => g || "No GSTIN";
type Tab = "b2b" | "b2cl" | "b2c" | "cn" | "hsn" | "docs" | "adv";

export default function Gstr1() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [tab, setTab] = useState<Tab>("b2b"), [err, setErr] = useState<string>();
  const { data: g, error } = useLoad(() => gst.gstr1(s.team.id, month), [s.team.id, month]);
  const picked = useRef(false), [sheet, setSheet] = useState(false); // the filing sheet exists only while printing
  // Open on the first tab that has something in it, unless the user already chose one.
  useEffect(() => { if (g && !picked.current) setTab(g.b2b.length ? "b2b" : g.b2cl.length ? "b2cl" : g.b2c.length ? "b2c" : g.creditNotes.length ? "cn" : "b2b"); }, [g]);
  const json = async () => { try { downloadJson(`GSTR1-${month}.json`, await gst.gstr1Json(s.team.id, month)); } catch (e) { setErr(errMsg(e)); } };
  /** One file per section, laid out like the portal's own tables, so each opens cleanly in a spreadsheet or the offline tool. */
  const csv = () => {
    if (!g) return;
    const f = (n: string) => `GSTR1-${month}-${n}.csv`;
    const rt = (x: { igst: number; cgst: number; sgst: number }) => r2(x.igst + x.cgst + x.sgst);
    if (tab === "b2b") return exportRows(f("b2b"), ["GSTIN/UIN of recipient", "Receiver name", "Invoice number", "Invoice date", "Invoice value", "Place of supply", "Taxable value", "IGST", "CGST", "SGST"], g.invoices.filter((i) => i.gstin).map((i) => [i.gstin, i.party, i.number, dmy(i.date), i.total, i.place, i.taxable, i.igst, i.cgst, i.sgst]));
    if (tab === "b2cl") return exportRows(f("b2cl"), ["Invoice number", "Invoice date", "Customer", "Place of supply", "Taxable value", "IGST", "Invoice value"], g.b2cl.map((i) => [i.number, dmy(i.date), i.party, i.place, i.taxable, i.igst, i.total]));
    if (tab === "b2c") return exportRows(f("b2cs"), ["Type", "Place of supply", "Rate %", "Taxable value", "IGST", "CGST", "SGST"], g.b2c.map((r) => [r.head === "inter" ? "Inter-state" : "Intra-state", r.place, r.rate, r.taxable, r.igst, r.cgst, r.sgst]));
    if (tab === "cn") return exportRows(f("credit-notes"), ["Type", "GSTIN/UIN", "Party", "Note number", "Note date", "Against invoice", "Taxable value", "IGST", "CGST", "SGST", "Note value"], g.creditNotes.map((n) => [n.gstin ? "cdnr" : "cdnur", n.gstin, n.party, n.number, dmy(n.date), n.against, n.taxable, n.igst, n.cgst, n.sgst, n.total]));
    if (tab === "hsn") return exportRows(f("hsn"), ["HSN", "Description", "UQC", "Total quantity", "Rate %", "Taxable value", "IGST", "CGST", "SGST", "Total value"], g.hsn.map((h) => [h.hsn || "Missing", h.description, h.uqc ?? "", h.qty, h.rate, h.taxable, h.igst, h.cgst, h.sgst, r2(h.taxable + rt(h))]));
    if (tab === "adv") return exportRows(f("advances"), ["Receipt", "Date", "Customer", "Amount not set against a bill"], (g.advances ?? []).map((a) => [a.number, dmy(a.date), a.party, a.amount]));
    exportRows(f("documents"), ["Document type", "From", "To", "Total", "Cancelled", "Net issued"], g.documents.map((d) => [d.type, d.from, d.to, d.total, d.cancelled, d.total - d.cancelled]));
  };
  const t = (rows: { taxable: number; igst: number; cgst: number; sgst: number; invoices?: number }[]) => ({ n: rows.reduce((a, r) => a + (r.invoices ?? 0), 0), taxable: rows.reduce((a, r) => a + r.taxable, 0), igst: rows.reduce((a, r) => a + r.igst, 0), cgst: rows.reduce((a, r) => a + r.cgst, 0), sgst: rows.reduce((a, r) => a + r.sgst, 0) });
  const foot = (x: ReturnType<typeof t>, label = "Total", inv = true) => <tfoot><tr><td>{label}</td>{inv && <td className="r">{x.n}</td>}<td className="r">{rs(x.taxable)}</td><td className="r">{rs(x.igst)}</td><td className="r">{rs(x.cgst)}</td><td className="r">{rs(x.sgst)}</td></tr></tfoot>;
  const hdr = (first: string) => [{ label: first }, { label: "Invoices", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }];
  return (
    <>
      <PageHead title="GSTR-1" sub={`Outward supplies (your sales) for ${monthName(month)}.${g ? ` Due ${dmy(g.due)}` : ""}`}>
        <MonthPick value={month} onChange={setMonth} />
        <details style={{ position: "relative" }}><summary className="btn secondary" style={{ listStyle: "none", cursor: "pointer" }}>Download</summary>
          <div style={{ position: "absolute", right: 0, zIndex: 20, display: "grid", gap: 6, padding: 8, background: "#fff", border: "1px solid var(--line, #e5e7eb)", borderRadius: 12, minWidth: 220 }}>
            <Btn kind="secondary" icon="download" onClick={() => void json()} disabled={!g}>JSON for the portal</Btn>
            <Btn kind="secondary" icon="download" onClick={csv} disabled={!g}>This section (CSV)</Btn>
            <Btn kind="secondary" icon="print" onClick={() => { setSheet(true); setTimeout(() => { window.print(); setSheet(false); }, 150); }} disabled={!g}>Print filing sheet</Btn>
          </div></details>
        <span className="hint" style={{ flexBasis: "100%" }}>Filing from here needs a GST provider connection, which is not set up. Download the JSON and upload it on the GST portal.</span>
      </PageHead>
      <Err>{error ?? err}</Err>
      <div className="kpis fs-hide">
        <Kpi tone="green" label="Invoices, before credit notes" value={rs(g?.taxable ?? 0)} note={`${g?.invoiceCount ?? 0} invoices · after credit notes ${rs(r2((g?.taxable ?? 0) - (g?.creditNotes ?? []).reduce((a, n) => a + n.taxable, 0)))} (same as GSTR-3B)`} testId="g1-taxable" />
        <Kpi tone="blue" label="Tax, before credit notes" value={rs(g?.tax ?? 0)} note={`IGST ${rs(g?.igst ?? 0)} · CGST/SGST ${rs((g?.cgst ?? 0) + (g?.sgst ?? 0))} · after credit notes ${rs(r2((g?.tax ?? 0) - (g?.creditNotes ?? []).reduce((a, n) => a + n.igst + n.cgst + n.sgst, 0)))}`} testId="g1-tax" />
        <Kpi tone="orange" label="To fix" value={g?.issues.length ?? 0} note="before filing" />
      </div>
      {g && g.issues.length > 0 && (
        <Card className="fs-hide" title={`${g.issues.length} thing${g.issues.length === 1 ? "" : "s"} to fix`}>
          <div className="xt-fix">{g.issues.map((i) => (
            <div key={i.ref + i.title} className="attn orange"><span><b>{i.title}</b><small>{i.hint}</small></span><Link className="btn secondary" href={i.href ?? (i.title.includes("HSN") ? "/app/products" : "/app/customers")}>Fix</Link></div>
          ))}</div>
        </Card>
      )}
      <div className="fs-hide"><TabsBar items={[{ id: "b2b", label: "B2B" }, { id: "b2cl", label: "B2C large" }, { id: "b2c", label: "B2C" }, { id: "cn", label: "Credit notes" }, { id: "hsn", label: "HSN summary" }, { id: "docs", label: "Documents" }, { id: "adv", label: `Advances${g?.advances?.length ? ` (${g.advances.length})` : ""}` }]} value={tab} onChange={(v) => { picked.current = true; setTab(v as Tab); }} /></div>
      <div className="fs-hide">
      {!g && !error && <ListSkel cols={[18,12,16,14,14,14,14]} />}
      {g && tab === "b2b" && (g.b2b.length === 0 ? <Card><Empty>No B2B invoices in this month.</Empty></Card> : <Tbl cards min={720} head={hdr("Customer GSTIN")} foot={foot(t(g.b2b))}>
        {g.b2b.map((r) => <tr key={r.gstin}><td className="b">{mask(r.gstin)} · {r.name}</td><td className="r">{r.invoices}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "b2cl" && (g.b2cl.length === 0 ? <Card><Empty>No large B2C invoices in this month. A sale to someone without a GSTIN, to another state, above ₹2,50,000 is listed here one by one.</Empty></Card> : <><p className="hint">Sales to someone without a GSTIN, to another state, above ₹2,50,000 move here by themselves and are filed invoice by invoice.</p><Tbl cards min={720} head={[{ label: "Invoice" }, { label: "Date" }, { label: "Customer" }, { label: "Place of supply" }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "Invoice value", right: true }]}>
        {g.b2cl.map((r) => <tr key={r.number}><td className="b">{r.number}</td><td>{dmy(r.date)}</td><td>{r.party}</td><td>{r.place}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.total)}</td></tr>)}</Tbl></>)}
      {g && tab === "b2c" && (g.b2c.length === 0 ? <Card><Empty>No B2C sales in this month.</Empty></Card> : <Tbl cards min={720} head={[{ label: "Place of supply · rate · tax" }, ...hdr("").slice(1)]} foot={foot({ ...t(g.b2c), n: g.b2cInvoices ?? t(g.b2c).n }, "Total", true)}>
        {g.b2c.map((r) => <tr key={r.place + r.rate + r.head}><td className="b">{r.place} · {r.rate}% · {r.head === "inter" ? "IGST" : "CGST + SGST"}</td><td className="r">{r.invoices}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "cn" && (g.creditNotes.length === 0 ? <Card><Empty>No credit notes in this month.</Empty></Card> : <Tbl cards min={820} head={[{ label: "Credit note" }, { label: "Date" }, { label: "Customer" }, { label: "Against" }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}>
        {g.creditNotes.map((n) => <tr key={n.number}><td className="b">{n.number}</td><td>{dmy(n.date)}</td><td>{n.gstin ? `${mask(n.gstin)} · ` : ""}{n.party}</td><td>{n.against}</td><td className="r">{rs(n.taxable)}</td><td className="r">{rs(n.igst)}</td><td className="r">{rs(n.cgst)}</td><td className="r">{rs(n.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "hsn" && (g.hsn.length === 0 ? <Card><Empty>No items sold in this month.</Empty></Card> : <Tbl cards min={760} head={[{ label: "HSN" }, { label: "Description" }, { label: "UQC" }, { label: "Quantity", right: true }, { label: "Rate", right: true }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }]}>
        {g.hsn.map((h) => <tr key={h.hsn + h.rate + h.uqc}><td className="b">{h.hsn || "Missing"}</td><td>{h.description}</td><td>{h.uqc}</td><td className="r">{h.qty}</td><td className="r">{h.rate}%</td><td className="r">{rs(h.taxable)}</td><td className="r">{rs(h.igst)}</td><td className="r">{rs(h.cgst)}</td><td className="r">{rs(h.sgst)}</td></tr>)}</Tbl>)}
      {g && tab === "adv" && ((g.advances ?? []).length === 0 ? <Card><Empty>No advances this month: every receipt was set against an invoice.</Empty></Card> : <Card title="Advances received, not yet set against an invoice" sub="Report these in Table 11 for services; for goods tax is due when the invoice is made."><Tbl cards min={480} head={[{ label: "Receipt" }, { label: "Date" }, { label: "Customer" }, { label: "Amount not set against a bill", right: true }]}>
        {(g.advances ?? []).map((a) => <tr key={a.number}><td className="b">{a.number}</td><td>{dmy(a.date)}</td><td>{a.party}</td><td className="r">{rs(a.amount)}</td></tr>)}</Tbl></Card>)}
      {g && tab === "docs" && <Tbl min={560} head={[{ label: "Document type" }, { label: "From" }, { label: "To" }, { label: "Total", right: true }, { label: "Cancelled", right: true }]}>
        {g.documents.map((d) => <tr key={d.type + d.series}><td className="b">{d.type}</td><td>{d.from || "-"}</td><td>{d.to || "-"}</td><td className="r">{d.total}</td><td className="r">{d.cancelled}</td></tr>)}</Tbl>}
      </div>
      {g && sheet && (
        <div className="fs-only">
          <h2>GSTR-1 filing sheet · {monthName(month)}</h2>
          <p>{s.team.name} · Due {dmy(g.due)} · Taxable {rs(g.taxable)} · Tax {rs(g.tax)}</p>
          <h3>4. B2B invoices</h3>
          <table className="tb"><thead><tr><th>Customer GSTIN</th><th>Customer</th><th>Invoice</th><th>Date</th><th>Place of supply</th><th className="r">Taxable</th><th className="r">IGST</th><th className="r">CGST</th><th className="r">SGST</th><th className="r">Invoice value</th></tr></thead>
            <tbody>{g.invoices.filter((i) => i.gstin).map((i) => <tr key={i.number}><td>{i.gstin}</td><td>{i.party}</td><td>{i.number}</td><td>{dmy(i.date)}</td><td>{i.place}</td><td className="r">{rs(i.taxable)}</td><td className="r">{rs(i.igst)}</td><td className="r">{rs(i.cgst)}</td><td className="r">{rs(i.sgst)}</td><td className="r">{rs(i.total)}</td></tr>)}</tbody></table>
          <h3>7. B2C (small) by place of supply and rate</h3>
          <table className="tb"><thead><tr><th>Place of supply</th><th className="r">Rate</th><th className="r">Taxable</th><th className="r">IGST</th><th className="r">CGST</th><th className="r">SGST</th></tr></thead>
            <tbody>{g.b2c.map((r) => <tr key={r.place + r.rate + r.head}><td>{r.place}{r.head === "inter" ? " (IGST)" : ""}</td><td className="r">{r.rate}%</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</tbody></table>
          <h3>9B. Credit notes</h3>
          <table className="tb"><thead><tr><th>Note</th><th>Date</th><th>Against</th><th>Customer GSTIN</th><th className="r">Taxable</th><th className="r">IGST</th><th className="r">CGST</th><th className="r">SGST</th></tr></thead>
            <tbody>{g.creditNotes.map((n) => <tr key={n.number}><td>{n.number}</td><td>{dmy(n.date)}</td><td>{n.against}</td><td>{n.gstin || "Unregistered"}</td><td className="r">{rs(n.taxable)}</td><td className="r">{rs(n.igst)}</td><td className="r">{rs(n.cgst)}</td><td className="r">{rs(n.sgst)}</td></tr>)}</tbody></table>
          <h3>12. HSN summary</h3>
          <table className="tb"><thead><tr><th>HSN</th><th>Description</th><th>UQC</th><th className="r">Qty</th><th className="r">Rate</th><th className="r">Taxable</th><th className="r">IGST</th><th className="r">CGST</th><th className="r">SGST</th></tr></thead>
            <tbody>{g.hsn.map((h) => <tr key={h.hsn + h.rate + h.uqc}><td>{h.hsn || "Missing"}</td><td>{h.description}</td><td>{h.uqc}</td><td className="r">{h.qty}</td><td className="r">{h.rate}%</td><td className="r">{rs(h.taxable)}</td><td className="r">{rs(h.igst)}</td><td className="r">{rs(h.cgst)}</td><td className="r">{rs(h.sgst)}</td></tr>)}</tbody></table>
          <h3>13. Documents issued</h3>
          <table className="tb"><thead><tr><th>Type</th><th>From</th><th>To</th><th className="r">Total</th><th className="r">Cancelled</th></tr></thead>
            <tbody>{g.documents.map((d) => <tr key={d.type + d.series}><td>{d.type}</td><td>{d.from || "-"}</td><td>{d.to || "-"}</td><td className="r">{d.total}</td><td className="r">{d.cancelled}</td></tr>)}</tbody></table>
        </div>
      )}
    </>
  );
}
