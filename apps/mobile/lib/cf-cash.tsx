import { useEffect, useState } from "react";
import { View } from "react-native";
import type { AccountBalance, AccountInfo, TransferItem } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { accountName, needsConfirm, transferProblem } from "./cf-logic";
import { todayIso, rupees } from "./format";
import { DateField, Select, SheetFrame } from "./ui-forms";
import { Button, Chips, Field, Note, Txt, t } from "./ui";

/** Add a cash or bank account (web: Add account). */
export function AddAccountSheet({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const ch = useAccess().ch;
  const [f, setF] = useState({ name: "", kind: "bank", book: "gst", opening: "0", last4: "", note: "" });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (visible) { setF({ name: "", kind: "bank", book: "gst", opening: "0", last4: "", note: "" }); setError(""); } }, [visible]);
  async function save() {
    if (!f.name.trim()) return setError("Enter a name.");
    setBusy(true); setError("");
    try { await api.post("/accounts", { name: f.name.trim(), kind: f.kind, book: ch ? f.book : "gst", openingAmount: Number(f.opening) || 0, last4: f.last4, note: f.note }); onDone(); onClose(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Add account" onClose={onClose}>
      <Field label="Name" value={f.name} onChangeText={(v) => setF({ ...f, name: v })} placeholder="State Bank" autoCapitalize="words" maxLength={80} />
      <Txt size={13} weight="600" tone={t.muted}>Type</Txt>
      <Chips value={f.kind} onChange={(v) => setF({ ...f, kind: v })} items={[{ value: "bank", label: "Bank" }, { value: "cash", label: "Cash" }]} />
      {ch ? <><Txt size={13} weight="600" tone={t.muted}>Book</Txt><Chips value={f.book} onChange={(v) => setF({ ...f, book: v })} items={[{ value: "gst", label: "GST book" }, { value: "ch", label: "CH book" }]} /></> : null}
      <Field label="Opening balance" value={f.opening} onChangeText={(v) => setF({ ...f, opening: v })} keyboardType="decimal-pad" />
      <Field label="Last 4 digits" value={f.last4} onChangeText={(v) => setF({ ...f, last4: v.replace(/\D/g, "").slice(0, 4) })} keyboardType="number-pad" />
      <Field label="Note" value={f.note} onChangeText={(v) => setF({ ...f, note: v })} placeholder="Shop counter" maxLength={60} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save account" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}

/** Move money between two accounts (web: Transfer money). Pass `editing` to change an earlier transfer. */
export function TransferSheet({ visible, accounts, editing, onClose, onDone }: { visible: boolean; accounts: AccountBalance[]; editing?: TransferItem | null; onClose: () => void; onDone: () => void }) {
  const [from, setFrom] = useState(""), [to, setTo] = useState(""), [amount, setAmount] = useState(""), [date, setDate] = useState(todayIso()), [note, setNote] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [warn, setWarn] = useState("");
  useEffect(() => {
    if (!visible) return;
    setFrom(editing?.fromAccountId ?? accounts[0]?.id ?? ""); setTo(editing?.toAccountId ?? accounts[1]?.id ?? ""); setAmount(editing ? String(editing.amount) : ""); setDate(editing?.date ?? todayIso()); setNote(editing?.note ?? ""); setError(""); setWarn("");
  }, [visible, editing?.id]);
  const opt = (a: AccountBalance) => ({ value: a.id, label: accountName(a), sub: rupees(a.balance) });
  async function save(confirmed = false) {
    const a = accounts.find((x) => x.id === from), b = accounts.find((x) => x.id === to), n = Number(amount);
    const bad = transferProblem(a, b, n);
    if (bad) return setError(bad.replace(` has only ${a?.balance}.`, ` has only ${rupees(a?.balance ?? 0)}.`));
    const c = needsConfirm(a, b, n);
    if (c && !confirmed) { setError(""); return setWarn(c === "overdraw" ? `${a?.name} has ${rupees(a?.balance ?? 0)}, so this leaves it at ${rupees((a?.balance ?? 0) - n)}. Transfer anyway?` : `This moves money between the GST book and the CH book (${a?.name} to ${b?.name}). Both books change. Continue?`); }
    setBusy(true); setError(""); setWarn("");
    try {
      const body = { fromAccountId: from, toAccountId: to, amount: n, date, note };
      if (editing) await api.put(`/account-transfers/${editing.id}`, body); else await api.post("/account-transfers", body);
      onDone(); onClose();
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title={editing ? "Edit transfer" : "Transfer money"} onClose={onClose}>
      <Select label="From" value={from} options={accounts.map(opt)} onChange={(v) => { setFrom(v); if (v === to) setTo(accounts.find((x) => x.id !== v)?.id ?? ""); }} />
      <Select label="To" value={to} options={accounts.filter((a) => a.id !== from).map(opt)} onChange={setTo} />
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="0" />
      <DateField label="Date" value={date} onChange={setDate} quick={[0, -1]} />
      <Field label="Note" value={note} onChangeText={setNote} maxLength={300} />
      {error ? <Note bad>{error}</Note> : null}
      {warn ? (<View style={{ gap: 8 }}><Note bad>{warn}</Note><Button label="Yes, transfer" onPress={() => void save(true)} busy={busy} /></View>) : <Button label={editing ? "Save transfer" : "Transfer"} onPress={() => void save()} busy={busy} />}
    </SheetFrame>
  );
}

/** Bank details of one account, printed on invoices when it is the default bank. */
export function BankDetailsSheet({ visible, account, onClose, onDone }: { visible: boolean; account: AccountInfo | null; onClose: () => void; onDone: () => void }) {
  const [f, setF] = useState({ bankName: "", accountNo: "", ifsc: "", upiId: "", isDefaultBank: false });
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  useEffect(() => { if (visible && account) setF({ bankName: account.bankName, accountNo: account.accountNo, ifsc: account.ifsc, upiId: account.upiId, isDefaultBank: account.isDefaultBank }); setError(""); }, [visible, account?.id]);
  async function save() {
    if (!account) return;
    setBusy(true); setError("");
    try { await api.patch(`/accounts/${account.id}`, { ...f, ifsc: f.ifsc.toUpperCase() }); onDone(); onClose(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Bank details" onClose={onClose}>
      <Field label="Bank name" value={f.bankName} onChangeText={(v) => setF({ ...f, bankName: v })} autoCapitalize="words" />
      <Field label="Account number" value={f.accountNo} onChangeText={(v) => setF({ ...f, accountNo: v.replace(/\D/g, "") })} keyboardType="number-pad" />
      <Field label="IFSC" value={f.ifsc} onChangeText={(v) => setF({ ...f, ifsc: v.toUpperCase() })} autoCapitalize="characters" maxLength={11} />
      <Field label="UPI id" value={f.upiId} onChangeText={(v) => setF({ ...f, upiId: v })} />
      {account?.kind === "bank" ? <Chips value={f.isDefaultBank ? "y" : "n"} onChange={(v) => setF({ ...f, isDefaultBank: v === "y" })} items={[{ value: "y", label: "Print on invoices" }, { value: "n", label: "Do not print" }]} /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
