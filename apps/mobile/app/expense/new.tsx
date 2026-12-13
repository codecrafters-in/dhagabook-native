import { useState } from "react";
import type { AccountInfo, ExpenseReport } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { parseAmount } from "../../lib/forms";
import { todayIso } from "../../lib/format";
import { Button, Chips, Field, Note, Screen, goBack } from "../../lib/ui";

type Mode = "cash" | "upi" | "bank" | "cheque";
const COMMON = ["Rent", "Salary", "Transport", "Electricity", "Food and tea", "Repairs", "Other"];

export default function NewExpense() {
  const [category, setCategory] = useState("");
  const [amount, setAmount] = useState("");
  const [paidTo, setPaidTo] = useState("");
  const [note, setNote] = useState("");
  const [mode, setMode] = useState<Mode>("cash");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const used = useLoad(() => api.get<ExpenseReport>("/expenses-report", { from: "2020-01-01", to: todayIso() }).then((r) => r.categories));
  const cats = [...new Set([...(used.data ?? []).slice(0, 6), ...COMMON])].slice(0, 9);
  const amt = parseAmount(amount);

  async function save() {
    if (!amt || !category.trim()) return;
    setBusy(true); setError("");
    try {
      const accounts = await api.get<AccountInfo[]>("/accounts");
      const acc = accounts.find((a) => a.book === "gst" && !a.archived && a.kind === (mode === "cash" ? "cash" : "bank")) ?? accounts.find((a) => !a.archived) ?? accounts[0];
      if (!acc) throw new Error("Add a cash or bank account on the web app first.");
      await api.post("/expenses", { mode, accountId: acc.id, category: category.trim(), amount: amt, paidTo: paidTo.trim(), note: note.trim(), date: todayIso() });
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
      <Chips value={mode} onChange={setMode} items={[{ value: "cash", label: "Cash" }, { value: "upi", label: "UPI" }, { value: "bank", label: "Bank" }, { value: "cheque", label: "Cheque" }]} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save expense" onPress={() => void save()} busy={busy} disabled={!amt || !category.trim()} />
    </Screen>
  );
}
