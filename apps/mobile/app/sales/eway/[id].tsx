import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { EWAY_CANCEL_REASONS, EWAY_EXTEND_REASONS, EWAY_MODES, EWAY_PARTB_REASONS, EWAY_STAGES, ewayMaxDays, vehicleNoProblem, type EWayBillDetail } from "@dhagabook/shared";
import { api } from "../../../lib/client";
import { useLoad } from "../../../lib/hooks";
import { friendlyError } from "../../../lib/errors";
import { shortDate, todayIso } from "../../../lib/format";
import { plusDays } from "../../../lib/sales-calc";
import { useLookups } from "../../../lib/sales-data";
import { ConfirmSheet } from "../../../lib/sheets";
import { DateInput, Pick, Sheet } from "../../../lib/ui-sales";
import { Async, Badge, Button, Card, Field, Note, Screen, Txt, go, t } from "../../../lib/ui";

const MODE_LABEL = { road: "By road", rail: "Rail", air: "Air", ship: "Ship" } as const;
const REASONS = (o: Record<number, string>) => Object.entries(o).map(([v, l]) => ({ value: v, label: l }));
type Dlg = "gen" | "cancel" | "reset" | "delete" | "partb" | "extend" | null;

/** One e-way bill: fill the transport details, then mark it generated with the number the portal gave (same calls as the web page). */
export default function EwayBill() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<EWayBillDetail>(`/e-way-bills/${id}`), [id]);
  const lk = useLookups();
  const [dlg, setDlg] = useState<Dlg>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const run = async (f: () => Promise<unknown>, msg: string) => { setError(""); setNote(""); try { await f(); load.reload(); setNote(msg); } catch (x) { setError(friendlyError(x)); throw x; } };

  return (
    <Screen title="e-Way bill" back="/invoices" refresh={load}>
      <Async load={load}>{(d) => {
        const edit = d.status === "draft";
        return (
          <>
            <Card>
              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Txt size={20} weight="700">{d.billNo || "Not generated yet"}</Txt>
                <Badge label={EWAY_STAGES[d.status]} tone={d.status === "cancelled" ? "muted" : d.status === "draft" ? "warn" : "good"} />
              </View>
              <Txt size={14}>{`Invoice ${d.invoice} · ${d.party}`}</Txt>
              {d.validTill ? <Txt size={13} tone={t.muted}>{`Valid till ${shortDate(d.validTill, true)}`}</Txt> : null}
              {d.status === "cancelled" ? <Txt size={13} tone={t.alert}>{`Cancelled: ${EWAY_CANCEL_REASONS[d.cancelReason as 1] ?? ""} ${d.cancelRemarks}`}</Txt> : null}
            </Card>
            {error ? <Note bad>{error}</Note> : null}
            {note ? <Note>{note}</Note> : null}
            {edit && d.issues.length > 0 ? <Card title="Fix these first">{d.issues.map((i) => <Txt key={i.t} size={13} tone={t.alert}>{i.t}</Txt>)}<Note>Addresses and GSTIN are fixed on the web app.</Note></Card> : null}
            <Card title="From and to">
              <Txt size={13} tone={t.muted}>Bill from</Txt><Txt size={14}>{[d.billFrom.name, d.billFrom.place, d.billFrom.pincode].filter(Boolean).join(", ")}</Txt>
              <Txt size={13} tone={t.muted}>Bill to</Txt><Txt size={14}>{[d.billTo.name, d.billTo.place, d.billTo.pincode].filter(Boolean).join(", ")}</Txt>
            </Card>
            <TransportCard d={d} edit={edit} transporters={lk.data?.transporters ?? []} onSave={(b) => run(() => api.patch(`/e-way-bills/${id}`, b), "Saved.")} />
            {d.history.length > 0 ? <Card title="History">{d.history.map((h) => <Txt key={h.id} size={13}>{`${h.kind === "part_b" ? "Vehicle" : "Extended"} ${h.vehicleNo || h.fromPlace}${h.validTill ? ` till ${shortDate(h.validTill)}` : ""}`}</Txt>)}</Card> : null}
            {edit ? <Button label="Mark as generated" onPress={() => setDlg("gen")} disabled={d.issues.length > 0} /> : null}
            {d.status === "active" || d.status === "done" ? (
              <>
                <Button kind="ghost" label="Update vehicle (Part B)" onPress={() => setDlg("partb")} />
                <Button kind="ghost" label="Extend validity" onPress={() => setDlg("extend")} />
                <Button kind="danger" label="Cancel e-way bill" onPress={() => setDlg("cancel")} />
              </>
            ) : null}
            {d.status === "cancelled" ? <Button kind="ghost" label="Reset to pending" onPress={() => setDlg("reset")} /> : null}
            {edit ? <Button kind="danger" label="Delete" onPress={() => setDlg("delete")} /> : null}
            <Button kind="ghost" label="Open the invoice" onPress={() => go(`/invoice/${d.docId}`)} />

            <GenSheet open={dlg === "gen"} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/number`, b), "Marked as generated.")} />
            <PartBSheet open={dlg === "partb"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/part-b`, b), "Vehicle updated.")} />
            <ExtendSheet open={dlg === "extend"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/extend`, b), "Validity extended.")} />
            <CancelSheet open={dlg === "cancel"} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/cancel`, b), "Cancelled.")} />
            <ConfirmSheet visible={dlg === "reset"} onClose={() => setDlg(null)} title="Reset to pending?" message="The e-way bill goes back to Pending so it can be made again." confirmLabel="Reset" danger={false} onConfirm={() => run(() => api.post(`/e-way-bills/${id}/reset`, {}), "Back to pending.")} />
            <ConfirmSheet visible={dlg === "delete"} onClose={() => setDlg(null)} title="Delete this pending e-way bill?" confirmLabel="Delete" onConfirm={() => run(() => api.del(`/e-way-bills/${id}`), "Deleted.").then(() => go(`/invoice/${d.docId}`))} />
          </>
        );
      }}</Async>
    </Screen>
  );
}

