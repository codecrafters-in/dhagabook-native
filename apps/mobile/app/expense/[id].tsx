import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { ExpenseReport, ExpenseRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { parseAmount } from "../../lib/forms";
import { todayIso } from "../../lib/format";
import { ConfirmSheet } from "../../lib/sheets";
import { Async, Button, Chips, Field, Note, Screen } from "../../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque";

/** Change or delete one expense. */
export default function EditExpense() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const r = await api.get<ExpenseReport>("/expenses-report", { from: "2000-01-01", to: todayIso() });
    const row = r.items.find((e) => e.id === id);
    if (!row) throw new Error("That expense was not found. It may have been deleted.");
    return { row, cats: r.categories };
  }, [id]);
  return (
    <Screen title="Edit expense" back="/payments">
      <Async load={load}>{({ row, cats }) => <Form row={row} cats={cats} />}</Async>
    </Screen>
  );
}

function Form({ row, cats }: { row: ExpenseRow; cats: string[] }) {
  const [amount, setAmount] = useState(String(row.amount));
  const [category, setCategory] = useState(row.category);
  const [paidTo, setPaidTo] = useState(row.paidTo);
  const [note, setNote] = useState(row.note);
  const [date, setDate] = useState(row.date.slice(0, 10));
  const [mode, setMode] = useState<Mode>((["cash", "upi", "bank", "cheque"].includes(row.mode) ? row.mode : "cash") as Mode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [del, setDel] = useState(false);
  const amt = parseAmount(amount);

  async function save() {
    if (!amt || !category.trim()) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return setError("Write the date as yyyy-mm-dd.");
    setBusy(true); setError("");
    try {
      await api.put(`/expenses/${row.id}`, { mode, accountId: row.accountId, category: category.trim(), amount: amt, paidTo: paidTo.trim(), note: note.trim(), date });
      router.replace("/payments");
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <>
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      <Chips value={category} onChange={setCategory} items={[...new Set([row.category, ...cats])].slice(0, 9).map((c) => ({ value: c, label: c }))} />
      <Field label="Category" value={category} onChangeText={setCategory} autoCapitalize="sentences" />
      <Field label="Paid to (optional)" value={paidTo} onChangeText={setPaidTo} autoCapitalize="words" />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      <Field label="Date (yyyy-mm-dd)" value={date} onChangeText={setDate} keyboardType="numbers-and-punctuation" maxLength={10} />
      <Chips value={mode} onChange={setMode} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }]} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save changes" onPress={() => void save()} busy={busy} disabled={!amt || !category.trim()} />
      <Button kind="danger" label="Delete expense" onPress={() => setDel(true)} />
      <ConfirmSheet visible={del} onClose={() => setDel(false)} title="Delete this expense?" message="It is removed from your books and the account balance goes back." confirmLabel="Delete"
        onConfirm={async () => { await api.del(`/expenses/${row.id}`); router.replace("/payments"); }} />
    </>
  );
}
