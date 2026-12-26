import { useEffect, useRef, useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { whatsappLink, whatsappNumber, type AccountInfo, type OpenBill, type PartyDetail, type PaymentInfo } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api, idemKey } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { parseAmount } from "../lib/forms";
import { rupees, shortDate, todayIso } from "../lib/format";
import { loadWaSetup, pickReceiptTemplate, sendReceiptTemplate, type WaSetup } from "../lib/sales-send";
import { allocate, r2 } from "../lib/sales-calc";
import { PartyDropdown, type PickedParty } from "../lib/sales-party-picker";
import { DateInput, Pick, Seg, Sheet, TotalLine } from "../lib/ui-sales";
import { Toggle } from "../lib/ui-items";
import { Button, Card, Chips, Field, Note, Screen, Txt, goBack, t } from "../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque" | "card";
type Settle = "balance" | "discount" | "kasar" | "vatav";
const KINDS: { value: Exclude<Settle, "balance">; label: string }[] = [{ value: "kasar", label: "Kasar" }, { value: "vatav", label: "Vatav" }, { value: "discount", label: "Discount" }];
const MODES: { value: Mode; label: string }[] = [{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }];

/** Receive money from a customer (default) or pay a vendor (`?kind=payment`). `partyId`, `againstId` and `amount` prefill it from a bill or party. */
export default function Payment() {
  const p = useLocalSearchParams<{ kind?: string; partyId?: string; againstId?: string; amount?: string }>();
  const paying = p.kind === "payment";
  const ch = useAccess().ch;
  const [party, setParty] = useState<PickedParty | null>(null);
  const [book, setBook] = useState<"gst" | "ch">("gst");
  const [cut, setCut] = useState(""), [cutKind, setCutKind] = useState<Exclude<Settle, "balance">>("kasar"), [cutOpen, setCutOpen] = useState(false), [note, setNote] = useState(""), [saved, setSaved] = useState(""), [again, setAgain] = useState(0);
  const [against, setAgainst] = useState(p.againstId ?? "");
  const [amount, setAmount] = useState(p.amount ?? "");
  const [mode, setMode] = useState<Mode>("cash");
  const [accountId, setAccountId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [reference, setReference] = useState("");
  const [settle, setSettle] = useState<Settle>("balance");
  const [rest, setRest] = useState<"advance" | "oldest">("advance");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState<PaymentInfo | null>(null);
  const key = useRef(idemKey());

  const pre = useLoad(async () => {
    if (!p.partyId) return null;
    const d = await api.get<PartyDetail>(`/parties/${p.partyId}`);
    setParty((cur) => cur ?? { id: d.id, name: d.name, phone: d.phone });
    return d;
  }, [p.partyId]);
  const bills = useLoad(() => (party ? api.get<OpenBill[]>(`/parties/${party.id}/open-bills`, { kind: paying ? "payment" : "receipt", book }) : Promise.resolve([] as OpenBill[])), [party?.id, paying, book, again]);
  const accounts = useLoad(() => api.get<AccountInfo[]>("/accounts").then((a) => a.filter((x) => x.book === book && !x.archived)), [book]);
  const open = bills.data ?? [];
  const mine = open.find((b) => b.id === against) ?? null;
  const amt = parseAmount(amount) ?? 0;

  // Cash goes to a cash account; UPI, bank, cheque and card go to a bank account (as on web).
  const want = mode === "cash" ? "cash" : "bank";
  const choices = (accounts.data ?? []).filter((a) => a.kind === want);
  useEffect(() => { if (!choices.some((a) => a.id === accountId)) setAccountId(choices[0]?.id ?? (accounts.data ?? [])[0]?.id ?? ""); }, [mode, accounts.data]);

  const left = mine ? r2(mine.outstanding - amt) : 0;
  const short = !!mine && left > 0.005;
  const over = !!mine && amt > mine.outstanding ? r2(amt - mine.outstanding) : 0;
  const deduction = mine ? (short && settle !== "balance" ? left : 0) : cutOpen ? r2(parseAmount(cut) ?? 0) : 0;
  const dKind = mine ? settle : cutKind;
  const paise = amt > 0 && r2(amt % 1) > 0;
  const others = open.filter((b) => b.id !== mine?.id);
  const otherDues = r2(others.reduce((a, b) => a + b.outstanding, 0));
  const plan = allocate(open, amt, { againstId: mine?.id, rest, deduction });
  const refOf = (id: string) => open.find((b) => b.id === id)?.ref ?? "bill";

  const pickBill = (b: OpenBill | null) => { setAgainst(b?.id ?? ""); setSettle("balance"); if (b) setAmount(String(b.outstanding)); };

  async function save(more = false) {
    if (!party) return setError(`Choose a ${paying ? "supplier" : "customer"} first.`);
    if (!amt && !deduction) return setError("Enter the amount.");
    if (!accountId) return setError(`Add a cash or bank account${book === "ch" ? " in the CH book" : ""} first, under Cash and bank.`);
    setBusy(true); setError("");
    try {
      const r = await api.post<PaymentInfo>("/payments", {
        kind: paying ? "payment" : "receipt", mode, partyId: party.id, accountId, book, note: note.trim(), amount: amt, reference: mode === "cash" ? "" : reference.trim(), date,
        ...(deduction > 0 ? { deduction, deductionKind: dKind } : {}),
        ...(mine ? { againstId: mine.id, rest } : {}),
      }, key.current);
      if (more) { setSaved(`${rupees(amt)} saved for ${party.name}. Add the next one.`); key.current = idemKey(); setAgainst(""); setAmount(""); setReference(""); setNote(""); setCut(""); setCutOpen(false); setSettle("balance"); setAgain((n) => n + 1); } else setDone(r);
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  if (done) return <Done info={done} paying={paying} phone={party?.phone ?? pre.data?.phone ?? ""} refOf={refOf} onClose={() => (p.againstId ? router.replace(`/invoice/${p.againstId}${paying ? "?kind=bill" : ""}`) : goBack("/payments"))} />;

  return (
    <Screen title={paying ? "Pay supplier" : "Receive payment"} back="/home"
      bottom={(
        <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
          {error ? <Note bad>{error}</Note> : saved && !amt ? <Note>{saved}</Note> : null}
          <Button label={`${paying ? "Record payment" : "Receive"} ${amt ? rupees(amt) : ""}`.trim()} onPress={() => void save()} busy={busy} disabled={!party || (!amt && !deduction)} />
          {!p.againstId ? <Button kind="ghost" label="Save and add another" onPress={() => void save(true)} disabled={busy || !party || (!amt && !deduction)} /> : null}
        </View>
      )}>
      {ch ? <Seg value={book} onChange={(b) => { setBook(b); setAgainst(""); }} items={[{ value: "gst", label: "GST book" }, { value: "ch", label: "CH book" }]} /> : null}
      <PartyDropdown kind={paying ? "vendor" : "customer"} value={party} onChange={(x) => { setParty(x); setAgainst(""); }} />
      {pre.error ? <Note bad>{pre.error.message}</Note> : null}
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
      {paise ? <Button kind="ghost" label={`Round off to ${rupees(Math.ceil(amt))}`} onPress={() => setAmount(String(Math.ceil(amt)))} /> : null}

      <Card title={`Set against ${paying ? "bills" : "bills"}`}>
        {!party ? <Note>{`Pick a ${paying ? "supplier" : "customer"} to see what is due.`}</Note> : open.length === 0 ? <Note>Nothing is due. The amount is kept as an advance.</Note> : (
          <>
            <BillRow label="Oldest first (automatic)" sub="Settles the oldest dues first" on={!mine} onPress={() => pickBill(null)} />
            {open.map((b) => <BillRow key={b.id} label={b.ref} sub={`${shortDate(b.date)} · due ${shortDate(b.due)}`} right={rupees(b.outstanding)} on={b.id === mine?.id} onPress={() => pickBill(b)} />)}
          </>
        )}
      </Card>

      {short ? (
        <Card title={`${rupees(left)} will remain on ${mine?.ref}`}>
          <Note>The amount is less than the bill. What should happen to the rest?</Note>
          <Chips value={settle} onChange={setSettle} items={[{ value: "balance", label: "Keep as balance" }, { value: "discount", label: "Settle as discount" }, { value: "kasar", label: "Write off (kasar)" }, { value: "vatav", label: "Vatav" }]} />
          {settle !== "balance" ? <Note>{`${rupees(left)} is taken off as ${settle === "discount" ? "a discount" : settle === "vatav" ? "vatav" : "a write-off"} and the bill is closed.`}</Note> : <Note>{`${mine?.ref} stays open for ${rupees(left)}.`}</Note>}
        </Card>
      ) : null}
      {over > 0 ? (
        <Card title={`${rupees(over)} is more than ${mine?.ref}`}>
          <Seg value={rest} onChange={setRest} items={[{ value: "advance", label: "Keep as advance" }, ...(otherDues > 0 ? [{ value: "oldest" as const, label: "Settle other bills" }] : [])]} />
        </Card>
      ) : null}
      {!mine && party ? (
        <Card>
          <Toggle label="Add a deduction" hint="Kasar, vatav or discount, taken off the dues with this payment" value={cutOpen} onChange={setCutOpen} />
          {cutOpen ? <><Field label="Deduction amount" value={cut} onChangeText={setCut} keyboardType="decimal-pad" placeholder="0" /><Chips value={cutKind} onChange={setCutKind} items={KINDS} /></> : null}
        </Card>
      ) : null}
      {amt > 0 && party ? (
        <Card title="Where it goes">
          {plan.rows.map((r) => <TotalLine key={r.id} sub label={refOf(r.id)} value={rupees(r.amount)} />)}
          {deduction > 0 ? <TotalLine sub label={KINDS.find((k) => k.value === dKind)?.label ?? "Deduction"} value={rupees(deduction)} /> : null}
          {plan.advance > 0 ? <TotalLine sub label="Kept as advance" value={rupees(plan.advance)} /> : null}
          {plan.rows.length === 0 && plan.advance === 0 ? <Note>Nothing to settle yet.</Note> : null}
        </Card>
      ) : null}

      <View style={{ gap: 6 }}><Txt size={13} weight="600" tone={t.muted}>How</Txt><Chips value={mode} onChange={setMode} items={MODES} /></View>
      {choices.length > 1 ? <Pick label={paying ? "Paid from" : "Into account"} value={accountId} onChange={setAccountId} options={choices.map((a) => ({ value: a.id, label: a.name, sub: a.bankName || undefined }))} /> : choices[0] ? <Note>{`${paying ? "Paid from" : "Into"} ${choices[0].name}`}</Note> : null}
      {mode !== "cash" ? <Field label="Reference (UTR or cheque no.)" value={reference} onChangeText={setReference} autoCapitalize="characters" maxLength={60} /> : null}
      <DateInput label="Date" value={date} onChange={setDate} from={todayIso()} quick={[{ label: "Today", days: 0 }, { label: "Yesterday", days: -1 }]} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={300} />
    </Screen>
  );
}

function BillRow({ label, sub, right, on, onPress }: { label: string; sub?: string; right?: string; on: boolean; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="radio" accessibilityState={{ selected: on }} onPress={onPress} style={{ minHeight: 56, borderRadius: 12, paddingHorizontal: 10, flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: on ? t.primaryTint : "transparent" }}>
      <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? t.primary : t.muted, alignItems: "center", justifyContent: "center" }}>{on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: t.primary }} /> : null}</View>
      <View style={{ flex: 1 }}><Txt size={15} weight="600">{label}</Txt>{sub ? <Txt size={12} tone={t.muted}>{sub}</Txt> : null}</View>
      {right ? <Txt size={14} weight="700">{right}</Txt> : null}
    </Pressable>
  );
}

