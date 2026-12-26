import { useState } from "react";
import { router } from "expo-router";
import type { AccountBalance, ExpenseReport, ExpenseRow } from "@dhagabook/shared";
import { useAccess } from "./access";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { friendlyError } from "./errors";
import { parseAmount } from "./forms";
import { todayIso } from "./format";
import { useLoad } from "./hooks";
import { Files } from "./party-parts";
import { ConfirmSheet } from "./sheets";
import { DateField } from "./ui-forms";
import { Select } from "./ui-items";
import { Button, Card, Chips, Field, Label, Note, go, goBack } from "./ui";

type Mode = "cash" | "upi" | "bank" | "cheque" | "card";
const MODES: { value: Mode; label: string }[] = [{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }];
const COMMON = ["Rent", "Salary", "Transport", "Electricity", "Food and tea", "Repairs", "Other"];

/** Add or change an expense with the same fields as the web: what for, paid to, how, the account it was paid from, and the bill photo. */
export function ExpenseForm({ row }: { row?: ExpenseRow }) {
  const a = useAccess();
  const [amount, setAmount] = useState(row ? String(row.amount) : ""), [category, setCategory] = useState(row?.category ?? ""), [paidTo, setPaidTo] = useState(row?.paidTo ?? ""), [note, setNote] = useState(row?.note ?? "");
  const [mode, setMode] = useState<Mode>((MODES.some((m) => m.value === row?.mode) ? row!.mode : "cash") as Mode), [date, setDate] = useState(row?.date.slice(0, 10) ?? todayIso()), [accountId, setAccountId] = useState(row?.accountId ?? "");
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [del, setDel] = useState(false);
  const used = useLoad(() => api.get<ExpenseReport>("/expenses-report", { from: "2020-01-01", to: todayIso() }).then((r) => r.categories));
  const accounts = useLoad(() => api.get<AccountBalance[]>("/accounts/balances").then((l) => (row && !l.some((x) => x.id === row.accountId) ? [...l, { id: row.accountId, name: row.accountName, kind: row.mode === "cash" ? "cash" : "bank", book: row.book, balance: 0, last4: "", note: "", lastMatchedAt: null } as AccountBalance] : l)));
  const cats = [...new Set([...(row ? [row.category] : []), ...(used.data ?? []).slice(0, 6), ...COMMON])].slice(0, 9);
  // The main book comes first, so an expense never goes to the second book by itself.
  const pool = (accounts.data ?? []).filter((x) => (x.book === "gst" || a.ch || x.id === row?.accountId)).sort((x, y) => Number(x.book === "ch") - Number(y.book === "ch"));
  const want = mode === "cash" ? "cash" : "bank";
  const acct = pool.find((x) => x.id === accountId && (x.kind === want || x.id === row?.accountId)) ?? pool.find((x) => x.kind === want) ?? pool[0];
  const amt = parseAmount(amount);

  async function save() {
    if (!amt || !category.trim()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Choose the date.");
    if (!acct) return setError("Add a cash or bank account first.");
    setBusy(true); setError("");
    try {
      const body = { mode, accountId: acct.id, category: category.trim(), amount: amt, paidTo: paidTo.trim(), note: note.trim(), date };
      if (row) { await api.put(`/expenses/${row.id}`, body); router.replace("/payments"); } else { await api.post("/expenses", body); goBack("/payments"); }
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <>
      <Card title="Expense">
        <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹0" autoFocus={!row} />
        <Label>What was it for</Label>
        <Chips value={category} onChange={setCategory} items={cats.map((c) => ({ value: c, label: c }))} />
        <Field accessibilityLabel="Category" value={category} onChangeText={setCategory} autoCapitalize="sentences" placeholder="Or type it, like Rent" maxLength={60} />
        <Field label="Paid to (optional)" value={paidTo} onChangeText={setPaidTo} autoCapitalize="words" maxLength={80} />
        <DateField label="Date" value={date} onChange={setDate} quick={[0, -1]} />
      </Card>
      <Card title="Payment">
        <Chips value={mode} onChange={setMode} items={MODES} />
        {pool.length ? <Select label="Paid from" value={acct?.id ?? ""} onChange={setAccountId} options={pool.filter((x) => x.kind === want || x.id === acct?.id).map((x) => ({ value: x.id, label: `${x.last4 ? `${x.name} •••• ${x.last4}` : x.name}${x.book === "ch" ? " (second book)" : ""}` }))} />
          : accounts.data ? <Button kind="ghost" label="Add a cash or bank account" onPress={() => go("/cash-bank")} /> : null}
        <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" maxLength={300} />
      </Card>
      {row ? <Files kind="expense" id={row.id} canEdit={a.can("payments", "edit")} title="Bill photo and notes" /> : <Note>Save the expense first, then open it to attach a photo of the bill.</Note>}
      {error ? <Note bad>{error}</Note> : null}
      <Button label={row ? "Save changes" : "Save expense"} onPress={() => void save()} busy={busy} disabled={!amt || !category.trim()} />
      {row ? <Button kind="danger" label="Delete expense" onPress={() => setDel(true)} /> : null}
      <ConfirmSheet visible={del} onClose={() => setDel(false)} title="Delete this expense?" message={toArchive("The money goes back into the account.")} confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/expenses/${row!.id}`); router.replace("/payments"); }} />
    </>
  );
}
