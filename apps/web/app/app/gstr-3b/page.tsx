"use client";
import Link from "next/link";
import { useState } from "react";
import type { Gstr3b } from "@dhagabook/shared";
import { Btn, Card, Kpi, PageHead, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, dmy, downloadJson, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

const z = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
const NIL = { label: "", inter: 0, intra: 0 };
export default function Gstr3bPage() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>();
  const { data: g, error } = useLoad(() => gst.gstr3b(s.team.id, month), [s.team.id, month]);
  const head = (first: string) => [{ label: first }, { label: "Taxable value", right: true }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }];
  const tax = (first: string) => [{ label: first }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }];
  const json = async () => { try { downloadJson(`GSTR3B-${month}.json`, await gst.gstr3bJson(s.team.id, month)); } catch (e) { setErr(errMsg(e)); } };
  // Everything below tolerates an older answer without the portal sections (it just shows zeros).
  const s31 = g?.s31 ?? { a: g?.outward ?? z, b: z, c: z, d: z, e: z }, s32 = g?.s32 ?? [];
  const zt = { igst: 0, cgst: 0, sgst: 0 }, s4 = g?.s4 ?? { available: [{ ref: "4A(5)", label: "All other ITC", ...(g?.itc ?? zt) }], reversed: [], net: { ref: "4C", label: "Net ITC available (A - B)", ...(g?.itc ?? zt) }, ineligible: [] };
  const s5 = g?.s5 ?? [], s61 = g?.s61 ?? { liability: g?.payable ?? zt, itcUsed: zt, cash: g?.payable ?? zt, carry: zt };
  const r31: [string, Gstr3b["outward"]][] = [["(a) Outward taxable supplies (other than zero rated, nil rated and exempted)", s31.a], ["(b) Outward taxable supplies (zero rated)", s31.b], ["(c) Other outward supplies (nil rated, exempted)", s31.c], ["(d) Inward supplies (liable to reverse charge)", s31.d], ["(e) Non-GST outward supplies", s31.e]];
  const itcRows = [...s4.available, ...s4.reversed, s4.net, ...s4.ineligible];
  const r61: [string, { igst: number; cgst: number; sgst: number }][] = [["Tax payable (outward supplies)", s61.liability], ["Paid through input credit (IGST, CGST, SGST credit used)", s61.itcUsed], ["Paid in cash", s61.cash], ["Input credit left to carry forward", s61.carry]];
  const csv = () => g && exportRows(`GSTR3B-${month}.csv`, ["Section", "Taxable value", "IGST", "CGST", "SGST"], [
    ...r31.map(([l, v]) => [`3.1 ${l}`, v.taxable, v.igst, v.cgst, v.sgst]),
    ...s32.map((r) => [`3.2 Unregistered, ${r.place}`, r.taxable, r.igst, 0, 0]),
    ...itcRows.map((r) => [`${r.ref} ${r.label}`, "", r.igst, r.cgst, r.sgst]),
    ...s5.map((r) => [`5 ${r.label}`, r.inter + r.intra, "", "", ""]),
    ...r61.map(([l, v]) => [`6.1 ${l}`, "", v.igst, v.cgst, v.sgst]),
  ]);
  const itcTotal = g ? g.itc.igst + g.itc.cgst + g.itc.sgst : 0;
  return (
    <>
      <PageHead title="GSTR-3B" sub={`Monthly summary for ${monthName(month)}.${g ? ` Due ${dmy(g.due)}.` : ""}`}>
        <MonthPick value={month} onChange={setMonth} />
        <Btn kind="secondary" icon="download" onClick={() => void json()} disabled={!g}>Download JSON</Btn>
        <Btn kind="secondary" icon="download" onClick={csv} disabled={!g}>Download CSV</Btn>
        <Btn kind="secondary" icon="print" onClick={() => window.print()} disabled={!g}>Print</Btn>
      </PageHead>
      <Err>{error ?? err}</Err>
      <div className="kpis">
        <Kpi tone="green" label="Outward taxable value" value={rs(g?.outward.taxable ?? 0)} note="sales less credit notes" testId="g3-out" />
        <Kpi tone="blue" label="Input tax credit" value={rs(itcTotal)} note={g && g.itcBlocked.bills > 0 ? `bills of vendors with a GSTIN, less debit notes. ${rs(g.itcBlocked.igst + g.itcBlocked.cgst + g.itcBlocked.sgst)} on ${g.itcBlocked.bills} bill${g.itcBlocked.bills === 1 ? "" : "s"} from vendors with no GSTIN is not eligible (${g.itcBlocked.numbers.slice(0, 3).join(", ")}${g.itcBlocked.numbers.length > 3 ? "..." : ""})` : "bills of vendors with a GSTIN, less debit notes"} testId="g3-itc" />
        <Kpi tone="orange" label="Tax to pay" value={rs(g?.payable.total ?? 0)} note="after input credit" testId="g3-pay" />
      </div>
      <Card title="3.1 Outward supplies and inward supplies liable to reverse charge" sub="Sales less credit notes in the GST book. The CH book is not included. A 0% line counts as nil rated.">
        <Tbl cards min={640} head={head("Nature of supply")}>{r31.map(([l, v], i) => <tr key={l}><td className="b">{l}</td><td className="r">{rs(v.taxable)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.igst)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.cgst)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.sgst)}</td></tr>)}</Tbl>
      </Card>
      <Card title="3.2 Supplies to unregistered buyers in other states" sub="By place of supply. Supplies to composition dealers and UIN holders are not tracked.">
        {s32.length === 0 ? <p className="hint">No inter-state supplies to unregistered buyers in this month.</p> : <Tbl cards min={480} head={[{ label: "Place of supply" }, { label: "Taxable value", right: true }, { label: "IGST", right: true }]}>{s32.map((r) => <tr key={r.code || r.place}><td className="b">{r.place}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td></tr>)}</Tbl>}
      </Card>
      <Card title="4. Eligible input tax credit" sub="From vendor bills in the GST book, less debit notes. Imports, ISD and reversals are not tracked and show as zero. Reverse charge comes from vendor bills marked so.">
        <p className="hint" style={{ margin: "0 0 8px" }}><Link href="/app/reports/register?side=purchase">See the vendor bills behind this credit</Link> · <Link href="/app/reports/gstr2b">Match with the GSTR-2B file from the portal</Link></p>
        <Tbl cards min={640} head={tax("Details")}>{itcRows.map((r) => <tr key={r.ref}><td className="b">{r.ref} {r.label}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>
      </Card>
      <Card title="5. Exempt, nil rated and non-GST inward supplies" sub="Not tracked, so these are zero.">
        <Tbl cards min={480} head={[{ label: "Nature of supply" }, { label: "Inter-state", right: true }, { label: "Intra-state", right: true }]}>{(s5.length ? s5 : [{ ...NIL, label: "From a supplier under composition scheme, exempt and nil rated supply" }, { ...NIL, label: "Non-GST supply" }]).map((r) => <tr key={r.label}><td className="b">{r.label}</td><td className="r">{rs(r.inter)}</td><td className="r">{rs(r.intra)}</td></tr>)}</Tbl>
      </Card>
      <Card title="6.1 Payment of tax" sub="Credit is set off IGST first, then CGST, then SGST; what is left is paid in cash. Interest and late fee are not calculated.">
        <Tbl cards min={640} head={tax("Tax head")}
          foot={<tfoot><tr><td>Tax to pay in cash</td><td className="r">{rs(s61.cash.igst)}</td><td className="r">{rs(s61.cash.cgst)}</td><td className="r">{rs(s61.cash.sgst)}</td></tr></tfoot>}>
          {r61.slice(0, 2).concat(r61.slice(3)).map(([l, v]) => <tr key={l}><td className="b">{l}</td><td className="r">{rs(v.igst)}</td><td className="r">{rs(v.cgst)}</td><td className="r">{rs(v.sgst)}</td></tr>)}
        </Tbl>
      </Card>
    </>
  );
}
