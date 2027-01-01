import { useState } from "react";
import { router, useLocalSearchParams, type Href } from "expo-router";
import { fmtQty, roundQty, type JobWorkRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { rupees } from "../../lib/format";
import { jobOwed, num } from "../../lib/prod-logic";
import { Select } from "../../lib/ui-forms";
import { Async, Button, Card, Chips, Field, Note, Screen } from "../../lib/ui";

/** Receive goods back from the job worker (POST /job-works/:id/receive). */
export default function Receive() {
  const { id, from } = useLocalSearchParams<{ id: string; /** The production order it was opened from: back there when saved. */ from?: string }>();
  const load = useLoad(async () => (await api.get<JobWorkRow[]>("/job-works")).find((r) => r.id === id) ?? null, [id]);
  return (
    <Screen title="Receive goods" back={from ? `/production/${from}` : `/jobwork/${id}`}>
      <Async load={load}>{(r) => (r === null ? <Note bad>That job was not found.</Note> : <Form row={r} from={from} />)}</Async>
    </Screen>
  );
}

function Form({ row, from }: { row: JobWorkRow; from?: string }) {
  const step = !!row.planId, over = step && row.balanceM <= 0;
  const [f, setF] = useState({ receivedM: step && !over ? String(row.balanceM) : "", wastageM: "", pieces: "", returnedQty: "", jobCharge: "", sac: "9988", gstPct: "5", tdsPct: "0" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const linked = row.issuedQty > 0, u = row.materialUnit || "m", ou = row.outputUnit || "pcs";
  const sameUnit = linked && !!row.outputVariantId && ou === u;
  // With an agreed rate the charge is filled in, until another one is typed.
  const [typed, setTyped] = useState(false), charge = typed || !(row.rate > 0) || over ? f.jobCharge : String(Math.round(num(f.receivedM) * row.rate * 100) / 100 || "");
  const stay = Math.max(0, roundQty(row.balanceM - num(f.receivedM) - num(f.wastageM)));
  async function save() {
    if (step && !over && num(f.receivedM) + num(f.wastageM) <= 0 && num(charge) <= 0) return setErr("Enter how many came back.");
    setBusy(true); setErr("");
    try {
      await api.post(`/job-works/${row.id}/receive`, { receivedM: num(f.receivedM), wastageM: num(f.wastageM), pieces: sameUnit ? roundQty(num(f.receivedM)) : roundQty(num(f.pieces)), returnedQty: roundQty(num(f.returnedQty)), jobCharge: num(charge), sac: f.sac.trim() || "9988", gstPct: num(f.gstPct), tdsPct: num(f.tdsPct) });
      router.replace((from ? `/production/${from}` : `/jobwork/${row.id}`) as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <>
      <Note>{row.party}: sent {fmtQty(row.sentM)} {u}, received {fmtQty(row.receivedM)} {u} so far{row.wastageM > 0 ? `, wastage ${fmtQty(row.wastageM)} ${u}` : ""}{row.jobCharge > 0 ? `, job charge so far ${rupees(row.jobCharge)}` : ""}.</Note>
      {over ? <Note>Everything is back. Only a job charge can be added now.</Note> : <Card title={step ? `${row.workType}: what came back` : "Goods"}>
        <Field label={`${step ? "Good, received now" : "Received now"} (${u})`} value={f.receivedM} onChangeText={set("receivedM")} keyboardType="decimal-pad" autoFocus />
        <Field label={`${step ? "Rejected or lost" : "Wastage"} (${u})`} value={f.wastageM} onChangeText={set("wastageM")} keyboardType="decimal-pad" />
        {linked && !sameUnit ? <Field label={`Finished quantity (${ou})${row.outputLabel ? `, ${row.outputLabel}` : ""}`} value={f.pieces} onChangeText={set("pieces")} keyboardType="decimal-pad" editable={!!row.outputVariantId} /> : null}
        {linked ? <Field label={`Leftover material returned (${u})`} value={f.returnedQty} onChangeText={set("returnedQty")} keyboardType="decimal-pad" /> : null}
        {linked ? <Note>{sameUnit ? `What you receive goes into stock as ${row.outputLabel}. ` : ""}Finished goods and leftover go into the godown the material came from.</Note> : null}
        {step ? <Note>{stay > 0 ? `${fmtQty(stay)} ${u} stay with the party. The next step opens when all is back.` : "All is back then: the good ones go on to the next step, or into stock if this is the last."}</Note> : null}
      </Card>}
      <Card title="Job charge">
        <Field label="Job charge for this lot (before GST)" value={charge} onChangeText={(v) => { setTyped(true); set("jobCharge")(v); }} keyboardType="decimal-pad" />
        <Field label="SAC (9988 for job work on others' goods)" value={f.sac} onChangeText={(v) => setF({ ...f, sac: v.replace(/\D/g, "") })} maxLength={8} keyboardType="number-pad" />
        <Select label="GST on the charge" value={f.gstPct} onChange={(v) => v && set("gstPct")(v)} options={[{ value: "0", label: "No GST" }, { value: "5", label: "5% (textile job work)" }, { value: "12", label: "12%" }, { value: "18", label: "18%" }]} />
        <Chips value={f.tdsPct} onChange={set("tdsPct")} items={[{ value: "0", label: "No TDS" }, { value: "1", label: "TDS 1% (individual)" }, { value: "2", label: "TDS 2% (company)" }]} />
        {row.rate > 0 ? <Note>Agreed rate {rupees(row.rate)} for one.</Note> : null}
        {num(charge) > 0 ? <Note>You will owe the supplier {rupees(jobOwed(num(charge), num(f.gstPct), num(f.tdsPct)))}: charge + GST - TDS.</Note> : null}
      </Card>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </>
  );
}
