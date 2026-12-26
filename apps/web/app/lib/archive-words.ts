/** What every delete in the app says: nothing is lost until it is deleted from the Archive too. */
export const toArchive = (extra = "", many = false): string => `${many ? "They move" : "It moves"} to the Archive, and you can bring ${many ? "them" : "it"} back from there.${extra ? ` ${extra}` : ""}`;

/** Saved papers: they can be put away, never deleted. */
const PAPERS = ["invoice", "quotation", "order", "credit_note", "bill", "debit_note", "po", "challan", "receipt", "payout"];
export const paperKinds = (kinds: string): boolean => kinds.split(",").some((k) => PAPERS.includes(k));
export const PAPER_NOTE = "Archived ones are only hidden from the list. They still count in your balances, reports and GST.";
const PATHS: Record<string, string> = { product: "products", party: "parties", invoice: "invoices", quotation: "quotations", order: "sales-orders", credit_note: "credit-notes", bill: "vendor-bills", debit_note: "debit-notes", po: "purchase-orders", challan: "challans", receipt: "payments", payout: "payments" };
/** Where an archived record opens. Null when it was taken out of its table and has no page until it is restored. */
export const archivePath = (kind: string, id: string): string | null => (Object.hasOwn(PATHS, kind) ? `/app/${PATHS[kind]}/${id}` : null);
