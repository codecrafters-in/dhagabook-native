"use client";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import type { Register } from "@dhagabook/shared";
import { GST_STATES, r2 } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { downloadCsv } from "../../../lib/csv";
import { Btn, Card, Kpi, PageHead, Sel, Tbl, ListSkel } from "../../../components/ds";
import { useReportPeriod } from "../../../components/report-period";
import { fmtDay, rs, rs2 } from "../../../components/sales-bits";
import { useSession } from "../../session";

const KIND: Record<string, string> = { invoice: "Invoice", credit_note: "Credit note", bill: "Bill", debit_note: "Debit note" };

/** Invoice by invoice (or bill by bill) with GSTIN, place of supply, taxable value and each tax head: what an accountant ties the returns to. */
function Inner() {
  const side = (useSearchParams().get("side") === "purchase" ? "purchase" : "sales") as "sales" | "purchase";
  const s = useSession();
  const period = useReportPeriod(), [book, setBook] = useState("gst");
  const [r, setR] = useState<Register | null>(null), [error, setError] = useState<string>();
  useEffect(() => {
    setR(null); if (!period.ready) return;
    const [f, t] = period.range;
    void reports.register(s.team.id, side, f, t, book).then((x) => { setR(x); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the register."));
  }, [s.team.id, side, period.range[0], period.range[1], period.ready, book]);
  const title = side === "sales" ? "Sales register" : "Purchase register";
  const st = (c: string) => (c ? (GST_STATES[c.slice(0, 2)] ?? c) : "");
  const csv = () => r && downloadCsv(`${side}-register-${r.from}-to-${r.to}.csv`, [
    ["Type", "Number", "Date", side === "sales" ? "Customer" : "Vendor", "GSTIN", "Place of supply", ...(side === "purchase" ? ["Vendor bill no"] : []), "Taxable value", "CGST", "SGST", "IGST", "Total"],
    ...r.rows.map((x) => [KIND[x.kind] ?? x.kind, x.number, x.date, x.party, x.gstin, st(x.place), ...(side === "purchase" ? [x.vendorBillNo] : []), x.taxable, x.cgst, x.sgst, x.igst, x.total]),
    ["", "", "", "Total", "", "", ...(side === "purchase" ? [""] : []), r.totals.taxable, r.totals.cgst, r.totals.sgst, r.totals.igst, r.totals.total],
  ]);
  return (
    <>
      <PageHead title={title} sub={side === "sales" ? "Every invoice less credit notes, with GST split" : "Every vendor bill less debit notes, with GST split"} crumbs={[{ href: "/app/reports", label: "Reports" }, { label: title }]}>
        <Btn kind="secondary" icon="download" disabled={!r?.rows.length} onClick={csv}>Download CSV</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        {period.picker}
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!r && !error && <ListSkel cols={[12,12,28,14,14,14]} />}
      {r && (
        <>
          <div className="kpis">
            <Kpi tone="blue" label="Taxable value" value={rs(r.totals.taxable)} note={`${r.rows.length} documents`} />
            <Kpi tone="orange" label="GST" value={rs(r2(r.totals.cgst + r.totals.sgst + r.totals.igst))} note={`CGST ${rs(r.totals.cgst)} · SGST ${rs(r.totals.sgst)} · IGST ${rs(r.totals.igst)}`} />
            <Kpi tone="green" label="Total" value={rs(r.totals.total)} note="credit and debit notes taken off" />
          </div>
          <Card>
            {r.rows.length === 0 ? <p className="empty">Nothing in this period.</p> : (
              <Tbl min={900} head={[{ label: "Date" }, { label: "Number" }, { label: side === "sales" ? "Customer" : "Vendor" }, { label: "GSTIN" }, { label: "Place" }, { label: "Taxable", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }, { label: "IGST", right: true }, { label: "Total", right: true }]}
                foot={<tfoot><tr><td colSpan={5}>Total</td><td className="r">{rs2(r.totals.taxable)}</td><td className="r">{rs2(r.totals.cgst)}</td><td className="r">{rs2(r.totals.sgst)}</td><td className="r">{rs2(r.totals.igst)}</td><td className="r">{rs2(r.totals.total)}</td></tr></tfoot>}>
                {r.rows.map((x) => (
                  <tr key={x.id}><td>{fmtDay(x.date)}</td><td className="b">{x.number}{x.kind.endsWith("note") ? " (note)" : ""}</td><td>{x.party}</td><td>{x.gstin || "-"}</td><td>{st(x.place) || "-"}</td>
                    <td className="r">{rs2(x.taxable)}</td><td className="r">{rs2(x.cgst)}</td><td className="r">{rs2(x.sgst)}</td><td className="r">{rs2(x.igst)}</td><td className="r">{rs2(x.total)}</td></tr>))}
              </Tbl>)}
          </Card>
        </>)}
    </>
  );
}
export default function RegisterPage() { return <Suspense><Inner /></Suspense>; }
