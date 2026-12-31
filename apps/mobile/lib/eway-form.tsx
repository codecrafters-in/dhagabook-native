import { useState, type ReactNode } from "react";
import { Linking, View } from "react-native";
import { EWAY_DOC_LABEL, EWAY_DOC_TYPES, EWAY_MODES, EWAY_SUB_TYPES, GSTIN_MESSAGES, GST_STATES, gstinProblem, type Company, type EWayAddr, type EWayBillDetail, type EWayPartA, type EWayParty } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { todoOf, tripProblem, type Todo } from "./eway-steps";
import { rupees, shortDate, todayIso } from "./format";
import { Ico } from "./icons";
import { Pair } from "./party-place-fields";
import { saveFile } from "./save-file";
import { KV, Toggle } from "./ui-items";
import { DateInput, Fold, Pick } from "./ui-sales";
import { ActionBar, Badge, Button, Card, Chips, Field, Label, Note, Screen, Txt, go, t } from "./ui";

const PORTAL = "https://ewaybillgst.gov.in";
const MODE_LABEL = { road: "Road", rail: "Train", air: "Air", ship: "Ship" } as const;
const STATES = Object.entries(GST_STATES).map(([value, n]) => ({ value, label: `${n} (${value})` }));
const line = (a: EWayAddr) => [a.address, a.place, a.pincode, a.state ? GST_STATES[a.state] ?? a.state : ""].filter(Boolean).join(", ");
const addrOf = (a: EWayAddr): EWayAddr => ({ address: a.address, place: a.place, pincode: a.pincode, state: a.state });
const docLabel = (m: EWayBillDetail["mode"]) => (m === "road" ? "LR number" : EWAY_DOC_LABEL[m][0]!.toUpperCase() + EWAY_DOC_LABEL[m].slice(1));

/** Which bill this is, at the top of every e-way bill. */
export function EwayHead({ d, badge, children }: { d: EWayBillDetail; badge: { label: string; tone: "muted" | "warn" | "good" }; children?: ReactNode }) {
  return (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
        <View style={{ flex: 1, gap: 2 }}><Txt size={18} weight="700">{d.party}</Txt><Txt size={13} tone={t.muted}>{`Bill ${d.invoice} · ${shortDate(d.invoiceDate, true)}`}</Txt><Txt size={15} weight="600">{rupees(d.total)}</Txt></View>
        <Badge label={badge.label} tone={badge.tone} />
      </View>
      {children}
    </Card>
  );
}

/** One numbered step; the number turns into a tick when there is nothing left to do in it. */
function Step({ n, title, sub, done, children }: { n: number; title: string; sub?: string; done: boolean; children?: ReactNode }) {
  return (
    <Card>
      <View accessibilityLabel={`Step ${n}: ${title}${done ? ", done" : ""}`} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View style={{ width: 28, height: 28, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: done ? t.primary : t.primaryTint }}>{done ? <Ico n="check" size={16} color={t.primaryOnColor} stroke={2.4} /> : <Txt size={14} weight="700" tone={t.primary}>{String(n)}</Txt>}</View>
        <View style={{ flex: 1 }}><Txt size={16} weight="700">{title}</Txt>{sub ? <Txt size={13} tone={t.muted}>{sub}</Txt> : null}</View>
      </View>
      {children}
    </Card>
  );
}

