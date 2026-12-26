import type { SalesDoc } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { useLoad } from "./hooks";
import { rupees, whenText } from "./format";
import { Card, Note, Row } from "./ui";

/** The bill as it was saved, for the figures an edit is compared with. */
export type SavedBill = Pick<SalesDoc, "id" | "number" | "total" | "paid" | "partyId" | "placeOfSupply">;
export const savedBill = (d: SalesDoc): SavedBill => ({ id: d.id, number: d.number, total: d.total, paid: d.paid, partyId: d.partyId, placeOfSupply: d.placeOfSupply });

/** On an edit: what happens to the money already recorded on the bill. */
export function PaidStays({ saved, total, buying }: { saved: SavedBill | null; total: number; buying: boolean }) {
  if (!saved || saved.paid <= 0) return null;
  const extra = Math.round((saved.paid - total) * 100) / 100;
  return (
    <Card title={buying ? "Already paid" : "Already received"}>
      <Note>{extra > 0
        ? `${rupees(saved.paid)} was ${buying ? "paid" : "received"}. The new total is less, so ${rupees(extra)} is kept as ${buying ? "your advance with the supplier" : "the customer's advance"}.`
        : `${rupees(saved.paid)} stays on this bill.${total > saved.paid ? ` ${rupees(total - saved.paid)} will be left to ${buying ? "pay" : "receive"}.` : ""}`}</Note>
    </Card>
  );
}

interface LogRow { id: string; action: string; detail: string; at: string; who: string | null }
const DID: Record<string, string> = { edit: "Changed", cancel: "Cancelled", dispatch: "Transport details", credit_note: "Sale return", debit_note: "Purchase return" };
/** Who changed this bill and when. Shown to people who may see the activity log, as on web; nothing until something was changed. */
export function BillHistory({ id, tick }: { id: string; tick: unknown }) {
  const a = useAccess(), see = a.can("settings", "view");
  const load = useLoad(() => (see ? api.get<LogRow[]>("/audit", { entityId: id, limit: 30 }).catch(() => []) : Promise.resolve([] as LogRow[])), [id, see, tick]);
  const rows = (load.data ?? []).filter((r) => DID[r.action]);
  if (!rows.length) return null;
  return <Card title="Changes">{rows.map((r, i) => <Row key={r.id} first={i === 0} title={`${DID[r.action]} · ${whenText(r.at)}`} sub={`${r.detail.split("; ").join("\n")}${r.who ? `\nBy ${r.who}` : ""}`} />)}</Card>;
}