function TransportCard({ d, edit, transporters, onSave }: { d: EWayBillDetail; edit: boolean; transporters: { id: string; name: string }[]; onSave: (b: object) => Promise<void> }) {
  const [tid, setTid] = useState(d.transporterId ?? "");
  const [mode, setMode] = useState<string>(d.mode);
  const [vehicle, setVehicle] = useState(d.vehicleNo);
  const [km, setKm] = useState(String(d.distanceKm || ""));
  const [doc, setDoc] = useState(d.transDocNo || d.lrNo);
  const [docDate, setDocDate] = useState(d.transDocDate ?? "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function save() {
    const bad = vehicle.trim() ? vehicleNoProblem(vehicle) : null;
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try { await onSave({ transporterId: tid || null, mode, vehicleNo: vehicle.trim(), distanceKm: Math.round(Number(km) || 0), transDocNo: doc.trim(), transDocDate: docDate || null }); } catch { /* shown above */ } finally { setBusy(false); }
  }
  if (!edit) return (
    <Card title="Transport">
      {[["Transporter", d.transporter], ["Mode", MODE_LABEL[d.mode]], ["Vehicle", d.vehicleNo], ["Distance", d.distanceKm ? `${d.distanceKm} km` : ""], ["LR / document no.", d.transDocNo || d.lrNo]].map(([k, v]) => v ? <View key={k} style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt size={13} tone={t.muted}>{k}</Txt><Txt size={14} weight="600">{v}</Txt></View> : null)}
    </Card>
  );
  return (
    <Card title="Transport">
      <Pick label="Transporter" value={tid} onChange={setTid} options={transporters.map((x) => ({ value: x.id, label: x.name }))} allowEmpty emptyLabel="No transporter" />
      <Pick label="Mode" value={mode} onChange={setMode} options={EWAY_MODES.map((m) => ({ value: m, label: MODE_LABEL[m] }))} />
      <Field label="Vehicle number" value={vehicle} onChangeText={(v) => setVehicle(v.toUpperCase())} autoCapitalize="characters" />
      <Field label="Distance (km)" value={km} onChangeText={(v) => setKm(v.replace(/\D/g, ""))} keyboardType="number-pad" />
      <Field label="LR / transport document no." value={doc} onChangeText={setDoc} autoCapitalize="characters" />
      <DateInput label="Document date" value={docDate} onChange={setDocDate} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save transport details" onPress={() => void save()} busy={busy} />
    </Card>
  );
}

