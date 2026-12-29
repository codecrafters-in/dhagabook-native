import { toArchive } from "../../lib/archive-words";
import { useState } from "react";
import { View } from "react-native";
import type { Gstr3b } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate, todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { AddButton, Pager } from "../../lib/list";
import { Stats } from "../../lib/report-ui";
import { saveCsv, saveFile } from "../../lib/save-file";
import { ActionSheet, ConfirmSheet } from "../../lib/sheets";
import { MonthStepper } from "../../lib/staff-ui";
import { Async, Button, Card, Chips, Field, Note, Row, Screen, Txt, t } from "../../lib/ui";
import { DateBox, Select, SheetFrame } from "../../lib/ui-forms";

type Tax = { igst: number; cgst: number; sgst: number };
const RULE: Record<string, string> = { "17_5": "Section 17(5), blocked credit", "42": "Rule 42, inputs for exempt supply", "43": "Rule 43, capital goods for exempt supply", other: "Other reversal" };
const all = (x: Tax) => x.igst + x.cgst + x.sgst;

/** One line of the return: its name, then the amounts in even columns. A line with nothing on it takes one short row. */
function TaxLine({ label, x, taxable, bold }: { label: string; x: Tax; taxable?: number; bold?: boolean }) {
  const cells: [string, number][] = [...(taxable === undefined ? [] : [["Taxable", taxable] as [string, number]]), ["IGST", x.igst], ["CGST", x.cgst], ["SGST", x.sgst]], line = { borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 };
  if (cells.every(([, v]) => !v)) return <View style={{ ...line, flexDirection: "row", justifyContent: "space-between", gap: 12 }}><Txt size={14} weight={bold ? "700" : "400"} tone={bold ? t.ink : t.muted} style={{ flex: 1 }}>{label}</Txt><Txt size={14} tone={t.muted}>Nil</Txt></View>;
  return (
    <View style={{ ...line, gap: 6 }}>
      <Txt size={14} weight={bold ? "700" : "600"}>{label}</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 6 }}>{cells.map(([k, v]) => <View key={k} style={{ width: cells.length === 4 ? "50%" : "33.33%", gap: 1 }}><Txt size={12} tone={t.muted}>{k}</Txt><Txt size={14} weight={bold ? "700" : "600"} tone={v ? t.ink : t.muted} lines={1}>{rupees(v)}</Txt></View>)}</View>
    </View>
  );
}

/** The tables of the return, for the page and for the file. */
function parts(g: Gstr3b) {
  const r31: [string, Gstr3b["outward"]][] = [["(a) Taxable sales", g.s31.a], ["(b) Zero rated sales", g.s31.b], ["(c) Nil rated and exempt sales", g.s31.c], ["(d) Purchases on reverse charge", g.s31.d], ["(e) Non-GST sales", g.s31.e]];
  const itc = [...g.s4.available, ...g.s4.reversed, g.s4.net, ...g.s4.ineligible];
  const pay: [string, Tax][] = [["Tax on sales", g.s61.liability], ["Paid with input credit", g.s61.itcUsed], ["To pay in cash", g.s61.cash], ["Credit left for next month", g.s61.carry]];
  return { r31, itc, pay };
}

type Part = "pay" | "sales" | "itc" | "back";
const PARTS: { value: Part; label: string }[] = [{ value: "pay", label: "Tax to pay" }, { value: "sales", label: "Sales" }, { value: "itc", label: "Input credit" }, { value: "back", label: "Given back" }];

