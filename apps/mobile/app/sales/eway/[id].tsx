import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { EWAY_CANCEL_REASONS, EWAY_EXTEND_REASONS, EWAY_PARTB_REASONS, EWAY_STAGES, ewayMaxDays, vehicleNoProblem, type EWayBillDetail } from "@dhagabook/shared";
import { toArchive } from "../../../lib/archive-words";
import { api } from "../../../lib/client";
import { useLoad } from "../../../lib/hooks";
import { friendlyError } from "../../../lib/errors";
import { shortDate, todayIso } from "../../../lib/format";
import { plusDays } from "../../../lib/sales-calc";
import { EwayForm, EwayIssueRow } from "../../../lib/eway-form";
import { useLookups } from "../../../lib/sales-data";
import { ActionSheet, ConfirmSheet } from "../../../lib/sheets";
import { DateInput, Pick, Sheet } from "../../../lib/ui-sales";
import { ActionBar, Async, Badge, Button, Card, Field, IconButton, Note, Screen, Txt, go, t } from "../../../lib/ui";

const REASONS = (o: Record<number, string>) => Object.entries(o).map(([v, l]) => ({ value: v, label: l }));
type Dlg = "gen" | "cancel" | "reset" | "delete" | "partb" | "extend" | null;

/** One e-way bill: fill the transport details, then mark it generated with the number the portal gave (same calls as the web page). */
export default function EwayBill() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<EWayBillDetail>(`/e-way-bills/${id}`), [id]);
  const lk = useLookups(), now = load.data, [menu, setMenu] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const run = async (f: () => Promise<unknown>, msg: string) => { setError(""); setNote(""); try { await f(); load.reload(); setNote(msg); } catch (x) { setError(friendlyError(x)); throw x; } };

  return (
    <Screen title="e-Way bill" back="/gst/eway" refresh={load} right={now ? <IconButton glyph="more" label="More" onPress={() => setMenu(true)} /> : undefined}
      bottom={!now || now.status === "cancelled" ? undefined : <ActionBar>{now.status === "draft" ? <Button label="Mark as generated" onPress={() => setDlg("gen")} disabled={now.issues.length > 0} /> : [<Button key="b" kind="ghost" label="Update vehicle" onPress={() => setDlg("partb")} />, <Button key="e" label="Extend validity" onPress={() => setDlg("extend")} />]}</ActionBar>}>
      <ActionSheet visible={menu} title={now ? `Invoice ${now.invoice}` : undefined} onClose={() => setMenu(false)} actions={now ? [
        { label: "Open the bill", onPress: () => go(`/invoice/${now.docId}`) },
        ...(now.status === "cancelled" ? [{ label: "Reset to pending", onPress: () => setDlg("reset") }] : []),
        ...(now.status === "active" || now.status === "done" ? [{ label: "Cancel e-way bill", danger: true, onPress: () => setDlg("cancel") }] : []),
        ...(now.status === "draft" ? [{ label: "Delete", danger: true, onPress: () => setDlg("delete") }] : []),
      ] : []} />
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
            {edit && d.issues.length > 0 ? <Card title="Fix these first">{d.issues.map((i) => <EwayIssueRow key={i.t} issue={i} onSaved={() => { setNote("Pincode saved."); load.reload(); }} />)}</Card> : null}
            <EwayForm key={JSON.stringify([d.docType, d.subType, d.shipFromSet, d.shipToSet, d.shipFrom, d.shipTo, d.transporterId, d.transporterGstin, d.mode, d.vehicleType, d.vehicleNo, d.distanceKm, d.transDocNo, d.transDocDate, d.status])} d={d} edit={edit} transporters={lk.data?.transporters ?? []} onSave={(b) => run(() => api.patch(`/e-way-bills/${id}`, b), "Saved.")} onSaved={(m) => { setNote(m); load.reload(); }} />
            {d.history.length > 0 ? <Card title="History">{d.history.map((h) => <Txt key={h.id} size={13}>{`${h.kind === "part_b" ? "Vehicle" : "Extended"} ${h.vehicleNo || h.fromPlace}${h.validTill ? ` till ${shortDate(h.validTill)}` : ""}`}</Txt>)}</Card> : null}
            <GenSheet open={dlg === "gen"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/number`, b), "Marked as generated.")} />
            <PartBSheet open={dlg === "partb"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/part-b`, b), "Vehicle updated.")} />
            <ExtendSheet open={dlg === "extend"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/extend`, b), "Validity extended.")} />
            <CancelSheet open={dlg === "cancel"} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/cancel`, b), "Cancelled.")} />
            <ConfirmSheet visible={dlg === "reset"} onClose={() => setDlg(null)} title="Reset to pending?" message="The e-way bill goes back to Pending so it can be made again." confirmLabel="Reset" danger={false} onConfirm={() => run(() => api.post(`/e-way-bills/${id}/reset`, {}), "Back to pending.")} />
            <ConfirmSheet visible={dlg === "delete"} onClose={() => setDlg(null)} title="Delete this pending e-way bill?" message={toArchive()} confirmLabel="Delete" onConfirm={() => run(() => api.del(`/e-way-bills/${id}`), "Deleted.").then(() => go(`/invoice/${d.docId}`))} />
          </>
        );
      }}</Async>
    </Screen>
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

