import { useEffect, useRef, useState } from "react";
import { Pressable } from "react-native";
import type { Gstr1 } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { CsvButton, Stats } from "../../lib/report-ui";
import { saveFile } from "../../lib/save-file";
import { MonthStepper } from "../../lib/staff-ui";
import { Async, Button, Card, Chips, Empty, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

type Tab = "b2b" | "b2cl" | "b2c" | "cn" | "hsn" | "docs" | "adv";
type Tax = { igst: number; cgst: number; sgst: number };
const tax = (x: Tax) => Math.round((x.igst + x.cgst + x.sgst) * 100) / 100;
/** Taxable value on the first line, the tax under it. */
const split = (x: Tax) => (x.igst ? `IGST ${rupees(x.igst)}` : `CGST ${rupees(x.cgst)} · SGST ${rupees(x.sgst)}`);

/** GSTR-1 for a month: totals, what must be corrected, and each section of the return. */
export default function Gstr1Screen() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [tab, setTab] = useState<Tab>("b2b"), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const load = useLoad(() => api.get<Gstr1>("/reports/gstr1", { month }), [month]), picked = useRef(false), g0 = load.data;
  useEffect(() => { if (g0 && !picked.current) setTab(g0.b2b.length ? "b2b" : g0.b2cl.length ? "b2cl" : g0.b2c.length ? "b2c" : g0.creditNotes.length ? "cn" : "b2b"); }, [g0]);
  const json = async () => { setBusy(true); setErr(""); try { await saveFile(`GSTR1-${month}.json`, JSON.stringify(await api.get<unknown>("/reports/gstr1/json", { month }), null, 2), "application/json"); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  return (
    <Screen title="GSTR-1" back="/reports" refresh={load}>
      <MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />
      <Async load={load}>{(g) => (
        <>
          <Stats items={[{ label: "Taxable value of invoices", value: rupees(g.taxable), note: `${g.invoiceCount} invoices · due ${shortDate(g.due, true)}`, tone: "good", wide: true }, { label: "Tax", value: rupees(g.tax), note: split(g) }, { label: "To correct", value: g.issues.length, note: "before filing", tone: g.issues.length ? "warn" : "plain" }]} />
          {g.issues.length ? <Card title={`${g.issues.length} thing${g.issues.length === 1 ? "" : "s"} to correct`}>{g.issues.map((i, k) => <Row key={i.ref + i.title} first={k === 0} title={i.title} sub={i.hint} onPress={() => go(i.title.includes("HSN") ? "/catalog" : "/parties")} right={<Txt size={13} weight="700" tone={t.primary}>Open</Txt>} />)}</Card> : null}
          <Chips value={tab} onChange={(v) => { picked.current = true; setTab(v); }} items={[{ value: "b2b", label: `B2B (${g.b2b.length})` }, { value: "b2cl", label: `B2C large (${g.b2cl.length})` }, { value: "b2c", label: `B2C (${g.b2c.length})` }, { value: "cn", label: `Credit notes (${g.creditNotes.length})` }, { value: "hsn", label: `HSN (${g.hsn.length})` }, { value: "docs", label: "Documents" }, { value: "adv", label: `Advances (${g.advances?.length ?? 0})` }]} />
          <Section g={g} tab={tab} />
          <CsvButton label="Send the invoices as Excel file (CSV)" name={`GSTR1-${month}-invoices.csv`} rows={() => [["GSTIN", "Customer", "Invoice", "Date", "Place of supply", "Taxable value", "IGST", "CGST", "SGST", "Total"], ...g.invoices.map((i) => [i.gstin, i.party, i.number, i.date, i.place, i.taxable, i.igst, i.cgst, i.sgst, i.total])]} />
          <Button kind="ghost" label="Send the JSON for the GST portal" busy={busy} onPress={() => void json()} />
          {err ? <Note bad>{err}</Note> : null}
          <Note>Filing from here needs a GST provider, which is not set up. Upload the JSON on the GST portal.</Note>
        </>
      )}</Async>
    </Screen>
  );
}

function Section({ g, tab }: { g: Gstr1; tab: Tab }) {
  const [more, setMore] = useState(50);
  const rows: { key: string; title: string; sub: string; right: string; under?: string }[] =
    tab === "b2b" ? g.b2b.map((r) => ({ key: r.gstin, title: r.name, sub: `${r.gstin}\n${r.invoices} invoice${r.invoices === 1 ? "" : "s"}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "b2cl" ? g.b2cl.map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)}\n${r.place}`, right: rupees(r.taxable), under: `IGST ${rupees(r.igst)}` }))
    : tab === "b2c" ? g.b2c.map((r) => ({ key: r.place + r.rate + r.head, title: r.place, sub: `${r.rate}% ${r.head === "inter" ? "IGST" : "CGST + SGST"} · ${r.invoices} invoice${r.invoices === 1 ? "" : "s"}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "cn" ? g.creditNotes.map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)}${r.against ? `\nAgainst ${r.against}` : ""}`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "hsn" ? g.hsn.map((r) => ({ key: r.hsn + r.rate + r.uqc, title: r.hsn || "HSN missing", sub: `${r.description}\n${r.qty} ${r.uqc} · ${r.rate}%`, right: rupees(r.taxable), under: `Tax ${rupees(tax(r))}` }))
    : tab === "docs" ? g.documents.map((r) => ({ key: r.type + r.series, title: r.type, sub: r.from ? `${r.from} to ${r.to}` : "None", right: String(r.total), under: r.cancelled ? `${r.cancelled} cancelled` : undefined }))
    : (g.advances ?? []).map((r) => ({ key: r.number, title: r.party, sub: `${r.number} · ${shortDate(r.date)}`, right: rupees(r.amount) }));
  if (!rows.length) return <Empty title="Nothing here this month" />;
  return <>{rows.slice(0, more).map((r, i) => <Row key={r.key} first={i === 0} title={r.title} sub={r.sub} right={r.right} rightSub={r.under} />)}{rows.length > more ? <Pressable accessibilityRole="button" onPress={() => setMore(more + 100)} style={{ minHeight: 44, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>Show more ({rows.length - more} left)</Txt></Pressable> : null}</>;
}
