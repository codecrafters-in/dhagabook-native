import { useEffect, useRef, useState } from "react";
import type { Gstr1 } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useLoad, useSlice } from "../../lib/hooks";
import { ListScreen, Stats, countOf } from "../../lib/list";
import { saveCsv, saveFile } from "../../lib/save-file";
import { ActionSheet } from "../../lib/sheets";
import { GST_PAGE } from "../../lib/pages";
import { MonthStepper } from "../../lib/staff-ui";
import { BottomSheet } from "../../lib/ui-items";
import { Ico, Note, Row, Txt, go, t } from "../../lib/ui";

type Tab = "b2b" | "b2cl" | "b2c" | "cn" | "hsn" | "docs" | "adv";
type Tax = { igst: number; cgst: number; sgst: number };
const tax = (x: Tax) => Math.round((x.igst + x.cgst + x.sgst) * 100) / 100;
/** Taxable value on the first line, the tax under it. */
const split = (x: Tax) => (x.igst ? `IGST ${rupees(x.igst)}` : `CGST ${rupees(x.cgst)} · SGST ${rupees(x.sgst)}`);

interface Line { key: string; title: string; sub: string; right: string; under?: string }
/** The rows of one section of the return. */
function lines(g: Gstr1, tab: Tab): Line[] {
  return tab === "b2b" ? g.b2b.map((r) => ({ key: r.gstin, title: r.name, sub: `${r.gstin} · ${r.invoices} invoice${r.invoices === 1 ? "" : "s"}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "b2cl" ? g.b2cl.map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)} · ${r.place}`, right: rupees(r.taxable), under: `IGST ${rupees(r.igst)}` }))
    : tab === "b2c" ? g.b2c.map((r) => ({ key: r.place + r.rate + r.head, title: r.place, sub: `${r.rate}% ${r.head === "inter" ? "IGST" : "CGST + SGST"} · ${r.invoices} invoice${r.invoices === 1 ? "" : "s"}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "cn" ? g.creditNotes.map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)}${r.against ? ` · Against ${r.against}` : ""}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "hsn" ? g.hsn.map((r) => ({ key: r.hsn + r.rate + r.uqc, title: r.hsn || "HSN missing", sub: `${r.description} · ${r.qty} ${r.uqc} · ${r.rate}%`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "docs" ? g.documents.map((r) => ({ key: r.type + r.series, title: r.type, sub: r.from ? `${r.from} to ${r.to}` : "None", right: String(r.total), under: r.cancelled ? `${r.cancelled} cancelled` : undefined }))
    : (g.advances ?? []).map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)}`, right: rupees(r.amount) }));
}

/** GSTR-1 for a month: totals, what must be corrected, and each section of the return. */
export default function Gstr1Screen() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [tab, setTab] = useState<Tab>("b2b"), [q, setQ] = useState(""), [err, setErr] = useState(""), [sheet, setSheet] = useState<"send" | "fix" | null>(null);
  const load = useLoad(() => api.get<Gstr1>("/reports/gstr1", { month }), [month]), picked = useRef(false), g = load.data, w = q.trim().toLowerCase();
  useEffect(() => { if (g && !picked.current) setTab(g.b2b.length ? "b2b" : g.b2cl.length ? "b2cl" : g.b2c.length ? "b2c" : g.creditNotes.length ? "cn" : "b2b"); }, [g]);
  const { rows, pages } = useSlice(g ? lines(g, tab).filter((r) => !w || `${r.title} ${r.sub}`.toLowerCase().includes(w)) : [], [month, tab, w], GST_PAGE);
  const send = async (fn: () => Promise<unknown>) => { setErr(""); try { await fn(); } catch (x) { setErr(friendlyError(x)); } };
  const json = async () => saveFile(`GSTR1-${month}.json`, JSON.stringify(await api.get<unknown>("/reports/gstr1/json", { month }), null, 2), "application/json");
  const csv = async () => g && saveCsv(`GSTR1-${month}-invoices.csv`, [["GSTIN", "Customer", "Invoice", "Date", "Place of supply", "Taxable value", "IGST", "CGST", "SGST", "Total"], ...g.invoices.map((i) => [i.gstin, i.party, i.number, i.date, i.place, i.taxable, i.igst, i.cgst, i.sgst, i.total])]);
  return (
    <ListScreen numbered title="GSTR-1" back="/reports" load={load} pages={pages} noun={["line", "lines"]} tabs={<MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />}
      add={g ? { label: "Send the return", short: { text: "Send", icon: "share" }, onPress: () => setSheet("send") } : undefined}
      search={{ value: q, onChange: setQ, placeholder: "Search name, GSTIN or number" }}
      chips={g ? { value: tab, onChange: (v) => { picked.current = true; setTab(v); }, items: [{ value: "b2b", label: `B2B (${g.b2b.length})` }, { value: "b2cl", label: `B2C large (${g.b2cl.length})` }, { value: "b2c", label: `B2C (${g.b2c.length})` }, { value: "cn", label: `Credit notes (${g.creditNotes.length})` }, { value: "hsn", label: `HSN (${g.hsn.length})` }, { value: "docs", label: "Documents" }, { value: "adv", label: `Advances (${g.advances?.length ?? 0})` }] } : undefined}
      summary={g ? <>
        {err ? <Note bad>{err}</Note> : null}
        <Stats items={[{ label: "Taxable value", value: rupees(g.taxable), note: `${countOf(g.invoiceCount, ["invoice", "invoices"])}, file by ${shortDate(g.due)}` }, { label: "Tax", value: rupees(g.tax), note: split(g) }]} />
        {g.issues.length ? <Row title={`${countOf(g.issues.length, ["thing", "things"])} to correct`} sub="Before you file this return" onPress={() => setSheet("fix")} next lead={<Ico n="warn" size={22} color={t.pay.text} />} /> : null}
      </> : null}
      empty={{ narrowed: !!w, title: "Nothing here this month", hint: "Choose another part or month above." }}
      sheets={<>
        <ActionSheet visible={sheet === "send"} title="File it on the GST portal: upload the JSON there." onClose={() => setSheet(null)} actions={[{ label: "JSON for the GST portal", onPress: () => void send(json) }, { label: "Invoices as Excel file (CSV)", onPress: () => void send(csv) }]} />
        <BottomSheet visible={sheet === "fix"} title="To correct" onClose={() => setSheet(null)}>{(g?.issues ?? []).map((i, k) => <Row key={i.ref + i.title} first={k === 0} title={i.title} sub={i.hint} onPress={() => { setSheet(null); go(i.title.includes("HSN") ? "/catalog" : "/parties"); }} right={<Txt size={13} weight="700" tone={t.primary}>Open</Txt>} />)}</BottomSheet>
      </>}>
      {rows.map((r) => <Row key={r.key} short title={r.title} sub={r.sub} right={<Txt size={15} weight="700">{r.right}</Txt>} rightSub={r.under} />)}
    </ListScreen>
  );
}
