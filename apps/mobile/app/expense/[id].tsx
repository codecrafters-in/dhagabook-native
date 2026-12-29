import { useLocalSearchParams } from "expo-router";
import type { ExpenseReport } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { ExpenseForm } from "../../lib/expense-form";
import { todayIso } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Async, Screen } from "../../lib/ui";

/** Change or delete one expense, and keep the photo of its bill. */
export default function EditExpense() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const row = (await api.get<ExpenseReport>("/expenses-report", { from: "2000-01-01", to: todayIso() })).items.find((e) => e.id === id);
    if (!row) throw new Error("That expense was not found. It may have been deleted.");
    return row;
  }, [id]);
  return load.data ? <ExpenseForm row={load.data} /> : <Screen title="Edit expense" back="/payments"><Async load={load}>{() => null}</Async></Screen>;
}
