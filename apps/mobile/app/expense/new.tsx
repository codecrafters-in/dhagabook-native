import { ExpenseForm } from "../../lib/expense-form";
import { Screen } from "../../lib/ui";

export default function NewExpense() {
  return <Screen title="Add expense" back="/payments"><ExpenseForm /></Screen>;
}
