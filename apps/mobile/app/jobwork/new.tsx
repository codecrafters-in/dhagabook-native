import { useState } from "react";
import { Pressable, View } from "react-native";
import { router, useLocalSearchParams, type Href } from "expo-router";
import type { JobWorkRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { Ico } from "../../lib/icons";
import { PartyPicker, type PickedParty } from "../../lib/party-picker";
import { num, WORK_TYPES } from "../../lib/prod-logic";
import { GodownSelect, VariantSelect } from "../../lib/prod-ui";
import { DateField } from "../../lib/ui-forms";
import { Async, Button, Card, Chips, Field, Note, Screen, t } from "../../lib/ui";

interface Extra { item: string; hsn: string; qty: string; unit: string; rate: string }

/** Send for job work, or edit one (?id=). Same fields as web: material, finished item, party, work, sent, due, vehicle, note, more challan items. */
export default function JobForm() {
  const { id } = useLocalSearchParams<{ id?: string }>();
  const load = useLoad(() => api.get<JobWorkRow[]>("/job-works"));
  return (
    <Screen title={id ? "Edit job work" : "Send for job work"} back={id ? `/jobwork/${id}` : "/jobwork"}>
      <Async load={load}>{(rows) => <Form row={rows.find((r) => r.id === id)} history={rows} />}</Async>
    </Screen>
  );
}

function Form({ row, history }: { row?: JobWorkRow; history: JobWorkRow[] }) {
  const linked = (row?.issuedQty ?? 0) > 0;
  const [party, setParty] = useState<PickedParty | null>(row ? { id: row.partyId, name: row.party } : null);
  const [mat, setMat] = useState({ id: row?.materialVariantId ?? "", label: row?.materialLabel ?? "", unit: row?.materialUnit || "m" });
  const [out, setOut] = useState({ id: row?.outputVariantId ?? "", label: row?.outputLabel ?? "" });
  const [godown, setGodown] = useState(row?.godownId ?? "");
  const [f, setF] = useState({ workType: row?.workType ?? "Dyeing", sentM: String(row?.sentM ?? ""), receivedM: String(row?.receivedM ?? 0), dueDate: row?.dueDate ?? "", note: row?.note ?? "", vehicleNo: row?.vehicleNo ?? "" });
  const [extra, setExtra] = useState<Extra[]>((row?.extraItems ?? []).map((x) => ({ item: x.item, hsn: x.hsn, qty: String(x.qty), unit: x.unit, rate: String(x.rate) })));
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const setX = (i: number, k: keyof Extra, v: string) => setExtra((xs) => xs.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
  const sameMat = history.filter((h) => !!mat.id && h.materialVariantId === mat.id && h.status !== "cancelled");
  function pickMat(id: string, label: string, unit?: string) {
    setMat({ id, label, unit: unit || "m" });
    const last = history.find((h) => !!id && h.materialVariantId === id && h.status !== "cancelled");
    if (last && !out.id && last.outputVariantId) setOut({ id: last.outputVariantId, label: last.outputLabel ?? "" });
  }
  async function save() {
    if (!party) return setErr("Choose a party.");
    if (num(f.sentM) <= 0 && !(row && linked)) return setErr("Enter how much is sent.");
    setBusy(true); setErr("");
    const extraItems = extra.filter((x) => x.item.trim() && num(x.qty) > 0).map((x) => ({ item: x.item.trim(), hsn: x.hsn.trim(), qty: num(x.qty), unit: x.unit.trim() || "pcs", rate: num(x.rate) }));
    const body = { partyId: party.id, workType: f.workType, sentM: num(f.sentM), receivedM: num(f.receivedM), dueDate: f.dueDate || null, note: f.note, vehicleNo: f.vehicleNo.trim().toUpperCase(), extraItems,
      ...(!row ? { materialVariantId: mat.id || null, outputVariantId: out.id || null, godownId: mat.id ? godown || null : null } : {}) };
    try {
      const r = row ? await api.patch<JobWorkRow>(`/job-works/${row.id}`, body) : await api.post<JobWorkRow>("/job-works", body);
      router.replace(`/jobwork/${r.id}` as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      {!row ? (
        <Card title="What you send">
          <Note>Pick the material to take it out of stock now (it comes back if you cancel). Leave it as None to only keep a record.</Note>
          <VariantSelect label="Material sent" value={mat.id} current={mat.label} onChange={pickMat} />
          <VariantSelect label="Finished item" value={out.id} current={out.label} onChange={(id, label) => setOut({ id, label })} />
          {mat.id ? <GodownSelect label="Take stock from" value={godown} onChange={setGodown} /> : null}
          {sameMat.filter((h) => h.outputVariantId && h.outputVariantId !== out.id).slice(0, 1).map((h) => <Button key={h.id} kind="ghost" label={`Use last result: ${h.outputLabel || "that item"}`} onPress={() => setOut({ id: h.outputVariantId!, label: h.outputLabel ?? "" })} />)}
        </Card>
      ) : linked ? <Note>Stock has moved for this job ({row.materialLabel}), so the quantity sent cannot be changed here. Use Receive goods for what comes back, or cancel the job and start again.</Note> : null}
      <PartyPicker kind="vendor" title="Party (job worker)" value={party} onChange={setParty} />
      {!row ? sameMat.filter((h) => h.partyId !== party?.id).slice(0, 2).map((h) => <Button key={h.id} kind="ghost" label={`Sent before to ${h.party} (${h.workType})`} onPress={() => { setParty({ id: h.partyId, name: h.party }); setF((x) => ({ ...x, workType: h.workType })); }} />) : null}
      <Card title="Work">
        <Field label="Work" value={f.workType} onChangeText={(v) => setF({ ...f, workType: v })} maxLength={60} autoCapitalize="words" />
        <Chips value={WORK_TYPES.includes(f.workType) ? f.workType : ""} onChange={(v) => setF({ ...f, workType: v })} items={WORK_TYPES.map((w) => ({ value: w, label: w }))} />
        <Field label={`Sent (${mat.unit})`} value={f.sentM} onChangeText={(v) => setF({ ...f, sentM: v })} keyboardType="decimal-pad" editable={!(row && linked)} />
        {!row || !linked ? <Field label={`Received (${mat.unit})`} value={f.receivedM} onChangeText={(v) => setF({ ...f, receivedM: v })} keyboardType="decimal-pad" editable={!mat.id} /> : null}
        <DateField label="Due" value={f.dueDate} onChange={(v) => setF({ ...f, dueDate: v })} optional quick={[7, 15, 30]} />
        <Field label="Vehicle number (for the challan)" value={f.vehicleNo} onChangeText={(v) => setF({ ...f, vehicleNo: v })} maxLength={20} placeholder="GJ05AB1234" autoCapitalize="characters" />
        <Field label="Note" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} maxLength={300} autoCapitalize="sentences" />
      </Card>
      <Card title="More items on this challan (optional)">
        <Note>Each one is printed with its own HSN, quantity and rate.</Note>
        {extra.map((x, i) => (
          <View key={i} style={{ borderWidth: 1, borderColor: t.line, borderRadius: 14, padding: 10, gap: 10 }}>
            <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label={`Item ${i + 1}`} value={x.item} onChangeText={(v) => setX(i, "item", v)} maxLength={80} autoCapitalize="words" /></View>
              <Pressable accessibilityLabel={`Remove item ${i + 1}`} onPress={() => setExtra((xs) => xs.filter((_, j) => j !== i))} style={{ width: 44, height: 48, alignItems: "center", justifyContent: "center" }}><Ico n="trash" size={20} color={t.alert} /></Pressable>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="HSN" value={x.hsn} onChangeText={(v) => setX(i, "hsn", v.replace(/\D/g, ""))} maxLength={8} keyboardType="number-pad" /></View>
              <View style={{ flex: 1 }}><Field label="Qty" value={x.qty} onChangeText={(v) => setX(i, "qty", v)} keyboardType="decimal-pad" /></View>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Field label="Unit" value={x.unit} onChangeText={(v) => setX(i, "unit", v)} maxLength={12} /></View>
              <View style={{ flex: 1 }}><Field label="Rate" value={x.rate} onChangeText={(v) => setX(i, "rate", v)} keyboardType="decimal-pad" /></View>
            </View>
          </View>
        ))}
        {extra.length < 30 ? <Button kind="ghost" label="Add an item" onPress={() => setExtra((xs) => [...xs, { item: "", hsn: "", qty: "", unit: "pcs", rate: "" }])} /> : null}
      </Card>
      {err ? <Note bad>{err}</Note> : null}
      <Button label={row ? "Save changes" : "Send for job work"} onPress={() => void save()} busy={busy} />
    </>
  );
}