function GenSheet({ open, d, onClose, onDone }: { open: boolean; d: EWayBillDetail; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [no, setNo] = useState("");
  const [date, setDate] = useState(todayIso());
  const [till, setTill] = useState(plusDays(todayIso(), 1));
  const most = ewayMaxDays(d.distanceKm, d.vehicleType);
  return (
    <SheetForm open={open} title="Mark as generated" label="Save" onClose={onClose}
      onSubmit={() => (/^\d{12}$/.test(no.trim()) ? till < date ? "Valid upto cannot be before the e-way bill date." : till > plusDays(date, most) ? `For this distance the bill is valid for ${most} ${most === 1 ? "day" : "days"} at most.` : onDone({ billNo: no.trim(), ewayDate: date, validTill: till }) : "The e-way bill number has 12 digits.")}>
      <Note>Enter what the e-way bill portal gave you.</Note>
      <Field label="e-Way bill number (12 digits)" value={no} onChangeText={(v) => setNo(v.replace(/\D/g, "").slice(0, 12))} keyboardType="number-pad" />
      <DateInput label="e-Way bill date" value={date} onChange={setDate} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />
      <DateInput label="Valid upto" value={till} onChange={setTill} from={date} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }, { label: "7 days", days: 7 }]} />
      {d.distanceKm > 0 ? <Note>{`${d.distanceKm} km: valid for up to ${most} ${most === 1 ? "day" : "days"}.`}</Note> : null}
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
  const [till, setTill] = useState(d.validTill ? plusDays(d.validTill.slice(0, 10), 1) /* it comes with a time */ : plusDays(todayIso(), 1));
  const [km, setKm] = useState("");
  const [at, setAt] = useState(d.fromPlace);
  const [reason, setReason] = useState("5");
  const [rem, setRem] = useState("");
  return (
    <SheetForm open={open} title="Extend validity" label="Extend" onClose={onClose}
      onSubmit={() => { const n = Math.round(Number(km) || 0); return n < 1 ? "Enter the distance still to go." : !at.trim() ? "Say where the goods are now." : n > 4000 ? "Distance is at most 4000 km." : onDone({ validTill: till, remainingKm: n, fromPlace: at.trim(), reason: Number(reason), remarks: rem.trim() }); }}>
      <DateInput label="New valid upto" value={till} onChange={setTill} from={todayIso()} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }]} />
      <Field label="Distance still to go (km)" value={km} onChangeText={(x) => setKm(x.replace(/\D/g, ""))} keyboardType="number-pad" />
      {Number(km) > 0 ? <Note>{`Up to ${ewayMaxDays(Number(km), d.vehicleType)} day(s) for this distance.`}</Note> : null}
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
