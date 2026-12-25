export const IMPORT_COLUMNS = ["name", "kind", "phone", "email", "gstin", "address", "city", "pincode", "creditDays", "openingAmount", "openingType", "openingDate", "book"];
const ALIASES: Record<string, string> = { "credit days": "creditDays", credit_days: "creditDays", "opening amount": "openingAmount", opening_amount: "openingAmount", "opening type": "openingType", opening_type: "openingType", "opening date": "openingDate", opening_date: "openingDate", type: "kind" };
export interface ImportSheet { name: string; rows: Record<string, string>[] }

/** The rows of a CSV file as the API takes them: known column names, empty cells left out. */
export function importRows(name: string, table: string[][]): ImportSheet {
  const head = (table[0] ?? []).map((h) => { const k = h.trim().toLowerCase(); return ALIASES[k] ?? IMPORT_COLUMNS.find((c) => c.toLowerCase() === k) ?? k; });
  if (!head.includes("name")) throw new Error("The first row must have a name column.");
  const rows = table.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()]).filter(([, v]) => v !== "")) as Record<string, string>);
  if (!rows.length) throw new Error("The file has no rows below the heading.");
  return { name, rows };
}
