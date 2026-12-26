import { GST_STATES, GSTIN_MESSAGES, gstinProblem, type LedgerRow, type OpenBill, type PartyDetail, type PartyKind, type PartyRow } from "@dhagabook/shared";

export const KIND_LABEL: Record<PartyKind, string> = { customer: "Customer", vendor: "Supplier", agent: "Agent", transporter: "Transporter" };
export const KIND_PLURAL: Record<PartyKind, string> = { customer: "Customers", vendor: "Suppliers", agent: "Agents", transporter: "Transporters" };
export const TERMS = [0, 7, 10, 15, 30, 45, 60, 90];
export const termLabel = (d: number) => (d ? `Net ${d} days` : "Immediate");
export const STATE_OPTIONS = Object.entries(GST_STATES).sort((a, b) => a[1].localeCompare(b[1])).map(([value, label]) => ({ value, label }));

const num = (v: string) => Number(v.replace(/[^\d.]/g, "")) || 0;
export interface PartyFormState {
  name: string; gstin: string; pan: string; contactPerson: string; phone: string; email: string; address: string; city: string; stateCode: string; pincode: string;
  /** "same" (main address), "other" (typed), or the key of one of the extra addresses. */ delivery: string; deliveryAddress: string; creditDays: string; creditLimit: string; pricelistId: string; agentId: string; transporterId: string; godownId: string;
  opening: string; openingType: "receivable" | "payable"; bankAccountName: string; bankAccountNo: string; bankIfsc: string; commissionRate: string; notes: string;
  vehicle: string; extra: { label: string; value: string }[];
}
export const blankParty: PartyFormState = { name: "", gstin: "", pan: "", contactPerson: "", phone: "", email: "", address: "", city: "", stateCode: "", pincode: "", delivery: "same", deliveryAddress: "", creditDays: "30", creditLimit: "", pricelistId: "", agentId: "", transporterId: "", godownId: "", opening: "", openingType: "receivable", bankAccountName: "", bankAccountNo: "", bankIfsc: "", commissionRate: "", notes: "", vehicle: "", extra: [] };

/** The vehicle number is kept as an extra detail, like the web transporter form. */
const VEHICLE_LABEL = "Vehicle number";
export function stateFromParty(p: PartyDetail): PartyFormState {
  const open = p.openings.find((o) => o.ref === "Opening balance");
  return {
    name: p.name, gstin: p.gstin, pan: p.pan, contactPerson: p.contactPerson, phone: p.phone, email: p.email, address: p.address, city: p.city, stateCode: p.stateCode ?? "", pincode: p.pincode,
    delivery: p.deliveryAddress ? "other" : "same", deliveryAddress: p.deliveryAddress, creditDays: String(p.creditDays), creditLimit: p.creditLimit ? String(p.creditLimit) : "", pricelistId: p.pricelistId ?? "", agentId: p.agentId ?? "", transporterId: p.transporterId ?? "", godownId: p.godownId ?? "",
    opening: open ? String(open.amount) : "", openingType: open?.type ?? "receivable", bankAccountName: p.bankAccountName, bankAccountNo: p.bankAccountNo, bankIfsc: p.bankIfsc, commissionRate: p.commissionRate ? String(p.commissionRate) : "", notes: p.notes,
    vehicle: p.extra.find((e) => e.label === VEHICLE_LABEL)?.value ?? "", extra: p.extra.filter((e) => e.label !== VEHICLE_LABEL),
  };
}

/** GSTIN message while typing ("" = fine or empty). */
export function gstinError(raw: string): string {
  const g = raw.trim().toUpperCase();
  if (!g) return "";
  if (g.length < 15) return "GSTIN has 15 characters";
  const p = gstinProblem(g);
  return p ? GSTIN_MESSAGES[p] : "";
}
/** A complete valid GSTIN carries the state code and PAN. */
export const fromGstin = (raw: string): { stateCode: string; pan: string } | null => {
  const g = raw.trim().toUpperCase();
  return g.length === 15 && !gstinError(g) ? { stateCode: g.slice(0, 2), pan: g.slice(2, 12) } : null;
};

/** What POST/PATCH /parties takes: the same body the web party form sends. */
export function partyBody(kinds: PartyKind[], f: PartyFormState, opts: { force?: boolean; openingChanged: boolean; /** The extra address the goods go to. */ deliverTo?: string }): Record<string, unknown> {
  const extra = [...f.extra.filter((x) => x.label.trim()), ...(kinds.includes("transporter") && f.vehicle.trim() ? [{ label: VEHICLE_LABEL, value: f.vehicle.trim() }] : [])];
  return {
    name: f.name.trim(), kinds, phone: f.phone, email: f.email, gstin: f.gstin.trim().toUpperCase(), pan: f.pan.toUpperCase(), contactPerson: f.contactPerson, address: f.address, city: f.city, stateCode: f.stateCode || null, pincode: f.pincode,
    deliveryAddress: f.delivery === "same" ? "" : opts.deliverTo ?? f.deliveryAddress, creditDays: Number(f.creditDays) || 0, creditLimit: num(f.creditLimit), pricelistId: f.pricelistId || null, agentId: f.agentId || null, transporterId: f.transporterId || null, godownId: f.godownId || null,
    bankAccountName: f.bankAccountName, bankAccountNo: f.bankAccountNo, bankIfsc: f.bankIfsc.toUpperCase(), commissionRate: num(f.commissionRate), commissionBasis: "payment", extra, notes: f.notes,
    opening: opts.openingChanged ? { amount: num(f.opening), type: f.openingType, book: "gst" } : undefined, force: opts.force ?? false,
  };
}

