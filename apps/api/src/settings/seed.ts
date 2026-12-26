import type { Db } from "../db/db.service";

/**
 * The starting template every new team gets. It is a constant, never a table a team can edit, so changing a team's
 * lists cannot touch the template or any other team. Idempotent: rerunning adds only what is missing.
 * Values are the ones shown in the Settings screens of the design.
 */
const SEED = {
  sizes: ["36 inch", "44 inch", "58 inch", "60 inch", "2.5 m", "Free size"],
  colours: [["Indigo", "#3B4A9E"], ["Sky blue", "#86AEDB"], ["Wine", "#8A2E4B"], ["Natural", "#DDD0B6"], ["Teal", "#2C7A6C"]],
  categories: ["Cotton", "Rayon", "Linen", "Silk", "Khadi", "Blended", "Readymade"],
  // name, short code, used for, converts to
  units: [["Meter", "m", "Fabric", "1 m"], ["Roll", "roll", "Fabric rolls", "Meters set per roll"], ["Piece", "pc", "Ready-made, bundles", "1 pc"], ["Kilogram", "kg", "Yarn, dye", "1 kg"]],
  taxes: [["GST 0%", 0], ["GST 5%", 5], ["GST 12%", 12], ["GST 18%", 18]],
  // name, days, early discount %, early discount days, on agent collection
  terms: [["Cash", 0, 0, 0, false], ["15 days", 15, 0, 0, false], ["30 days", 30, 2, 10, false], ["45 days", 45, 0, 0, false], ["After agent collection", 0, 0, 0, true]],
  // name, kind, city
  godowns: [["Main godown", "godown", ""]],
} as const;

/** One row per numbering series. The "gst" book is the normal one; "ch" is the cash book and only visible with the CH right. */
export const NUMBERING = [
  { docType: "invoice", book: "gst", pattern: "INV-{####}", resetFy: true },
  { docType: "challan", book: "gst", pattern: "CH-{####}", resetFy: true },
  { docType: "order", book: "gst", pattern: "SO-{####}", resetFy: false },
  { docType: "purchase_order", book: "gst", pattern: "PO-{####}", resetFy: false },
  { docType: "credit_note", book: "gst", pattern: "CN-{####}", resetFy: true },
  { docType: "receipt", book: "gst", pattern: "RC-{####}", resetFy: true },
  { docType: "quotation", book: "gst", pattern: "QT-{####}", resetFy: false },
  { docType: "payment", book: "gst", pattern: "PV-{####}", resetFy: false },
  { docType: "bill", book: "gst", pattern: "PB-{####}", resetFy: true },
  { docType: "debit_note", book: "gst", pattern: "DN-{####}", resetFy: true },
  { docType: "order", book: "ch", pattern: "CHO/{####}", resetFy: false },
  { docType: "invoice", book: "ch", pattern: "CHB/{####}", resetFy: false },
  { docType: "receipt", book: "ch", pattern: "CHR/{####}", resetFy: false },
  { docType: "payment", book: "ch", pattern: "CHP/{####}", resetFy: false },
  { docType: "bill", book: "ch", pattern: "CHPB/{####}", resetFy: false },
  { docType: "debit_note", book: "ch", pattern: "CHD/{####}", resetFy: false },
  { docType: "credit_note", book: "ch", pattern: "CHC/{####}", resetFy: false },
] as const;

/** Runs inside the request transaction with app.team_id and app.ch already set for the team. */
export async function seedTeam(db: Db, teamId: string): Promise<void> {
  const ins = (sql: string, rows: readonly (readonly unknown[])[]) => Promise.all(rows.map((r, i) => db.q(sql, [teamId, ...r, i])));
  await ins("INSERT INTO sizes (team_id, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", SEED.sizes.map((n) => [n]));
  await ins("INSERT INTO colours (team_id, name, hex, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.colours);
  await ins("INSERT INTO categories (team_id, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", SEED.categories.map((n) => [n]));
  await ins("INSERT INTO units (team_id, name, code, used_for, converts_to, sort) VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING", SEED.units);
  await ins("INSERT INTO tax_rates (team_id, name, rate, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.taxes);
  await ins("INSERT INTO payment_terms (team_id, name, days, early_discount_pct, early_discount_days, on_agent, sort) VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING", SEED.terms);
  await ins("INSERT INTO godowns (team_id, name, kind, city, sort) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", SEED.godowns);
  // Money can be taken from the first bill. Skipped when the team has any account, so a renamed "Cash" does not come back.
  await db.q("INSERT INTO accounts (team_id, name, kind, book) SELECT $1::uuid, 'Cash', 'cash', 'gst' WHERE NOT EXISTS (SELECT 1 FROM accounts WHERE team_id = $1::uuid AND book = 'gst') ON CONFLICT DO NOTHING", [teamId]);
  await db.q("INSERT INTO team_company (team_id) VALUES ($1) ON CONFLICT DO NOTHING", [teamId]);
  // Other series (payments, bills, debit notes, CH receipts...) are created on first use by CompanyService.next.
  const first = new Set(["invoice/gst", "challan/gst", "order/gst", "purchase_order/gst", "credit_note/gst", "receipt/gst", "quotation/gst", "order/ch", "invoice/ch"]);
  for (const n of NUMBERING.filter((x) => first.has(`${x.docType}/${x.book}`))) {
    await db.q("INSERT INTO numbering_series (team_id, doc_type, book, pattern, reset_fy) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [teamId, n.docType, n.book, n.pattern, n.resetFy]);
  }
}
