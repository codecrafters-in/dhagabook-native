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
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => (await api.get<JobWorkRow[]>("/job-works")).find((r) => r.id === id) ?? null, [id]);
  return (
    <Screen title="Receive goods" back={`/jobwork/${id}`}>
      <Async load={load}>{(r) => (r === null ? <Note bad>That job was not found.</Note> : <Form row={r} />)}</Async>
    </Screen>
  );
}

function Form({ row }: { row: JobWorkRow }) {
  const [f, setF] = useState({ receivedM: "", wastageM: "", pieces: "", returnedQty: "", jobCharge: "", sac: "9988", gstPct: "5", tdsPct: "0" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const linked = row.issuedQty > 0, u = row.materialUnit || "m", ou = row.outputUnit || "pcs";
  const sameUnit = linked && !!row.outputVariantId && ou === u;
  async function save() {
    setBusy(true); setErr("");
    try {
      await api.post(`/job-works/${row.id}/receive`, { receivedM: num(f.receivedM), wastageM: num(f.wastageM), pieces: sameUnit ? roundQty(num(f.receivedM)) : roundQty(num(f.pieces)), returnedQty: roundQty(num(f.returnedQty)), jobCharge: num(f.jobCharge), sac: f.sac.trim() || "9988", gstPct: num(f.gstPct), tdsPct: num(f.tdsPct) });
      router.replace(`/jobwork/${row.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <>
      <Note>{row.party}: sent {fmtQty(row.sentM)} {u}, received {fmtQty(row.receivedM)} {u} so far{row.wastageM > 0 ? `, wastage ${fmtQty(row.wastageM)} ${u}` : ""}{row.jobCharge > 0 ? `, job charge so far ${rupees(row.jobCharge)}` : ""}.</Note>
      <Card title="Goods">
        <Field label={`Received now (${u})`} value={f.receivedM} onChangeText={set("receivedM")} keyboardType="decimal-pad" autoFocus />
        <Field label={`Wastage (${u})`} value={f.wastageM} onChangeText={set("wastageM")} keyboardType="decimal-pad" />
        {linked && !sameUnit ? <Field label={`Finished quantity (${ou})${row.outputLabel ? `, ${row.outputLabel}` : ""}`} value={f.pieces} onChangeText={set("pieces")} keyboardType="decimal-pad" editable={!!row.outputVariantId} /> : null}
        {linked ? <Field label={`Leftover material returned (${u})`} value={f.returnedQty} onChangeText={set("returnedQty")} keyboardType="decimal-pad" /> : null}
        {linked ? <Note>{sameUnit ? `What you receive goes into stock as ${row.outputLabel}. ` : ""}Finished goods and leftover go into the godown the material came from.</Note> : null}
      </Card>
      <Card title="Job charge">
        <Field label="Job charge for this lot (before GST)" value={f.jobCharge} onChangeText={set("jobCharge")} keyboardType="decimal-pad" />
        <Field label="SAC (9988 for job work on others' goods)" value={f.sac} onChangeText={(v) => setF({ ...f, sac: v.replace(/\D/g, "") })} maxLength={8} keyboardType="number-pad" />
        <Select label="GST on the charge" value={f.gstPct} onChange={(v) => v && set("gstPct")(v)} options={[{ value: "0", label: "No GST" }, { value: "5", label: "5% (textile job work)" }, { value: "12", label: "12%" }, { value: "18", label: "18%" }]} />
        <Chips value={f.tdsPct} onChange={set("tdsPct")} items={[{ value: "0", label: "No TDS" }, { value: "1", label: "TDS 1% (individual)" }, { value: "2", label: "TDS 2% (company)" }]} />
        {num(f.jobCharge) > 0 ? <Note>You will owe the supplier {rupees(jobOwed(num(f.jobCharge), num(f.gstPct), num(f.tdsPct)))}: charge + GST - TDS.</Note> : null}
      </Card>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </>
  );
}
