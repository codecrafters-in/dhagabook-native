/** Small pure helpers for the create screens. */

/** "1,250.50" or " 12 " -> number; empty or not a positive number -> null. */
export function parseAmount(s: string): number | null {
  const n = Number(s.replace(/[,\s₹]/g, ""));
  return s.trim() !== "" && Number.isFinite(n) && n > 0 ? n : null;
}

/** Digits only, for tel: and WhatsApp links. */
export const digits = (s: string): string => s.replace(/\D/g, "");

/** A design code made from a product name, like the web form: "Cotton Poplin 44" -> "COTTON-POPLIN-44". */
export const designNoFrom = (name: string): string => name.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toUpperCase().slice(0, 30);

/** Phone numbers are optional; when given they need at least 10 digits. */
export const phoneOk = (s: string): boolean => s.trim() === "" || digits(s).length >= 10;

/** Move a yyyy-mm-dd date by whole days, in local time. */
export function addDays(iso: string, n: number): string {
  const [y, m, d] = iso.split("-").map(Number) as [number, number, number];
  const dt = new Date(y, m - 1, d + n);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
}

/** Invoice status word for lists. */
export const docStatus = (d: { status: string; outstanding: number }): "Draft" | "Unpaid" | "Paid" => (d.status === "draft" ? "Draft" : d.outstanding > 0 ? "Unpaid" : "Paid");

/** The web print page for a document, opened in the phone's browser (the owner is already signed in there). */
export const printUrl = (webBase: string, id: string): string => `${webBase.replace(/\/$/, "")}/app/invoices/${id}/print`;

/** The API refuses a second party with the same name or phone unless `force` is sent; its message says "already". */
export const isDuplicateMsg = (m: string): boolean => /already (exists|used|has|saved)|same phone/i.test(m);
