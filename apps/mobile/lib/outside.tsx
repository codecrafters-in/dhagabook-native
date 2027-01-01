import { useState } from "react";
import { Pressable, View } from "react-native";
import type { WorkOrderRow } from "@dhagabook/shared";
import { fmtQty } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { rupees, shortDate, todayIso } from "./format";
import { num } from "./prod-logic";
import { leftToSend, sendError, type Step } from "./recipe-logic";
import { PartyDropdown, type PickedParty } from "./sales-party-picker";
import { ConfirmSheet } from "./sheets";
import { Button, Chips, Field, Note, Txt, go, t } from "./ui";
import { DateField, SheetFrame } from "./ui-forms";

type Place = Pick<Step, "outside" | "jobPartyId" | "jobParty" | "jobRate">;
/** Is a step done by our own people, or sent to a job worker? */
export function StepPlace({ value: x, onChange }: { value: Place; onChange: (p: Partial<Place>) => void }) {
  return (
    <View style={{ gap: 10 }}>
      <Chips value={x.outside ? "out" : "in"} onChange={(v) => onChange({ outside: v === "out" })} items={[{ value: "in", label: "In my place" }, { value: "out", label: "Outside (job work)" }]} />
      {x.outside ? <>
        <PartyDropdown kind="vendor" label="Party (or choose when sending)" none="Choose when sending" value={x.jobPartyId ? { id: x.jobPartyId, name: x.jobParty } : null} onChange={(p) => onChange({ jobPartyId: p?.id ?? "", jobParty: p?.name ?? "" })} />
        <Field label="Job rate for one (optional)" value={x.jobRate} onChangeText={(jobRate) => onChange({ jobRate })} keyboardType="decimal-pad" />
      </> : null}
    </View>
  );
}

/** What went out for a step and what came back, one box for each party. */
export function OutsideJobs({ w }: { w: WorkOrderRow }) {
  return <>{(w.jobs ?? []).map((j) => {
    const late = j.left > 0 && !!j.dueDate && j.dueDate < todayIso();
    return (
      <Pressable key={j.id} accessibilityRole="button" onPress={() => go(`/jobwork/${j.id}`)} style={{ backgroundColor: t.bg, borderRadius: 12, padding: 12, gap: 2 }}>
        <Txt size={14} weight="700">{j.party}<Txt size={13} weight="600" tone={t.primary}>  {j.number}</Txt></Txt>
        <Txt size={13} tone={t.muted}>Sent {fmtQty(j.sent)} · back {fmtQty(j.good)}{j.rejected > 0 ? ` · rejected ${fmtQty(j.rejected)}` : ""}{j.charge > 0 ? ` · charge ${rupees(j.charge)}` : ""}</Txt>
        {j.left > 0 ? <Txt size={13} weight="600" tone={late ? t.alert : t.ink}>{fmtQty(j.left)} {w.unit} with them{j.dueDate ? `, ${late ? "late, was due" : "due"} ${shortDate(j.dueDate)}` : ""}</Txt> : null}
      </Pressable>
    );
  })}</>;
}

