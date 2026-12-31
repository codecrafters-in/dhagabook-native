import { useState } from "react";
import { View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { EWAY_CANCEL_REASONS, EWAY_EXTEND_REASONS, EWAY_PARTB_REASONS, EWAY_STAGES, ewayMaxDays, vehicleNoProblem, type EWayBillDetail } from "@dhagabook/shared";
import { toArchive } from "../../../lib/archive-words";
import { useAccess } from "../../../lib/access";
import { api } from "../../../lib/client";
import { useLoad } from "../../../lib/hooks";
import { friendlyError } from "../../../lib/errors";
import { shortDate, todayIso } from "../../../lib/format";
import { plusDays } from "../../../lib/sales-calc";
import { EwayDraft, EwayHead, EwayView } from "../../../lib/eway-form";
import { useLookups } from "../../../lib/sales-data";
import { ActionSheet, ConfirmSheet } from "../../../lib/sheets";
import { DateInput, Pick, Sheet } from "../../../lib/ui-sales";
import { ActionBar, Async, Button, Card, Field, IconButton, Note, Screen, Txt, go, t } from "../../../lib/ui";

const REASONS = (o: Record<number, string>) => Object.entries(o).map(([v, l]) => ({ value: v, label: l }));
type Dlg = "gen" | "cancel" | "reset" | "delete" | "partb" | "extend" | null;

/** One e-way bill. A pending one is filled step by step; a generated one shows what the driver needs, with what can still be done to it. */
export default function EwayBill() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<EWayBillDetail>(`/e-way-bills/${id}`), [id]);
  const lk = useLookups(), can = useAccess().can, d = load.data, [menu, setMenu] = useState(false);
  const [dlg, setDlg] = useState<Dlg>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const run = async (f: () => Promise<unknown>, msg: string) => { setError(""); setNote(""); try { await f(); load.reload(); setNote(msg); } catch (x) { setError(friendlyError(x)); throw x; } };
  if (!d) return <Screen title="e-Way bill" back="/gst/eway"><Async load={load}>{() => null}</Async></Screen>;

  const live = d.status === "active" || d.status === "done", edit = can("sales", "edit"), right = <IconButton glyph="more" label="More" onPress={() => setMenu(true)} />;
  const sheets = (
    <>
      <ActionSheet visible={menu} title={`Bill ${d.invoice}`} onClose={() => setMenu(false)} actions={[
        { label: "Open the bill", onPress: () => go(`/invoice/${d.docId}`) },
        ...(edit && d.status === "cancelled" ? [{ label: "Reset to pending", onPress: () => setDlg("reset") }] : []),
        ...(edit && live ? [{ label: "Cancel e-way bill", danger: true, onPress: () => setDlg("cancel") }] : []),
        ...(d.status === "draft" && can("sales", "delete") ? [{ label: "Delete", danger: true, onPress: () => setDlg("delete") }] : []),
      ]} />
      <GenSheet key={`${d.distanceKm}${d.vehicleType}`} open={dlg === "gen"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/number`, b), "The e-way bill is ready. Send this number with the goods.")} />
      <PartBSheet open={dlg === "partb"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/part-b`, b), "Vehicle updated here. Change it on the e-way bill website too.")} />
      <ExtendSheet open={dlg === "extend"} d={d} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/extend`, b), "New date saved here. Extend it on the e-way bill website too.")} />
      <CancelSheet open={dlg === "cancel"} onClose={() => setDlg(null)} onDone={(b) => run(() => api.post(`/e-way-bills/${id}/cancel`, b), "Cancelled here.")} />
      <ConfirmSheet visible={dlg === "reset"} onClose={() => setDlg(null)} title="Reset to pending?" message="The e-way bill goes back to Pending so it can be made again." confirmLabel="Reset" danger={false} onConfirm={() => run(() => api.post(`/e-way-bills/${id}/reset`, {}), "Back to pending.")} />
      <ConfirmSheet visible={dlg === "delete"} onClose={() => setDlg(null)} title="Delete this pending e-way bill?" message={toArchive()} confirmLabel="Delete" onConfirm={async () => { await api.del(`/e-way-bills/${id}`); router.replace(`/invoice/${d.docId}`); }} />
    </>
  );
  if (d.status === "draft") return <EwayDraft key={d.id} d={d} transporters={lk.data?.transporters ?? []} right={right} edit={edit} loading={load.loading} onChanged={load.reload} onNumber={() => setDlg("gen")}>{sheets}</EwayDraft>;
  return (
    <Screen title="e-Way bill" back="/gst/eway" refresh={load} right={right}
      bottom={live && edit ? <ActionBar><Button kind="ghost" label="Change vehicle" onPress={() => setDlg("partb")} /><Button label="Extend date" onPress={() => setDlg("extend")} /></ActionBar> : undefined}>
      <EwayHead d={d} badge={{ label: EWAY_STAGES[d.status], tone: live ? "good" : "muted" }}>
        <View style={{ gap: 2 }}><Txt size={13} tone={t.muted}>e-Way bill number</Txt><Txt size={22} weight="700">{d.billNo.replace(/(\d{4})(?=\d)/g, "$1 ")}</Txt></View>
        {d.validTill ? <Txt size={14}>{`Valid till ${shortDate(d.validTill, true)}`}</Txt> : null}
        {d.status === "cancelled" ? <Txt size={13} tone={t.alert}>{`Cancelled: ${EWAY_CANCEL_REASONS[d.cancelReason as 1] ?? ""} ${d.cancelRemarks}`}</Txt> : null}
      </EwayHead>
      {error ? <Note bad>{error}</Note> : null}
      {note ? <Note>{note}</Note> : null}
      <EwayView d={d} />
      {d.history.length > 0 ? <Card title="History">{d.history.map((h) => <Txt key={h.id} size={13}>{`${h.kind === "part_b" ? "Vehicle" : "Extended"} ${h.vehicleNo || h.fromPlace}${h.validTill ? ` till ${shortDate(h.validTill)}` : ""}`}</Txt>)}</Card> : null}
      {sheets}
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
  const most = ewayMaxDays(d.distanceKm, d.vehicleType), usual = d.distanceKm > 0 ? most : 1;
  const [till, setTill] = useState(plusDays(todayIso(), usual));
  return (
    <SheetForm open={open} title="Enter the e-way bill number" label="Save" onClose={onClose}
      onSubmit={() => (/^\d{12}$/.test(no.trim()) ? date > todayIso() ? "The date cannot be in the future." : till < date ? "Valid till cannot be before the date it was made." : till > plusDays(date, most) ? `For this distance the bill is valid for ${most} ${most === 1 ? "day" : "days"} at most.` : onDone({ billNo: no.trim(), ewayDate: date, validTill: till }) : "The e-way bill number has 12 digits.")}>
      <Note>Copy these from the e-way bill you made on the government website.</Note>
      <Field label="12-digit number" value={no} onChangeText={(v) => setNo(v.replace(/\D/g, "").slice(0, 12))} keyboardType="number-pad" />
      <DateInput label="Made on" value={date} onChange={(x) => { setDate(x); setTill(plusDays(x, usual)); }} from={todayIso()} quick={[{ label: "Today", days: 0 }]} />
      <DateInput label="Valid till" value={till} onChange={setTill} from={date} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }, { label: "7 days", days: 7 }]} />
      {d.distanceKm > 0 ? <Note>{`${d.distanceKm} km: valid for up to ${most} ${most === 1 ? "day" : "days"}.`}</Note> : null}
    </SheetForm>
  );
}

function PartBSheet({ open, d, onClose, onDone }: { open: boolean; d: EWayBillDetail; onClose: () => void; onDone: (b: object) => Promise<void> }) {
  const [v, setV] = useState(d.vehicleNo);
  const [reason, setReason] = useState("4");
  const [rem, setRem] = useState("");
  return (
    <SheetForm open={open} title="Change vehicle" label="Update" onClose={onClose} onSubmit={() => (!v.trim() ? "Enter the vehicle number." : vehicleNoProblem(v) ?? onDone({ vehicleNo: v.trim(), reason: Number(reason), remarks: rem.trim() }))}>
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
    <SheetForm open={open} title="Extend the date" label="Save" onClose={onClose}
      onSubmit={() => { const n = Math.round(Number(km) || 0); return n < 1 ? "Enter the distance still to go." : !at.trim() ? "Say where the goods are now." : n > 4000 ? "Distance is at most 4000 km." : onDone({ validTill: till, remainingKm: n, fromPlace: at.trim(), reason: Number(reason), remarks: rem.trim() }); }}>
      <DateInput label="New valid till" value={till} onChange={setTill} from={todayIso()} quick={[{ label: "1 day", days: 1 }, { label: "3 days", days: 3 }]} />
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
