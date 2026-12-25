import { useState } from "react";
import { View } from "react-native";
import { EWAY_DOC_TYPES, EWAY_MODES, EWAY_SUB_TYPES, GSTIN_MESSAGES, GST_STATES, gstinProblem, vehicleNoProblem, type Company, type EWayAddr, type EWayBillDetail, type EWayIssue, type EWayParty } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { shortDate, todayIso } from "./format";
import { DateInput, Pick } from "./ui-sales";
import { KV, Toggle } from "./ui-items";
import { Pair } from "./party-place-fields";
import { Button, Card, Chips, Field, Label, Note, Txt, go, t } from "./ui";

const MODE_LABEL = { road: "By road", rail: "Rail", air: "Air", ship: "Ship" } as const;
const STATES = Object.entries(GST_STATES).map(([value, n]) => ({ value, label: `${n} (${value})` }));
const line = (a: { address: string; place: string; pincode: string; state: string }) => [a.address, a.place, a.pincode, a.state ? GST_STATES[a.state] ?? a.state : ""].filter(Boolean).join(", ");
const addrOf = (a: EWayAddr): EWayAddr => ({ address: a.address, place: a.place, pincode: a.pincode, state: a.state });

/** Something that stops the bill: a missing pincode is typed here, the rest opens the place where it is fixed. */
export function EwayIssueRow({ issue, onSaved }: { issue: EWayIssue; onSaved: () => void }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const pid = /^\/app\/parties\/([0-9a-f-]{36})/.exec(issue.href ?? "")?.[1], company = !!issue.href?.startsWith("/app/settings/company"), pin = !!issue.href && /pincode/i.test(issue.t);
  async function save() {
    setBusy(true); setErr("");
    try {
      if (pid) await api.patch(`/parties/${pid}`, { pincode: v });
      else { const c = await api.get<Company>("/company"); await api.put("/company", { ...c, pincode: v }); }
      onSaved();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <View style={{ gap: 8 }}>
      <Txt size={13} tone={t.alert}>{issue.t}</Txt>
      {pin && (pid || company) ? <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Field accessibilityLabel="Pincode" value={v} onChangeText={(x) => setV(x.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" placeholder="6-digit pincode" /></View>
        <View style={{ width: 96 }}><Button kind="ghost" label="Save" onPress={() => void save()} busy={busy} disabled={v.length !== 6} /></View>
      </View> : pid ? <Button kind="ghost" label="Fix it" onPress={() => go(`/party/edit?id=${pid}`)} /> : company ? <Button kind="ghost" label="Fix it in Settings" onPress={() => go("/settings?section=company")} /> : null}
      {err ? <Note bad>{err}</Note> : null}
    </View>
  );
}

function PartyBlock({ title, p }: { title: string; p: EWayParty }) {
  return <View style={{ gap: 2 }}><Label>{title}</Label><Txt size={15} weight="600">{p.name || "Name not set"}</Txt><Txt size={13} tone={t.muted}>{`GSTIN ${p.gstin || "URP (unregistered)"}`}</Txt><Txt size={13} tone={t.muted}>{line(p) || "No address"}</Txt></View>;
}

/** Ship from or ship to: the bill address, unless the goods really leave from or go to another place. */
function Ship({ title, bill, same, a, edit, onSame, onChange }: { title: string; bill: string; same: boolean; a: EWayAddr; edit: boolean; onSame: (v: boolean) => void; onChange: (p: Partial<EWayAddr>) => void }) {
  if (!edit) return <View style={{ gap: 2 }}><Label>{title}</Label><Txt size={13} tone={t.muted}>{line(a) || "No address"}</Txt></View>;
  return (
    <View style={{ gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}>
      <Toggle label={`${title}: same as ${bill}`} hint={same ? line(a) || "No address" : undefined} value={same} onChange={onSame} />
      {same ? null : <>
        <Field label={`${title} address`} value={a.address} onChangeText={(address) => onChange({ address })} autoCapitalize="words" />
        <Pair a={<Field label="Place" accessibilityLabel={`${title} place`} value={a.place} onChangeText={(place) => onChange({ place })} autoCapitalize="words" />} b={<Field label="Pincode" accessibilityLabel={`${title} pincode`} value={a.pincode} onChangeText={(x) => onChange({ pincode: x.replace(/\D/g, "").slice(0, 6) })} keyboardType="number-pad" />} />
        <Pick label={`${title} state`} value={a.state} onChange={(state) => onChange({ state })} options={STATES} placeholder="Choose state" />
      </>}
    </View>
  );
}

/** Everything the e-way bill portal asks for, the same fields as the web page. Only a pending bill can be changed. */
export function EwayForm({ d, edit, transporters, onSave, onSaved }: { d: EWayBillDetail; edit: boolean; transporters: { id: string; name: string }[]; onSave: (b: object) => Promise<void>; onSaved: (msg: string) => void }) {
  const canParty = useAccess().can("parties", "edit");
  const [docType, setDocType] = useState<EWayBillDetail["docType"]>(d.docType), [sub, setSub] = useState(String(d.subType));
  const [from, setFrom] = useState<{ same: boolean; a: EWayAddr }>({ same: !d.shipFromSet, a: addrOf(d.shipFrom) }), [to, setTo] = useState<{ same: boolean; a: EWayAddr }>({ same: !d.shipToSet, a: addrOf(d.shipTo) });
  const [tid, setTid] = useState(d.transporterId ?? ""), [gstin, setGstin] = useState(d.transporterGstin);
  const [mode, setMode] = useState<EWayBillDetail["mode"]>(d.mode), [vType, setVType] = useState<"R" | "O">(d.vehicleType), [vehicle, setVehicle] = useState(d.vehicleNo), [km, setKm] = useState(String(d.distanceKm || ""));
  const [doc, setDoc] = useState(d.transDocNo || d.lrNo), [docDate, setDocDate] = useState(d.transDocDate ?? "");
  const [busy, setBusy] = useState(false), [err, setErr] = useState("");
  const road = mode === "road";
  async function saveGstin() {
    const g = gstin.trim(), bad = g ? gstinProblem(g) : null; if (bad) return setErr(GSTIN_MESSAGES[bad]);
    setBusy(true); setErr("");
    try { await api.patch(`/parties/${tid}`, { gstin: g }); onSaved("Transporter GSTIN saved."); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  async function save() {
    const bad = road && vehicle.trim() ? vehicleNoProblem(vehicle) : null; if (bad) return setErr(bad);
    const n = Math.round(Number(km) || 0); if (n > 4000) return setErr("Distance is at most 4000 km.");
    for (const [x, name] of [[from, "Ship from"], [to, "Ship to"]] as const) if (!x.same && x.a.pincode && x.a.pincode.length !== 6) return setErr(`${name}: the pincode has 6 digits.`);
    setBusy(true); setErr("");
    try { await onSave({ docType, subType: Number(sub), shipFrom: from.same ? null : from.a, shipTo: to.same ? null : to.a, transporterId: tid || null, mode, vehicleType: vType, vehicleNo: vehicle.trim(), distanceKm: n, transDocNo: doc.trim(), transDocDate: docDate || null }); } catch { /* shown at the top */ } finally { setBusy(false); }
  }
  const kv = (rows: [string, string][]) => rows.filter(([, v]) => v).map(([k, v]) => <KV key={k} k={k} v={v} />);
  return (
    <>
      <Card title="Document">
        {edit ? <>
          <Pick label="Document type" value={docType} onChange={(v) => setDocType(v as "INV")} options={Object.entries(EWAY_DOC_TYPES).map(([value, l]) => ({ value, label: `${l} (${value})` }))} />
          <Pick label="Sub type" value={sub} onChange={setSub} options={Object.entries(EWAY_SUB_TYPES).map(([value, label]) => ({ value, label }))} />
        </> : kv([["Document type", EWAY_DOC_TYPES[d.docType]], ["Sub type", EWAY_SUB_TYPES[d.subType]]])}
        {kv([["Invoice", d.invoice], ["Invoice date", shortDate(d.invoiceDate, true)]])}
      </Card>
      <Card title="From and to">
        <PartyBlock title="Bill from" p={d.billFrom} />
        <PartyBlock title="Bill to" p={d.billTo} />
        <Ship title="Ship from" bill="bill from" same={from.same} a={from.same ? addrOf(d.billFrom) : from.a} edit={edit} onSame={(same) => setFrom({ same, a: same ? from.a : from.a.address ? from.a : addrOf(d.billFrom) })} onChange={(p) => setFrom({ same: false, a: { ...from.a, ...p } })} />
        <Ship title="Ship to" bill="bill to" same={to.same} a={to.same ? addrOf(d.billTo) : to.a} edit={edit} onSame={(same) => setTo({ same, a: same ? to.a : to.a.address ? to.a : addrOf(d.billTo) })} onChange={(p) => setTo({ same: false, a: { ...to.a, ...p } })} />
      </Card>
      <Card title="Transport">
        {edit ? <>
          <Pick label="Transporter" value={tid} onChange={(v) => { setTid(v); setGstin(v === d.transporterId ? d.transporterGstin : ""); }} options={transporters.map((x) => ({ value: x.id, label: x.name }))} allowEmpty emptyLabel="No transporter" />
          {tid && tid === d.transporterId && canParty ? <><Field label="Transporter GSTIN" value={gstin} onChangeText={(x) => setGstin(x.toUpperCase())} autoCapitalize="characters" maxLength={15} placeholder="Leave blank if unregistered" />
            {gstin.trim() !== d.transporterGstin ? <Button kind="ghost" label="Save GSTIN" onPress={() => void saveGstin()} busy={busy} /> : null}</> : null}
          <Label>Transportation mode</Label>
          <Chips value={mode} onChange={(m) => { setMode(m); if (m === "ship") setVType("O"); }} items={EWAY_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
          {road ? <><Label>Vehicle type</Label><Chips value={vType} onChange={setVType} items={[{ value: "R", label: "Regular" }, { value: "O", label: "Over dimensional" }]} />
            <Field label="Vehicle number" value={vehicle} onChangeText={(v) => setVehicle(v.toUpperCase())} autoCapitalize="characters" placeholder="GJ05AB1234" /></> : null}
          <Field label="Distance (km)" value={km} onChangeText={(v) => setKm(v.replace(/\D/g, ""))} keyboardType="number-pad" placeholder="0" />
          <Note>0 lets the portal work it out from the pincodes.</Note>
          <Field label="LR / transport document no." value={doc} onChangeText={setDoc} autoCapitalize="characters" maxLength={30} />
          <DateInput label="Document date" value={docDate} onChange={setDocDate} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />
          {err ? <Note bad>{err}</Note> : null}
          <Button label="Save details" onPress={() => void save()} busy={busy} />
        </> : kv([["Transporter", d.transporter], ["Transporter GSTIN", d.transporterGstin], ["Mode", MODE_LABEL[d.mode]], ["Vehicle type", road ? (d.vehicleType === "O" ? "Over dimensional" : "Regular") : ""], ["Vehicle", d.vehicleNo], ["Distance", d.distanceKm ? `${d.distanceKm} km` : ""], ["LR / document no.", d.transDocNo || d.lrNo], ["Document date", d.transDocDate ? shortDate(d.transDocDate, true) : ""]])}
      </Card>
    </>
  );
}
