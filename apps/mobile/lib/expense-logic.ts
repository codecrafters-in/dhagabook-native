import type { ExpenseRow } from "@dhagabook/shared";

export type ExpenseMode = "cash" | "upi" | "bank" | "cheque" | "card";
export const EXPENSE_MODES: { value: ExpenseMode; label: string; help: string }[] = [
  { value: "cash", label: "Cash", help: "Notes or coins from your cash box." },
  { value: "upi", label: "UPI", help: "Google Pay, PhonePe, Paytm or any UPI app." },
  { value: "bank", label: "Bank transfer", help: "Sent from your bank by NEFT, RTGS or IMPS." },
  { value: "cheque", label: "Cheque", help: "You gave a cheque." },
  { value: "card", label: "Card", help: "Debit or credit card." },
];

/** The usual kinds of expense, each with what belongs in it. */
const KINDS: Record<string, string> = {
  Rent: "Rent of the shop, office or godown.",
  Salary: "Pay or advance given to staff.",
  Transport: "Tempo, courier, petrol or travel.",
  Electricity: "The light bill.",
  "Food and tea": "Tea, snacks or meals for staff and guests.",
  Repairs: "Repairing a machine, vehicle or the shop.",
  Other: "Anything else. Write what it was in the note below.",
};
export const kindHelp = (category: string): string => KINDS[category.trim()] ?? "";

/** The kinds to offer: this expense's own, then the ones used before, then the usual ones. */
export const kindsToOffer = (own: string, used: string[]): string[] => {
  const all = [...new Set([own, ...used.slice(0, 6), ...Object.keys(KINDS)].filter(Boolean))].filter((k) => k !== "Other").slice(0, 9);
  return [...all, "Other"];
};

type Sent = Pick<ExpenseRow, "accountId" | "category" | "amount" | "paidTo" | "note" | "mode">;
/** The expense that was just saved: the one like it that was not there before. Null when that is not certain. */
export function savedId(before: ExpenseRow[], after: ExpenseRow[], sent: Sent): string | null {
  const had = new Set(before.map((x) => x.id));
  const hits = after.filter((x) => !had.has(x.id) && x.accountId === sent.accountId && x.category === sent.category && Number(x.amount) === sent.amount && x.paidTo === sent.paidTo && x.note === sent.note && x.mode === sent.mode);
  return hits.length === 1 ? hits[0]!.id : null;
}