/** Something that stops the bill: a missing pincode is typed here, the rest opens the place where it is put right. */
function TodoRow({ todo, onSaved }: { todo: Todo; onSaved: () => void }) {
  const [v, setV] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState(""), { party, company, product, products } = todo.fix;
  async function save() {
    setBusy(true); setErr("");
    try {
      if (party) await api.patch(`/parties/${party}`, { pincode: v });
      else { const c = await api.get<Company>("/company"); await api.put("/company", { ...c, pincode: v }); }
      onSaved();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const open = party ? { label: "Open the party", to: `/party/edit?id=${party}` } : company ? { label: "Open company details", to: "/settings?section=company" } : product ? { label: "Open the product", to: `/product/edit?id=${product}` } : products ? { label: "Open products", to: "/catalog" } : null;
  return (
    <View style={{ gap: 8, padding: 12, borderRadius: 12, borderWidth: 1, borderColor: t.alert }}>
      <Txt size={14} weight="600" tone={t.alert}>{todo.text}</Txt>
      {todo.pin ? <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Field accessibilityLabel={todo.text} value={v} onChangeText={(x) => setV(x.replace(/\D/g, "").slice(0, 6))} keyboardType="number-pad" placeholder="Pincode" /></View>
        <View style={{ width: 96 }}><Button kind="ghost" label="Save" onPress={() => void save()} busy={busy} disabled={v.length !== 6} /></View>
      </View> : open ? <Button kind="ghost" label={open.label} onPress={() => go(open.to)} /> : null}
      {err ? <Note bad>{err}</Note> : null}
    </View>
  );
}

const Place = ({ label, p, a }: { label: string; p: EWayParty; a: EWayAddr }) => (
  <View style={{ gap: 2 }}><Label>{label}</Label><Txt size={15} weight="600">{p.name || "Name not set"}</Txt><Txt size={13} tone={t.muted}>{line(a) || "No address"}</Txt>{p.gstin ? <Txt size={13} tone={t.muted}>{`GSTIN ${p.gstin}`}</Txt> : null}</View>
);

interface Other { on: boolean; a: EWayAddr }
/** Off for nearly everyone: the goods leave from, or go to, a place that is not the one on the bill. */
function OtherPlace({ label, name, v, start, onChange }: { label: string; name: string; v: Other; start: EWayAddr; onChange: (v: Other) => void }) {
  const put = (p: Partial<EWayAddr>) => onChange({ on: true, a: { ...v.a, ...p } });
  return (
    <View style={{ gap: 10 }}>
      <Toggle label={label} value={v.on} onChange={(on) => onChange({ on, a: on && !v.a.address ? start : v.a })} />
      {v.on ? <>
        <Field label="Address" accessibilityLabel={`${name} address`} value={v.a.address} onChangeText={(address) => put({ address })} autoCapitalize="words" />
        <Pair a={<Field label="City" accessibilityLabel={`${name} city`} value={v.a.place} onChangeText={(place) => put({ place })} autoCapitalize="words" />} b={<Field label="Pincode" accessibilityLabel={`${name} pincode`} value={v.a.pincode} onChangeText={(x) => put({ pincode: x.replace(/\D/g, "").slice(0, 6) })} keyboardType="number-pad" />} />
        <Pick label="State" value={v.a.state} onChange={(state) => put({ state })} options={STATES} placeholder="Choose state" />
      </> : null}
    </View>
  );
}

/**
 * A pending e-way bill in three steps: who carries the goods, are the addresses right, and the number the government website gives.
 * What is the same on nearly every bill waits under "More details". One button at the bottom always says what comes next.
 */
export function EwayDraft({ d, transporters, right, edit, loading, onChanged, onNumber, children }: { d: EWayBillDetail; transporters: { id: string; name: string }[]; right?: ReactNode; edit: boolean; /** The checks are being read again after a save. */ loading: boolean; onChanged: () => void; /** Type in the number of the portal. */ onNumber: () => void; /** Sheets and dialogs. */ children?: ReactNode }) {
  const canParty = useAccess().can("parties", "edit");
  const [f, setF] = useState({ docType: d.docType, sub: String(d.subType), tid: d.transporterId ?? "", mode: d.mode, vType: d.vehicleType, vehicle: d.vehicleNo, km: String(d.distanceKm || ""), doc: d.transDocNo || d.lrNo, docDate: d.transDocDate ?? "" });
  const [from, setFrom] = useState<Other>({ on: d.shipFromSet, a: addrOf(d.shipFrom) }), [to, setTo] = useState<Other>({ on: d.shipToSet, a: addrOf(d.shipTo) });
  const [gstin, setGstin] = useState<string | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [note, setNote] = useState("");
  const set = (p: Partial<typeof f>) => { setErr(""); setNote(""); setF((o) => ({ ...o, ...p })); };
  const body = { docType: f.docType, subType: Number(f.sub), shipFrom: from.on ? from.a : null, shipTo: to.on ? to.a : null, transporterId: f.tid || null, mode: f.mode, vehicleType: f.vType, vehicleNo: f.vehicle.trim(), distanceKm: Math.round(Number(f.km) || 0), transDocNo: f.doc.trim(), transDocDate: f.docDate || null };
  const now = JSON.stringify(body), [kept, setKept] = useState(now), dirty = now !== kept;
  const drives = f.mode === "road" || f.mode === "ship", bad = tripProblem({ mode: f.mode, vehicleNo: f.vehicle, transporterId: f.tid, distance: f.km, docNo: f.doc, docDate: f.docDate });
  const todos = d.issues.map(todoOf), of = (s: Todo["step"]) => todos.filter((x) => x.step === s);
  // Until the vehicle is saved the server still asks for it; only what is wrong with saved details is shown.
  const trip = dirty || bad || loading ? [] : of("transport"), others = todos.filter((x) => x.step !== "transport"), ready = !dirty && !bad && !loading && todos.length === 0;

  async function save() {
    if (bad) return setErr(bad);
    for (const [x, name] of [[from, "Pick-up place"], [to, "Delivery place"]] as const) if (x.on && x.a.pincode.length !== 6) return setErr(`${name}: the pincode has 6 digits.`);
    setBusy(true); setErr("");
    try { await api.patch(`/e-way-bills/${d.id}`, body); setKept(now); setNote("Saved."); onChanged(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  async function saveGstin() {
    const g = (gstin ?? "").trim(), wrong = g ? gstinProblem(g) : null; if (wrong) return setErr(GSTIN_MESSAGES[wrong]);
    setBusy(true); setErr("");
    try { await api.patch(`/parties/${f.tid}`, { gstin: g }); setGstin(null); setNote("Transporter's GST number saved."); onChanged(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  async function file() {
    setBusy(true); setErr("");
    try { await saveFile(`EWB-${d.invoice.replace(/[^\w-]+/g, "-")}.json`, JSON.stringify(await api.get<EWayPartA>(`/e-way-bills/${d.id}/part-a`), null, 2), "application/json"); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const paper = <Pair a={<Field label={docLabel(f.mode)} value={f.doc} onChangeText={(doc) => set({ doc })} autoCapitalize="characters" maxLength={30} />} b={<DateInput label="Its date" value={f.docDate} onChange={(docDate) => set({ docDate })} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />} />;
  const mine = f.tid && f.tid === d.transporterId && canParty;

  if (!edit) return <Screen title="e-Way bill" back="/gst/eway" right={right}><EwayHead d={d} badge={{ label: "Pending", tone: "warn" }} /><EwayView d={d} />{children}</Screen>;
  return (
    <Screen title="e-Way bill" back="/gst/eway" right={right}
      bottom={<View style={{ backgroundColor: t.surface }}>{err ? <View style={{ paddingHorizontal: 12, paddingTop: 10 }}><Note bad>{err}</Note></View> : null}<ActionBar>{ready ? <Button label="I have the e-way bill number" onPress={onNumber} /> : dirty || bad || loading ? <Button label="Save and continue" busy={busy || loading} onPress={() => void save()} /> : <Button label="First fix what is marked in red" disabled onPress={() => undefined} />}</ActionBar></View>}>
      <EwayHead d={d} badge={{ label: "Pending", tone: "warn" }} />
      {note ? <Note>{note}</Note> : null}

      <Step n={1} title="Who carries the goods?" sub={f.mode === "road" ? "Write the vehicle number. If you do not know it yet, choose the transporter." : undefined} done={!bad && trip.length === 0}>
        {drives ? <Field label="Vehicle number" value={f.vehicle} onChangeText={(v) => set({ vehicle: v.toUpperCase() })} autoCapitalize="characters" autoCorrect={false} maxLength={20} placeholder="GJ05AB1234" /> : null}
        <Pick label="Transporter" value={f.tid} onChange={(tid) => { setGstin(null); set({ tid }); }} options={transporters.map((x) => ({ value: x.id, label: x.name }))} allowEmpty emptyLabel="None, our own vehicle" placeholder="None, our own vehicle" />
        {f.mode === "road" ? null : paper}
        <Field label="Distance in km" value={f.km} onChangeText={(v) => set({ km: v.replace(/\D/g, "").slice(0, 4) })} keyboardType="number-pad" placeholder="Leave empty if you do not know" />
        {trip.map((x) => <TodoRow key={x.text} todo={x} onSaved={onChanged} />)}
      </Step>

      <Step n={2} title="Check the addresses and goods" done={others.length === 0}>
        <Place label="From" p={d.billFrom} a={from.on ? from.a : addrOf(d.billFrom)} />
        <Place label="To" p={d.billTo} a={to.on ? to.a : addrOf(d.billTo)} />
        {others.map((x) => <TodoRow key={x.text} todo={x} onSaved={() => { setNote("Pincode saved."); onChanged(); }} />)}
        <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10, gap: 10 }}>
          <OtherPlace label="Goods leave from another place" name="Pick-up" v={from} start={addrOf(d.billFrom)} onChange={(v) => { setErr(""); setFrom(v); }} />
          <OtherPlace label="Goods go to another address" name="Delivery" v={to} start={addrOf(d.billTo)} onChange={(v) => { setErr(""); setTo(v); }} />
        </View>
      </Step>

      <Fold title="More details" summary={`${MODE_LABEL[f.mode]} · ${EWAY_DOC_TYPES[f.docType]} · usually no change needed`}>
        <Label>Goods go by</Label>
        <Chips value={f.mode} onChange={(mode) => set({ mode, ...(mode === "ship" ? { vType: "O" as const } : {}) })} items={EWAY_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
        {drives ? <><Label>Vehicle size</Label><Chips value={f.vType} onChange={(vType) => set({ vType })} items={[{ value: "R", label: "Normal" }, { value: "O", label: "Extra large load" }]} /></> : null}
        {f.mode === "road" ? paper : null}
        {mine ? <><Field label="Transporter's GST number" value={gstin ?? d.transporterGstin} onChangeText={(x) => { setErr(""); setGstin(x.toUpperCase()); }} autoCapitalize="characters" maxLength={15} placeholder="Leave empty if they have none" />
          {gstin !== null && gstin.trim() !== d.transporterGstin ? <Button kind="ghost" label="Save GST number" onPress={() => void saveGstin()} busy={busy} /> : null}</> : null}
        <Pick label="Type of bill" value={f.docType} onChange={(v) => set({ docType: v as "INV" })} options={Object.entries(EWAY_DOC_TYPES).map(([value, label]) => ({ value, label }))} />
        <Pick label="Reason for sending" value={f.sub} onChange={(sub) => set({ sub })} options={Object.entries(EWAY_SUB_TYPES).map(([value, label]) => ({ value, label: value === "1" ? "Sale (supply)" : label }))} />
      </Fold>

      <Step n={3} title="Get the number from the government website" sub={ready ? "Make the e-way bill there: upload this file, or type the details. Then come back and enter its 12-digit number." : "Opens when steps 1 and 2 are done."} done={false}>
        {ready ? <><Button kind="ghost" icon="share" label="Get the file to upload" busy={busy} onPress={() => void file()} /><Button kind="ghost" label="Open the e-way bill website" onPress={() => void Linking.openURL(PORTAL)} /></> : null}
      </Step>
      {children}
    </Screen>
  );
}

/** What a generated or cancelled e-way bill holds: only to read. */
export function EwayView({ d }: { d: EWayBillDetail }) {
  const rows: [string, string][] = [["Vehicle", d.vehicleNo], ["Transporter", d.transporter], ["Transporter's GST number", d.transporterGstin], ["Goes by", MODE_LABEL[d.mode]], ["Vehicle size", d.vehicleType === "O" ? "Extra large load" : ""], ["Distance", d.distanceKm ? `${d.distanceKm} km` : ""], [docLabel(d.mode), d.transDocNo || d.lrNo], ["Its date", d.transDocDate ? shortDate(d.transDocDate, true) : ""]];
  return (
    <>
      <Card title="Transport">{rows.filter(([, v]) => v).map(([k, v]) => <KV key={k} k={k} v={v} />)}</Card>
      <Card title="Addresses"><Place label="From" p={d.billFrom} a={d.shipFrom} /><Place label="To" p={d.billTo} a={d.shipTo} /></Card>
    </>
  );
}