/** Send a step out, receive it back, or undo the last of these. No PIN: nobody here does this work. */
export function OutsideButtons({ w, onChange }: { w: WorkOrderRow; onChange: () => void }) {
  const a = useAccess(), [send, setSend] = useState(false), [undo, setUndo] = useState(false);
  if (!a.can("production", "edit") || w.status === "waiting" || w.planStatus === "cancelled") return null;
  const jobs = w.jobs ?? [], open = w.status !== "done", out = jobs.filter((j) => j.left > 0), entered = jobs.some((j) => j.entries > 0);
  const cell = { flexGrow: 1, minWidth: 130 } as const;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
      {open ? out.map((j) => <View key={j.id} style={cell}><Button label={out.length > 1 ? `Receive from ${j.party}` : "Receive back"} onPress={() => go(`/jobwork/receive?id=${j.id}&from=${w.planId}`)} /></View>) : null}
      {open && leftToSend(w) > 0 ? <View style={cell}><Button kind={jobs.length ? "ghost" : "primary"} label={jobs.length ? "Send the rest" : "Send to party"} onPress={() => setSend(true)} /></View> : null}
      {jobs.length ? <View style={cell}><Button kind="ghost" label="Undo" onPress={() => setUndo(true)} /></View> : null}
      {send ? <SendSheet w={w} onClose={() => setSend(false)} onDone={() => { setSend(false); onChange(); }} /> : null}
      <ConfirmSheet visible={undo} danger={false} title={entered ? "Take back the last receipt?" : `Undo sending ${w.name}?`} confirmLabel={entered ? "Take back" : "Undo sending"} onClose={() => setUndo(false)}
        message={entered ? "The last thing entered as received is taken off, with its job charge." : "The job work is cancelled, and the step can be sent again."} onConfirm={async () => { await api.post(`/work-orders/${w.id}/undo`, {}); onChange(); }} />
    </View>
  );
}

function SendSheet({ w, onClose, onDone }: { w: WorkOrderRow; onClose: () => void; onDone: () => void }) {
  const left = leftToSend(w), [party, setParty] = useState<PickedParty | null>(w.jobPartyId && !w.jobs.length ? { id: w.jobPartyId, name: w.jobParty } : null);
  const [f, setF] = useState({ qty: String(left), rate: w.jobRate ? String(w.jobRate) : "", dueDate: "", vehicleNo: "", note: "" }), [err, setErr] = useState(""), [busy, setBusy] = useState(false), n = num(f.qty);
  const save = async () => {
    const bad = party ? sendError(f.qty, left, w.unit) : "Choose who does this work.";
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try { await api.post(`/work-orders/${w.id}/send`, { partyId: party!.id, qty: n, rate: num(f.rate), dueDate: f.dueDate || null, vehicleNo: f.vehicleNo.trim(), note: f.note.trim() }); onDone(); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  };
  return (
    <SheetFrame visible title={`Send for ${w.name}`} onClose={onClose}>
      <Note>{w.item} · {w.planNumber}{w.uses.length ? `\nWith ${w.uses.map((u) => `${u.name} ${u.qty} ${u.unit}`).join(", ")}` : ""}</Note>
      {w.short.length ? <Note bad>Not enough in stock: {w.short.join(", ")}.</Note> : null}
      <PartyDropdown kind="vendor" label="Party (job worker)" value={party} onChange={setParty} />
      <Field label={`How many to send (${w.unit})`} value={f.qty} onChangeText={(qty) => setF({ ...f, qty })} keyboardType="decimal-pad" />
      {n > 0 && n < left ? <Note>{fmtQty(left - n)} {w.unit} stay, to send later or to another party.</Note> : null}
      <Field label={`Job rate per ${w.unit} (optional)`} value={f.rate} onChangeText={(rate) => setF({ ...f, rate })} keyboardType="decimal-pad" />
      {n > 0 && num(f.rate) > 0 ? <Note>About {rupees(n * num(f.rate))} for this lot.</Note> : null}
      <DateField label="Expected back (optional)" value={f.dueDate} onChange={(dueDate) => setF({ ...f, dueDate })} optional quick={[7, 15, 30]} />
      <Field label="Vehicle number (optional)" value={f.vehicleNo} onChangeText={(vehicleNo) => setF({ ...f, vehicleNo })} maxLength={20} placeholder="GJ05AB1234" autoCapitalize="characters" />
      <Field label="Note on the challan (optional)" value={f.note} onChangeText={(note) => setF({ ...f, note })} maxLength={300} autoCapitalize="sentences" />
      <Note>A job work with its challan is made by itself.{w.planStatus === "planned" ? " This starts the order, so its materials go out of stock now." : ""}</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Send" busy={busy} onPress={() => void save()} />
    </SheetFrame>
  );
}
