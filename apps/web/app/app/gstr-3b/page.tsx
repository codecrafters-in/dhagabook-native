"use client";
import Link from "next/link";
import { useState } from "react";
import type { Gstr3b } from "@dhagabook/shared";
import { Btn, Card, Input, Kpi, PageHead, Sel, Tbl } from "../../components/ds";
import { gst } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, dmy, downloadJson, errMsg, exportRows, monthName, rs, thisMonth, useLoad } from "../_ext/ui";

const z = { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
const REV_RULE: Record<string, string> = { "17_5": "Section 17(5), blocked credit (4B(1))", "42": "Rule 42, inputs for exempt supply (4B(1))", "43": "Rule 43, capital goods for exempt supply (4B(1))", other: "Other reversal (4B(2))" };
const NIL = { label: "", inter: 0, intra: 0 };
export default function Gstr3bPage() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>();
  const { data: g, error, reload } = useLoad(() => gst.gstr3b(s.team.id, month), [s.team.id, month]);
  const [rv, setRv] = useState({ revDate: "", rule: "42", reason: "", igst: "", cgst: "", sgst: "" }), [rvErr, setRvErr] = useState<string>(), [rvBusy, setRvBusy] = useState(false);
  const addRev = async () => {
    const amt = (x: string) => Math.max(0, Number(x) || 0);
    setRvBusy(true); setRvErr(undefined);
    try { await gst.addItcReversal(s.team.id, { revDate: rv.revDate || `${month}-01`, rule: rv.rule, reason: rv.reason, igst: amt(rv.igst), cgst: amt(rv.cgst), sgst: amt(rv.sgst) }); setRv({ ...rv, reason: "", igst: "", cgst: "", sgst: "" }); await reload(); }
    catch (e) { setRvErr(errMsg(e)); } finally { setRvBusy(false); }
  };
  const delRev = async (id: string) => { setRvErr(undefined); try { await gst.deleteItcReversal(s.team.id, id); await reload(); } catch (e) { setRvErr(errMsg(e)); } };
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
        <Kpi tone="blue" label="Input tax credit" value={rs(itcTotal)} note={g && g.itcBlocked.bills > 0 ? `bills of suppliers with a GSTIN, less debit notes. ${rs(g.itcBlocked.igst + g.itcBlocked.cgst + g.itcBlocked.sgst)} on ${g.itcBlocked.bills} bill${g.itcBlocked.bills === 1 ? "" : "s"} from suppliers with no GSTIN is not eligible (${g.itcBlocked.numbers.slice(0, 3).join(", ")}${g.itcBlocked.numbers.length > 3 ? "..." : ""})` : "bills of suppliers with a GSTIN, less debit notes"} testId="g3-itc" />
        <Kpi tone="orange" label="Tax to pay" value={rs(g?.payable.total ?? 0)} note="after input credit" testId="g3-pay" />
      </div>
      <Card title="3.1 Outward supplies and inward supplies liable to reverse charge" sub={`Sales less credit notes.${s.team.ch ? " The CH book is not included." : ""} A 0% line counts as nil rated.`}>
        <Tbl cards min={640} head={head("Nature of supply")}>{r31.map(([l, v], i) => <tr key={l}><td className="b">{l}</td><td className="r">{rs(v.taxable)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.igst)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.cgst)}</td><td className="r">{i === 2 || i === 4 ? "–" : rs(v.sgst)}</td></tr>)}</Tbl>
      </Card>
      <Card title="3.2 Supplies to unregistered buyers in other states" sub="By place of supply. Supplies to composition dealers and UIN holders are not tracked.">
        {s32.length === 0 ? <p className="hint">No inter-state supplies to unregistered buyers in this month.</p> : <Tbl cards min={480} head={[{ label: "Place of supply" }, { label: "Taxable value", right: true }, { label: "IGST", right: true }]}>{s32.map((r) => <tr key={r.code || r.place}><td className="b">{r.place}</td><td className="r">{rs(r.taxable)}</td><td className="r">{rs(r.igst)}</td></tr>)}</Tbl>}
      </Card>
      <Card title="4. Eligible input tax credit" sub="From purchase bills in the GST book, less debit notes and reversals below. Imports and ISD are not tracked and show as zero. Reverse charge comes from purchase bills marked so.">
        <p className="hint" style={{ margin: "0 0 8px" }}><Link href="/app/reports/register?side=purchase">See the purchase bills behind this credit</Link> · <Link href="/app/reports/gstr2b">Match with the GSTR-2B file from the portal</Link></p>
        <Tbl cards min={640} head={tax("Details")}>{itcRows.map((r) => <tr key={r.ref}><td className="b">{r.ref} {r.label}</td><td className="r">{rs(r.igst)}</td><td className="r">{rs(r.cgst)}</td><td className="r">{rs(r.sgst)}</td></tr>)}</Tbl>
      </Card>
      <Card title="ITC reversed this month (4B)" sub="Rule 42 and 43 reversals and section 17(5) blocked credit. The reversed credit is added to cash tax in 6.1.">
        {(g?.reversals ?? []).length > 0 && <Tbl cards min={560} head={[{ label: "Date" }, { label: "Rule" }, { label: "Reason" }, { label: "IGST", right: true }, { label: "CGST", right: true }, { label: "SGST", right: true }, { label: "" }]}>
          {(g?.reversals ?? []).map((x) => <tr key={x.id}><td>{dmy(x.revDate)}</td><td>{REV_RULE[x.rule]}</td><td>{x.reason}</td><td className="r">{rs(x.igst)}</td><td className="r">{rs(x.cgst)}</td><td className="r">{rs(x.sgst)}</td><td><Btn kind="ghost" className="sm" onClick={() => void delRev(x.id)}>Remove</Btn></td></tr>)}
        </Tbl>}
        {s.can("reports", "edit") && <div className="stack" style={{ gap: 8, marginTop: 12 }}>
          <div className="grid" style={{ gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(150px,1fr))" }}>
            <Input label="Date" type="date" value={rv.revDate} min={`${month}-01`} max={`${month}-31`} onChange={(e) => setRv({ ...rv, revDate: e.target.value })} />
            <Sel label="Reason" value={rv.rule} onChange={(e) => setRv({ ...rv, rule: e.target.value })}>{Object.entries(REV_RULE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Sel>
            <Input label="Note" maxLength={200} value={rv.reason} onChange={(e) => setRv({ ...rv, reason: e.target.value })} />
          </div>
          <div className="grid" style={{ gap: 8, gridTemplateColumns: "repeat(auto-fit,minmax(120px,1fr))" }}>
            <Input label="IGST" type="number" min={0} step="0.01" inputMode="decimal" value={rv.igst} onChange={(e) => setRv({ ...rv, igst: e.target.value })} />
            <Input label="CGST" type="number" min={0} step="0.01" inputMode="decimal" value={rv.cgst} onChange={(e) => setRv({ ...rv, cgst: e.target.value })} />
            <Input label="SGST" type="number" min={0} step="0.01" inputMode="decimal" value={rv.sgst} onChange={(e) => setRv({ ...rv, sgst: e.target.value })} />
          </div>
          <div><Btn busy={rvBusy} onClick={() => void addRev()} disabled={!(Number(rv.igst) + Number(rv.cgst) + Number(rv.sgst) > 0)}>Add reversal</Btn></div>
          {rvErr && <p className="err" role="alert">{rvErr}</p>}
        </div>}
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
