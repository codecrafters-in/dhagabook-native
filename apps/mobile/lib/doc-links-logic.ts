import type { SalesDoc } from "@dhagabook/shared";

export type Linked = SalesDoc["related"][number];
type Doc = Pick<SalesDoc, "id" | "kind" | "book" | "number" | "status" | "total" | "parentId" | "related">;

const PATH: Record<string, string> = { quotation: "/invoice", order: "/invoice", invoice: "/invoice", bill: "/purchase", credit_note: "/credit-notes", debit_note: "/purchase/debit-notes" };
const NAME: Record<string, string> = { quotation: "Estimate", order: "Sales order", invoice: "Bill", bill: "Purchase bill", credit_note: "Sale return", debit_note: "Purchase return" };
const STEP = ["quotation", "order", "invoice", "credit_note", "bill", "debit_note"];

export const docHref = (d: Pick<Linked, "id" | "kind">): string => `${PATH[d.kind] ?? "/invoice"}/${d.id}`;
export const docName = (d: Pick<Linked, "kind" | "book">): string => (d.kind === "invoice" && d.book === "ch" ? "CH bill" : NAME[d.kind] ?? "Document");

/** The sales order this document belongs with: itself, the one a quote became, or the one an invoice came from. */
export function orderIdOf(d: Doc): string | null {
  if (d.kind === "order") return d.id;
  if (d.kind !== "quotation" && d.kind !== "invoice") return null;
  const orders = d.related.filter((x) => x.kind === "order");
  return (orders.find((x) => x.status !== "cancelled") ?? orders[0])?.id ?? null;
}

/** Everything in the same sale, in the order it was made: quote, order, invoices, notes. `order` is the sales order, read when `d` is not it. */
export function chainOf(d: Doc, order: Doc | null): Linked[] {
  const all = new Map<string, Linked>();
  for (const x of [...d.related, ...(order ? [order, ...order.related] : [])]) if (x.id !== d.id && !all.has(x.id)) all.set(x.id, x);
  return [...all.values()].sort((a, b) => STEP.indexOf(a.kind) - STEP.indexOf(b.kind));
}
