"use client";
import { useState } from "react";
import { parseGstr2b, type Gstr2bResult } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { useReportPeriod } from "../../../components/report-period";
import { Btn, Card, Empty, PageHead, Sel, Tbl } from "../../../components/ds";
import { rs } from "../../../components/sales-bits";
import { useSession } from "../../session";

const tax = (r: { cgst: number; sgst: number; igst: number }) => r.cgst + r.sgst + r.igst;

export default function Gstr2bPage() {
  const s = useSession();
  const period = useReportPeriod(), [book, setBook] = useState("gst");
  const [res, setRes] = useState<Gstr2bResult | null>(null), [error, setError] = useState<string>(), [busy, setBusy] = useState(false), [tab, setTab] = useState<"mismatch" | "missingInBooks" | "missingOnPortal" | "matched">("mismatch");
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0]; e.target.value = ""; if (!f || !period.ready) return;
    const rows = parseGstr2b(await f.text());
    if (!rows) return setError("This file is not a GSTR-2B download. Use the JSON from the GST portal, or a CSV with: GSTIN, invoice number, date, taxable value, CGST, SGST, IGST.");
    setBusy(true); setError(undefined);
    const [from, to] = period.range;
    try { setRes(await reports.gstr2b(s.team.id, { from, to, book, rows })); } catch (x) { setError(x instanceof ApiError ? x.message : "Could not compare."); } finally { setBusy(false); }
  }
  const tabs = res ? ([["mismatch", `Different (${res.mismatch.length})`], ["missingInBooks", `On portal, not in your bills (${res.missingInBooks.length})`], ["missingOnPortal", `In your bills, not on portal (${res.missingOnPortal.length})`], ["matched", `Matched (${res.matched.length})`]] as const) : [];
  return (
    <>
      <PageHead title="GST input credit check" sub="Match the supplier invoices on the GST portal (GSTR-2B) with your vendor bills" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "GSTR-2B check" }]} />
      <div className="pr-filters">
        {period.picker}
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
        <label className="btn" style={{ display: "inline-block" }}>{busy ? "Comparing…" : "Upload GSTR-2B file"}<input type="file" accept=".json,.csv,application/json,text/csv" hidden disabled={busy} onChange={(e) => void pick(e)} /></label>
      </div>
      <p className="hint">Download GSTR-2B (JSON) from the GST portal for the month, pick the same dates above, and upload it. Vendor bills are matched on the supplier GSTIN and the supplier's invoice number.</p>
      {error && <p className="err" role="alert">{error}</p>}
      {res && (
        <>
          <Card title="Summary"><div className="sl-rows">
            <div className="tr"><span>Credit you can claim (matched)</span><strong>{rs(res.claimable)}</strong></div>
            <div className="tr"><span>Credit at risk (supplier has not filed)</span><strong>{rs(res.atRisk)}</strong></div></div></Card>
          <div className="hist-tabs" role="group" aria-label="Result">{tabs.map(([k, l]) => <Btn key={k} kind={tab === k ? "primary" : "secondary"} onClick={() => setTab(k)}>{l}</Btn>)}</div>
          {tab === "mismatch" && (res.mismatch.length === 0 ? <Empty>Nothing differs.</Empty> : <Tbl cards min={640} head={[{ label: "Supplier" }, { label: "Invoice" }, { label: "Tax on portal", right: true }, { label: "Tax in your bill", right: true }, { label: "Difference", right: true }]}>
            {res.mismatch.map((m, i) => <tr key={i}><td>{m.bill.party}</td><td className="b">{m.portal.invoiceNo}</td><td className="r">{rs(tax(m.portal))}</td><td className="r">{rs(tax(m.bill))}</td><td className="r">{rs(m.diff)}</td></tr>)}</Tbl>)}
          {tab === "missingInBooks" && (res.missingInBooks.length === 0 ? <Empty>Every portal invoice is in your bills.</Empty> : <Tbl cards min={520} head={[{ label: "GSTIN" }, { label: "Invoice" }, { label: "Date" }, { label: "Tax", right: true }]}>
            {res.missingInBooks.map((m, i) => <tr key={i}><td>{m.gstin}</td><td className="b">{m.invoiceNo}</td><td>{m.date}</td><td className="r">{rs(tax(m))}</td></tr>)}</Tbl>)}
          {tab === "missingOnPortal" && (res.missingOnPortal.length === 0 ? <Empty>Every bill is on the portal.</Empty> : <Tbl cards min={520} head={[{ label: "Supplier" }, { label: "Bill" }, { label: "Date" }, { label: "Tax", right: true }]}>
            {res.missingOnPortal.map((b) => <tr key={b.id}><td>{b.party}</td><td className="b">{b.vendorBillNo || b.number}</td><td>{b.date}</td><td className="r">{rs(tax(b))}</td></tr>)}</Tbl>)}
          {tab === "matched" && (res.matched.length === 0 ? <Empty>Nothing matched yet.</Empty> : <Tbl cards min={520} head={[{ label: "Supplier" }, { label: "Invoice" }, { label: "Tax", right: true }]}>
            {res.matched.map((m, i) => <tr key={i}><td>{m.bill.party}</td><td className="b">{m.portal.invoiceNo}</td><td className="r">{rs(tax(m.portal))}</td></tr>)}</Tbl>)}
        </>
      )}
    </>
  );
}