/** GSTR-3B for a month, one part of the return at a time: what to pay, the input credit, and credit given back. */
export default function Gstr3bScreen() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [err, setErr] = useState(""), [busy, setBusy] = useState(false), [add, setAdd] = useState(false), [drop, setDrop] = useState(""), [send, setSend] = useState(false), [part, setPart] = useState<Part>("pay"), at = PARTS.findIndex((x) => x.value === part);
  const load = useLoad(() => api.get<Gstr3b>("/reports/gstr3b", { month }), [month]), a = useAccess(), edit = a.can("reports", "edit");
  const json = async () => { setBusy(true); setErr(""); try { await saveFile(`GSTR3B-${month}.json`, JSON.stringify(await api.get<unknown>("/reports/gstr3b/json", { month }), null, 2), "application/json"); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } };
  const csv = async () => { const g = load.data; if (!g) return; const { r31, itc, pay } = parts(g); setErr(""); try { await saveCsv(`GSTR3B-${month}.csv`, [["Section", "Taxable value", "IGST", "CGST", "SGST"], ...r31.map(([l, x]) => [`3.1 ${l}`, x.taxable, x.igst, x.cgst, x.sgst]), ...g.s32.map((r) => [`3.2 Unregistered, ${r.place}`, r.taxable, r.igst, 0, 0]), ...itc.map((r) => [`${r.ref} ${r.label}`, "", r.igst, r.cgst, r.sgst]), ...pay.map(([l, x]) => [`6.1 ${l}`, "", x.igst, x.cgst, x.sgst])]); } catch (x) { setErr(friendlyError(x)); } };
  return (
    <Screen title="GSTR-3B" back="/reports" refresh={load} top={<><MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} /><View style={{ marginHorizontal: -16 }}><Chips<Part> key={part} inset={16} value={part} onChange={setPart} items={PARTS} /></View></>} right={load.data ? <AddButton label="Send the return" short={{ text: busy ? "Wait" : "Send", icon: "share" }} onPress={() => { if (!busy) setSend(true); }} /> : undefined}>
      {err ? <Note bad>{err}</Note> : null}
      <Async load={load}>{(g) => {
        const { r31, itc, pay } = parts(g);
        return (
          <>
            {part === "pay" ? <><Stats items={[{ label: "Tax to pay", value: rupees(g.payable.total), note: `after input credit · due ${shortDate(g.due, true)}`, tone: g.payable.total > 0 ? "warn" : "good", wide: true }, { label: "Sales, taxable", value: rupees(g.outward.taxable), note: "less credit notes" }, { label: "Input credit", value: rupees(all(g.itc)) }]} />
            <Card title="6.1 Payment of tax" sub="IGST credit is used first, then CGST, then SGST.">{pay.map(([l, x]) => <TaxLine key={l} label={l} x={x} bold={l === "To pay in cash"} />)}</Card></> : null}
            {part === "sales" ? <><Card title="3.1 Sales, and purchases on reverse charge">{r31.map(([l, x]) => <TaxLine key={l} label={l} x={x} taxable={x.taxable} />)}</Card>
            {g.s32.length ? <Card title="3.2 Unregistered buyers in other states">{g.s32.map((r, i) => <Row key={r.code || r.place} first={i === 0} title={r.place} right={rupees(r.taxable)} rightSub={`IGST ${rupees(r.igst)}`} />)}</Card> : null}</> : null}
            {part === "itc" ? <><Card title="4. Input tax credit" action={{ label: "See the bills", href: "/reports/register?side=purchase" }}>{itc.map((r) => <TaxLine key={r.ref + r.label} label={`${r.ref} ${r.label}`} x={r} />)}</Card>{g.itcBlocked.bills > 0 ? <Note>{rupees(all(g.itcBlocked))} on {g.itcBlocked.bills} bill{g.itcBlocked.bills === 1 ? "" : "s"} from suppliers with no GSTIN cannot be claimed.</Note> : null}</> : null}
            {part === "back" ? <Card title="Credit given back this month" sub="Rule 42, rule 43 and blocked credit. It is added to the tax to pay.">
              {g.reversals.map((r, i) => <Row key={r.id} first={i === 0} title={RULE[r.rule] ?? r.rule} sub={`${shortDate(r.revDate)}${r.reason ? ` · ${r.reason}` : ""}`} right={rupees(all(r))} rightSub={edit ? "Tap to remove" : undefined} onPress={edit ? () => setDrop(r.id) : undefined} />)}
              {g.reversals.length === 0 ? <Note>None this month.</Note> : null}
              {edit ? <Button kind="ghost" label="Add credit given back" onPress={() => setAdd(true)} /> : null}
            </Card> : null}
            <Pager always pages={{ page: at + 1, size: 1, found: PARTS.length, key: month, go: (n) => setPart(PARTS[n - 1]!.value) }} text={`Part ${at + 1} of ${PARTS.length}`} />
          </>
        );
      }}</Async>
      <ActionSheet visible={send} title="File it on the GST portal: upload the JSON there." onClose={() => setSend(false)} actions={[{ label: "JSON for the GST portal", onPress: () => void json() }, { label: "Excel file (CSV)", onPress: () => void csv() }]} />
      <Reversal visible={add} month={month} onClose={() => setAdd(false)} onSaved={() => { setAdd(false); load.reload(); }} />
      <ConfirmSheet visible={!!drop} title="Remove this entry?" message={toArchive("The credit is counted again and the tax to pay goes down.")} confirmLabel="Remove" onConfirm={async () => { await api.del(`/gst/itc-reversals/${drop}`); load.reload(); }} onClose={() => setDrop("")} />
    </Screen>
  );
}

function Reversal({ visible, month, onClose, onSaved }: { visible: boolean; month: string; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ revDate: "", rule: "42", reason: "", igst: "", cgst: "", sgst: "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const n = (v: string) => Math.max(0, Number(v) || 0);
  const save = async () => {
    if (!(n(f.igst) + n(f.cgst) + n(f.sgst) > 0)) return setErr("Enter the amount of IGST, CGST or SGST.");
    setBusy(true); setErr("");
    try { await api.post("/gst/itc-reversals", { revDate: f.revDate || `${month}-01`, rule: f.rule, reason: f.reason, igst: n(f.igst), cgst: n(f.cgst), sgst: n(f.sgst) }); setF({ ...f, reason: "", igst: "", cgst: "", sgst: "" }); onSaved(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  return (
    <SheetFrame visible={visible} title="Credit given back" onClose={onClose}>
      <DateBox label="Date" value={f.revDate || `${month}-01`} min={`${month}-01`} max={`${month}-31`} onChange={(revDate) => setF({ ...f, revDate })} />
      <Select label="Why" value={f.rule} onChange={(v) => v && setF({ ...f, rule: v })} options={Object.entries(RULE).map(([value, label]) => ({ value, label }))} />
      {(["igst", "cgst", "sgst"] as const).map((k) => <Field key={k} label={k.toUpperCase()} value={f[k]} onChangeText={(v) => setF({ ...f, [k]: v })} keyboardType="decimal-pad" placeholder="0" />)}
      <Field label="Note (optional)" value={f.reason} onChangeText={(reason) => setF({ ...f, reason })} maxLength={200} autoCapitalize="sentences" />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
