import { useState } from "react";
import type { AccountInfo, ExpenseReport } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { parseAmount } from "../../lib/forms";
import { todayIso } from "../../lib/format";
import { DateInput, Pick } from "../../lib/ui-sales";
import { Button, Chips, Field, Note, Screen, goBack } from "../../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque" | "card";
const COMMON = ["Rent", "Salary", "Transport", "Electricity", "Food and tea", "Repairs", "Other"];

export default function NewExpense() {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<Mode>("cash");
  const [date, setDate] = useState(todayIso());
  const [accountId, setAccountId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const used = useLoad(() => api.get<ExpenseReport>("/expenses-report", { from: "2020-01-01", to: todayIso() }).then((r) => r.categories));
  const cats = [...new Set([...(used.data ?? []).slice(0, 6), ...COMMON])].slice(0, 9);
  const accounts = useLoad(() => api.get<AccountInfo[]>("/accounts").then((a) => a.filter((x) => x.book === "gst" && !x.archived)));
  const choices = (accounts.data ?? []).filter((a) => a.kind === (mode === "cash" ? "cash" : "bank"));
  const acct = choices.find((a) => a.id === accountId) ?? choices[0] ?? (accounts.data ?? [])[0];
  const amt = parseAmount(amount);

  async function save() {
    if (!amt || !category.trim()) return;
    setBusy(true); setError("");
    try {
      if (!acct) throw new Error("Add a cash or bank account on the web app first.");
      await api.post("/expenses", { mode, accountId: acct.id, category: category.trim(), amount: amt, paidTo: paidTo.trim(), note: note.trim(), date });
      goBack("/payments");
    } catch (x) { setError((x as Error).message); } finally { setBusy(false); }
  }

  return (
    <Screen title="Add expense" back="/payments">
      <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="₹0" autoFocus />
      <Chips value={category} onChange={setCategory} items={cats.map((c) => ({ value: c, label: c }))} />
      <Field label="Category" value={category} onChangeText={setCategory} autoCapitalize="sentences" placeholder="Rent, transport..." />
      <Field label="Paid to (optional)" value={paidTo} onChangeText={setPaidTo} autoCapitalize="words" />
      <Field label="Note (optional)" value={note} onChangeText={setNote} autoCapitalize="sentences" />
      <Chips value={mode} onChange={setMode} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }, { value: "card", label: "Card" }]} />
      {choices.length > 1 ? <Pick label="Paid from" value={acct?.id ?? ""} onChange={setAccountId} options={choices.map((a) => ({ value: a.id, label: a.name }))} /> : null}
      <DateInput label="Date" value={date} onChange={setDate} from={todayIso()} quick={[{ label: "Today", days: 0 }, { label: "Yesterday", days: -1 }]} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save expense" onPress={() => void save()} busy={busy} disabled={!amt || !category.trim()} />
    </Screen>
  );
}