/** After saving: where the money went, and a thank-you on WhatsApp to a number you can change. */
function Done({ info, paying, phone, refOf, onClose }: { info: PaymentInfo; paying: boolean; phone: string; refOf: (id: string) => string; onClose: () => void }) {
  const [wa, setWa] = useState(false);
  const [to, setTo] = useState(phone);
  const [setup, setSetup] = useState<WaSetup | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  useEffect(() => { if (wa && !setup) void loadWaSetup().then(setSetup, () => setSetup({ connected: false, templates: [], company: "" })); }, [wa, setup]);
  const tpl = setup ? pickReceiptTemplate(setup.templates) : null;
  const ok = to.replace(/\D/g, "").length >= 10;
  const text = `Hello ${info.partyName}, we received your payment of ${rupees(info.amount)}${info.number ? ` (receipt ${info.number})` : ""}. Thank you.`;
  async function send() {
    if (!tpl || !setup) return;
    setBusy(true); setMsg(null);
    try {
      const err = await sendReceiptTemplate(tpl, to, { name: info.partyName, number: info.number, amount: info.amount, date: info.date, company: setup.company });
      setMsg(err ? { text: err, bad: true } : { text: `Sent to +${whatsappNumber(to)}.` });
    } catch (x) { setMsg({ text: friendlyError(x), bad: true }); } finally { setBusy(false); }
  }
  return (
    <Screen title={`${info.number || "Payment"} recorded`} back="/home">
      <Card>
        <Txt size={13} tone={t.muted}>{paying ? `Paid to ${info.partyName}` : `Received from ${info.partyName}`}</Txt>
        <Txt size={30} weight="700">{rupees(info.amount)}</Txt>
        {info.deduction > 0 ? <Txt size={13} tone={t.muted}>{`${rupees(info.deduction)} ${info.deductionKind || "deduction"} allowed`}</Txt> : null}
        <View style={{ height: 4 }} />
        {info.allocations.map((a) => <TotalLine key={a.id} sub label={`Settled ${a.ref || refOf(a.id)}`} value={rupees(a.amount)} />)}
        {info.advanceLeft > 0 ? <TotalLine sub label="Kept as advance" value={rupees(info.advanceLeft)} /> : null}
      </Card>
      <Button label="Done" onPress={onClose} />
      {!paying ? <Button kind="ghost" label="Send thank-you on WhatsApp" onPress={() => setWa(true)} /> : null}
      <Button kind="ghost" label="View payment" onPress={() => router.replace(`/payment/${info.id}`)} />
      <Sheet visible={wa} title="Thank-you on WhatsApp" onClose={() => setWa(false)}>
        <Field label="Send to (phone number)" value={to} onChangeText={setTo} keyboardType="phone-pad" />
        <Txt size={13} tone={ok ? t.muted : t.alert}>{ok ? `This goes to +${whatsappNumber(to)}. Change the number above if it is wrong.` : "Enter the customer's WhatsApp number."}</Txt>
        <View style={{ backgroundColor: t.bg, borderRadius: 14, padding: 12 }}><Txt size={14}>{tpl ? `Approved template "${tpl.name}" is sent through WhatsApp.` : text}</Txt></View>
        {tpl ? <Button label="Send now" onPress={() => void send()} busy={busy} disabled={!ok} /> : <Button label="Open WhatsApp" onPress={() => void Linking.openURL(whatsappLink(to, text))} disabled={!ok} />}
        {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
      </Sheet>
    </Screen>
  );
}
