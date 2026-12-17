import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { PaymentInfo } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate } from "../../lib/format";
import { ConfirmSheet } from "../../lib/sheets";
import { Actions, Async, Badge, Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque" | "card";
const MODES = ["cash", "upi", "bank", "cheque", "card"] as const;

/** One receipt or payment: see it, fix its date, mode or note, or cancel it (the bill it was set against becomes unpaid again). */
export default function PaymentView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<PaymentInfo>(`/payments/${id}`), [id]);
  const [editing, setEditing] = useState(false);
  const [cancel, setCancel] = useState(false);
  return (
    <Screen title="Payment" back="/payments" refresh={load}>
      <Async load={load}>{(p) => {
        const received = p.kind === "receipt";
        return editing ? <Edit p={p} onDone={() => { setEditing(false); load.reload(); }} /> : (
          <>
            <Card>
              <Txt size={13} tone={t.muted}>{p.partyName} · {shortDate(p.date, true)}</Txt>
              <Txt size={28} weight="700">{rupees(p.amount)}</Txt>
              <Txt size={13} tone={t.muted}>{received ? "Received" : "Paid"} by {p.mode}{p.number ? ` · ${p.number}` : ""}{p.reference ? ` · ref ${p.reference}` : ""}</Txt>
              {p.status === "cancelled" ? <Badge label="Cancelled" /> : null}
              {p.note ? <Txt size={13} tone={t.muted}>{p.note}</Txt> : null}
              {p.cancelReason && p.cancelReason !== "Cancelled" ? <Txt size={13} tone={t.alert}>Cancelled: {p.cancelReason}</Txt> : null}
            </Card>
            {p.status !== "cancelled" ? (
              <Actions>
                <Button kind="ghost" label="Edit details" onPress={() => setEditing(true)} />
                <Button kind="danger" label="Cancel payment" onPress={() => setCancel(true)} />
              </Actions>
            ) : null}
            <ConfirmSheet visible={cancel} onClose={() => setCancel(false)} title={`Cancel ${received ? "receipt" : "payment"} ${p.number}?`} message="The bills it was set against become unpaid again. This cannot be undone."
              confirmLabel="Cancel payment" reason={{ label: "Why are you cancelling?", required: true }}
              onConfirm={async (reason) => { await api.post(`/payments/${p.id}/cancel`, { reason }); load.reload(); }} />
          </>
        );
      }}</Async>
    </Screen>
  );
}

function Edit({ p, onDone }: { p: PaymentInfo; onDone: () => void }) {
  const [date, setDate] = useState(p.date.slice(0, 10));
  const [mode, setMode] = useState<Mode>(p.mode as Mode);
  const [reference, setReference] = useState(p.reference);
  const [note, setNote] = useState(p.note);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Write the date as yyyy-mm-dd.");
    setBusy(true); setError("");
    try { await api.put(`/payments/${p.id}`, { date, mode, reference: reference.trim(), note: note.trim(), accountId: p.accountId }); onDone(); }
    catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Txt tone={t.muted}>The amount and the bills it is set against cannot change here. Cancel it and record a new one for that.</Txt>
      <Field label="Date (yyyy-mm-dd)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Chips value={mode} onChange={setMode} items={MODES.map((m) => ({ value: m, label: m[0]!.toUpperCase() + m.slice(1) }))} />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save changes" onPress={() => void save()} busy={busy} />
      <Button kind="ghost" label="Back" onPress={onDone} />
    </>
  );
}
