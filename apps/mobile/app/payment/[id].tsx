import { usePaper } from "../../lib/archive-list";
import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { PaymentInfo } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { PartyLink } from "../../lib/doc-links";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { rupees, shortDate } from "../../lib/format";
import { Files } from "../../lib/party-parts";
import { ConfirmSheet } from "../../lib/sheets";
import { KV } from "../../lib/ui-items";
import { Actions, Async, Badge, Button, Card, Chips, Field, Note, Row, Screen, Txt, t } from "../../lib/ui";
import { DateField } from "../../lib/ui-forms";

type Mode = "cash" | "upi" | "bank" | "cheque" | "card";
const MODES = ["cash", "upi", "bank", "cheque", "card"] as const;

/** One receipt or payment: see it, fix its date, mode or note, or cancel it (the bill it was set against becomes unpaid again). */
export default function PaymentView() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(() => api.get<PaymentInfo>(`/payments/${id}`), [id]);
  const [editing, setEditing] = useState(false);
  const [cancel, setCancel] = useState(false), [bounce, setBounce] = useState(false), [error, setError] = useState("");
  const a = useAccess(), edit = a.can("payments", "edit");
  const cheque = async (status: "cleared" | "bounced") => { setError(""); try { await api.post(`/payments/${id}/cheque`, { status }); load.reload(); } catch (x) { setError(friendlyError(x)); } };
  const paper = usePaper(load.data?.kind === "payment" ? "payout" : "receipt", "payments", load.data, load.reload);
  return (
    <Screen title="Payment" back="/payments" refresh={load}>
      {paper.note}
      <Async load={load}>{(p) => {
        const received = p.kind === "receipt";
        return editing ? <Edit p={p} onDone={() => { setEditing(false); load.reload(); }} /> : (
          <>
            <Card>
              <PartyLink id={p.partyId} name={p.partyName} /><Txt size={13} tone={t.muted}>{shortDate(p.date, true)}</Txt>
              <Txt size={28} weight="700">{rupees(p.amount)}</Txt>
              <Txt size={13} tone={t.muted}>{received ? "Received" : "Paid"} by {p.mode}{p.number ? ` · ${p.number}` : ""}{p.reference ? ` · ref ${p.reference}` : ""}</Txt>
              {p.status === "cancelled" ? <Badge label={p.chequeStatus === "bounced" ? "Cheque bounced" : "Cancelled"} tone="bad" /> : p.chequeStatus ? <Badge label={p.chequeStatus === "cleared" ? "Cheque cleared" : "Cheque to clear"} tone={p.chequeStatus === "cleared" ? "good" : "warn"} /> : null}
              {p.deduction > 0 ? <Txt size={13} tone={t.muted}>{`${rupees(p.deduction)} ${p.deductionKind || "deduction"} taken off`}</Txt> : null}
              {p.note ? <Txt size={13} tone={t.muted}>{p.note}</Txt> : null}
              {p.cancelReason && p.cancelReason !== "Cancelled" ? <Txt size={13} tone={t.alert}>Cancelled: {p.cancelReason}</Txt> : null}
            </Card>
            {p.allocations.length || p.advanceLeft > 0 ? <Card title="Where it went">
              {p.allocations.map((x, i) => x.target === "invoice" ? <Row key={x.id} first={i === 0} title={x.ref} sub={received ? "Bill" : "Purchase bill"} next right={rupees(x.amount)} href={`${received ? "/invoice" : "/purchase"}/${x.id}`} /> : <KV key={x.id} k={x.ref || "Opening balance"} v={rupees(x.amount)} />)}
              {p.advanceLeft > 0 ? <KV k="Kept as advance" v={rupees(p.advanceLeft)} /> : null}
            </Card> : null}
            {p.chequeStatus === "pending" && p.status !== "cancelled" && edit ? <Card title="Cheque"><Actions><Button label="Cleared" onPress={() => void cheque("cleared")} /><Button kind="danger" label="Bounced" onPress={() => setBounce(true)} /></Actions></Card> : null}
            {error ? <Note bad>{error}</Note> : null}
            <ConfirmSheet visible={bounce} onClose={() => setBounce(false)} title="Mark this cheque as bounced?" message="The payment is cancelled and the bills it paid are due again." confirmLabel="Cheque bounced" onConfirm={async () => { await api.post(`/payments/${id}/cheque`, { status: "bounced" }); load.reload(); }} />
            {p.status !== "cancelled" ? (
              <Actions>
                <Button kind="ghost" label="Edit details" onPress={() => setEditing(true)} />
                <Button kind="danger" label="Cancel payment" onPress={() => setCancel(true)} />
              </Actions>
            ) : null}
            {paper.actions.map((x) => <Button key={x.label} kind="ghost" label={x.label} onPress={x.onPress} />)}
            <Files kind="payment" id={p.id} canEdit={edit} />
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Choose the date.");
    setBusy(true); setError("");
    try { await api.put(`/payments/${p.id}`, { date, mode, reference: reference.trim(), note: note.trim(), accountId: p.accountId }); onDone(); }
    catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Txt tone={t.muted}>The amount and the bills it is set against cannot change here. Cancel it and record a new one for that.</Txt>
      <DateField label="Date" value={date} onChange={setDate} quick={[0, -1]} />
      <Chips value={mode} onChange={setMode} items={MODES.filter((m) => (m === "cheque") === (p.mode === "cheque")).map((m) => ({ value: m, label: m[0]!.toUpperCase() + m.slice(1) }))} />
      <Field label="Reference (optional)" value={reference} onChangeText={setReference} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save changes" onPress={() => void save()} busy={busy} />
      <Button kind="ghost" label="Back" onPress={onDone} />
    </>
  );
}