function SheetForm({ open, title, onClose, onSubmit, label, children }: { open: boolean; title: string; onClose: () => void; onSubmit: () => Promise<void> | string; label: string; children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  async function go_() {
    setErr("");
    const r = onSubmit();
    if (typeof r === "string") return setErr(r);
    setBusy(true);
    try { await r; onClose(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <Sheet visible={open} title={title} onClose={onClose} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label={label} onPress={() => void go_()} busy={busy} /></View>}>{children}</Sheet>
  );
}

function GenSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [no, setNo] = useState("");
  const [date, setDate] = useState(todayIso());
  const [till, setTill] = useState(plusDays(todayIso(), 1));
  return (
    <SheetForm open={open} title="Mark as generated" label="Save" onClose={onClose}
      onSubmit={() => (/^\d{12}$/.test(no.trim()) ? till < date ? "Valid upto cannot be before the e-way bill date." : onDone({ billNo: no.trim(), ewayDate: date, validTill: till }) : "The e-way bill number has 12 digits.")}>
      <Note>Enter what the e-way bill portal gave you.</Note>
      <Field label="e-Way bill number (12 digits)" value={no} onChangeText={(v) => setNo(v.replace(/\D/g, "").slice(0, 12))} keyboardType="number-pad" />
      <DateInput label="e-Way bill date" value={date} onChange={setDate} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />
      <DateInput label="Valid upto" value={till} onChange={setTill} from={date} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }, { label: "7 days", days: 7 }]} />
    </SheetForm>
  );
}

function PartBSheet({ open, d, onClose, onDone }: { open: boolean; d: EWayBillDetail; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [v, setV] = useState(d.vehicleNo);
  const [reason, setReason] = useState("4");
  const [rem, setRem] = useState("");
  return (
    <SheetForm open={open} title="Update vehicle (Part B)" label="Update" onClose={onClose} onSubmit={() => (!v.trim() ? "Enter the vehicle number." : vehicleNoProblem(v) ?? onDone({ vehicleNo: v.trim(), reason: Number(reason), remarks: rem.trim() }))}>
      <Field label="Vehicle number" value={v} onChangeText={(x) => setV(x.toUpperCase())} autoCapitalize="characters" />
      <Pick label="Reason" value={reason} onChange={setReason} options={REASONS(EWAY_PARTB_REASONS)} />
      <Field label="Remarks (optional)" value={rem} onChangeText={setRem} maxLength={100} />
    </SheetForm>
  );
}

function ExtendSheet({ open, d, onClose, onDone }: { open: boolean; d: EWayBillDetail; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [till, setTill] = useState(d.validTill ? plusDays(d.validTill, 1) : plusDays(todayIso(), 1));
  const [km, setKm] = useState("");
  const [at, setAt] = useState(d.fromPlace);
  const [reason, setReason] = useState("5");
  const [rem, setRem] = useState("");
  return (
    <SheetForm open={open} title="Extend validity" label="Extend" onClose={onClose}
      onSubmit={() => { const n = Math.round(Number(km) || 0); return n < 1 ? "Enter the distance still to go." : !at.trim() ? "Say where the goods are now." : n > 4000 ? "Distance is at most 4000 km." : onDone({ validTill: till, remainingKm: n, fromPlace: at.trim(), reason: Number(reason), remarks: rem.trim() }); }}>
      <DateInput label="New valid upto" value={till} onChange={setTill} from={todayIso()} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }]} />
      <Field label="Distance still to go (km)" value={km} onChangeText={(x) => setKm(x.replace(/\D/g, ""))} keyboardType="number-pad" />
      {Number(km) > 0 ? <Note>{`Up to ${ewayMaxDays(Number(km))} day(s) for this distance.`}</Note> : null}
      <Field label="Where are the goods now" value={at} onChangeText={setAt} autoCapitalize="words" />
      <Pick label="Reason" value={reason} onChange={setReason} options={REASONS(EWAY_EXTEND_REASONS)} />
      <Field label="Remarks (optional)" value={rem} onChangeText={setRem} maxLength={100} />
    </SheetForm>
  );
}

function CancelSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [reason, setReason] = useState("2");
  const [rem, setRem] = useState("");
  return (
    <SheetForm open={open} title="Cancel e-way bill" label="Cancel e-way bill" onClose={onClose} onSubmit={() => onDone({ reason: Number(reason), remarks: rem.trim() })}>
      <Pick label="Reason" value={reason} onChange={setReason} options={REASONS(EWAY_CANCEL_REASONS)} />
      <Field label="Remarks (optional)" value={rem} onChangeText={setRem} maxLength={100} />
      <Note>Cancel it on the e-way bill portal as well, within 24 hours.</Note>
    </SheetForm>
  );
}