/** Plain checks before saving; returns the message or "". */
export function partyProblem(f: PartyFormState, kinds: PartyKind[]): string {
  if (!kinds.length) return "Choose what this party is.";
  if (!f.name.trim()) return "Enter a name.";
  if (f.opening.trim().startsWith("-")) return "The opening balance cannot be negative. Choose You will receive or You will pay instead.";
  const ph = f.phone.replace(/\D/g, "");
  if (ph && ph.length < 10) return "The phone number should have at least 10 digits.";
  if (f.delivery === "other" && !f.deliveryAddress.trim()) return "Type the delivery address, or choose Main address.";
  return gstinError(f.gstin);
}

/** What a ledger line is called, and where a tap on it goes. */
export const ledgerEntry = (r: Pick<LedgerRow, "kind" | "ref">): string => r.kind === "opening" ? (/^Opening( balance)?$/.test(r.ref) ? "Opening balance" : `Opening balance ${r.ref}`) : `${{ receipt: "Receipt ", payment: "Payment ", credit_note: "Sale return ", debit_note: "Purchase return " }[r.kind] ?? ""}${r.ref}`;
const HREF: Record<string, string> = { invoice: "/invoice", credit_note: "/credit-notes", bill: "/purchase", debit_note: "/purchase/debit-notes", receipt: "/payment", payment: "/payment" };
export const ledgerHref = (r: Pick<LedgerRow, "kind" | "id">): string | undefined => (r.id && HREF[r.kind] ? `${HREF[r.kind]}/${r.id}` : undefined);

/** The statement message for WhatsApp: the balance, the open bills, and how to pay by UPI. */
export function statementText(p: Pick<PartyDetail, "name" | "kinds" | "owes" | "owe">, open: OpenBill[], upi: { id: string; name: string } | null, today: string, money: (n: number) => string, day: (iso: string) => string): string {
  const cust = p.kinds.includes("customer"), vend = p.kinds.includes("vendor"), net = Math.round((p.owes - p.owe) * 100) / 100, due = vend && !cust ? p.owe : p.owes;
  const head = cust && vend ? `${p.name}: ${net >= 0 ? "balance" : "we owe you"} ${money(Math.abs(net))} net as on ${day(today)}.` : `${p.name}: balance ${money(due)} as on ${day(today)}.`;
  const list = open.slice(0, 15).map((b) => `${b.ref} (${day(b.date)}${b.due ? `, due ${day(b.due)}` : ""}): ${money(b.outstanding)}`);
  const pay = upi && !(vend && !cust) && (cust && vend ? net : due) > 0 ? `\nPay by UPI to ${upi.id}: upi://pay?pa=${encodeURIComponent(upi.id)}&pn=${encodeURIComponent(upi.name)}&am=${(cust && vend ? net : due).toFixed(2)}&cu=INR` : "";
  return `${head}${list.length ? `\nOpen bills:\n${list.join("\n")}${open.length > list.length ? `\n...and ${open.length - list.length} more` : ""}` : ""}${pay}`;
}

/** The list as a spreadsheet, with the same columns as the web export. */
export function partyCsv(kind: PartyKind, rows: PartyRow[]): (string | number)[][] {
  const head = { customer: ["Customer", "City", "GSTIN", "Agent", "Owes you", "Last bill"], vendor: ["Supplier", "City", "GSTIN", "Terms", "You owe", "Last bill"], agent: ["Agent", "City", "Commission", "Customers", "Sales this month", "Commission due"], transporter: ["Transporter", "City", "GSTIN", "Phone", "Usually delivers to", "Last used", "E-way bills this month"] }[kind];
  return [head, ...rows.map((p) => [p.name, p.city, ...(kind === "customer" ? [p.gstin, p.agentName || "Direct", p.owes, p.lastBill ?? ""] : kind === "vendor" ? [p.gstin, p.creditDays, p.owe, p.lastBill ?? ""] : kind === "agent" ? [p.commissionRate, p.customers, p.salesMonth, p.commissionDue] : [p.gstin, p.phone, p.destinations ?? "", p.lastUsed ?? "", p.ewayMonth ?? 0])])];
}
