import type { Db } from "../db/db.service";

/**
 * The starting template every new team gets. It is a constant, never a table a team can edit, so changing a team's
 * lists cannot touch the template or any other team. Idempotent: rerunning adds only what is missing.
 */
const SEED = {
  sizes: ["S", "M", "L", "XL", "XXL", "38", "40", "42", "44", "46"],
  colours: [["Black", "#000000"], ["White", "#FFFFFF"], ["Red", "#D32F2F"], ["Blue", "#1976D2"], ["Green", "#388E3C"], ["Yellow", "#FBC02D"], ["Pink", "#EC407A"], ["Maroon", "#800000"], ["Navy", "#1A237E"], ["Grey", "#757575"]],
  categories: ["Male", "Female", "Kids"],
  units: [["Pcs", "PCS"], ["Metre", "MTR"], ["Set", "SET"], ["Bundle", "BDL"], ["Kg", "KG"]],
  taxes: [["GST 0%", 0], ["GST 5%", 5], ["GST 12%", 12], ["GST 18%", 18]],
  terms: [["Immediate", 0], ["Net 15", 15], ["Net 30", 30]],
  godowns: [["Main godown", "godown"]],
  numbering: [
    { docType: "invoice", book: "gst", pattern: "FT/{FY}/{####}", resetFy: true },
    { docType: "quotation", book: "gst", pattern: "FT/Q/{####}", resetFy: false },
    { docType: "order", book: "ch", pattern: "CHO/{####}", resetFy: false },
    { docType: "invoice", book: "ch", pattern: "CHB/{####}", resetFy: false },
  ],
} as const;

/** Runs inside the request transaction with app.team_id and app.ch already set for the team. */
export async function seedTeam(db: Db, teamId: string): Promise<void> {
  const ins = (sql: string, rows: readonly (readonly unknown[])[]) => Promise.all(rows.map((r, i) => db.q(sql, [teamId, ...r, i])));
  await ins("INSERT INTO sizes (team_id, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", SEED.sizes.map((n) => [n]));
  await ins("INSERT INTO colours (team_id, name, hex, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.colours);
  await ins("INSERT INTO categories (team_id, name, sort) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING", SEED.categories.map((n) => [n]));
  await ins("INSERT INTO units (team_id, name, code, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.units);
  await ins("INSERT INTO tax_rates (team_id, name, rate, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.taxes);
  await ins("INSERT INTO payment_terms (team_id, name, days, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.terms);
  await ins("INSERT INTO godowns (team_id, name, kind, sort) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING", SEED.godowns);
  await db.q("INSERT INTO team_company (team_id) VALUES ($1) ON CONFLICT DO NOTHING", [teamId]);
  for (const n of SEED.numbering) {
    await db.q("INSERT INTO numbering_series (team_id, doc_type, book, pattern, reset_fy) VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING", [teamId, n.docType, n.book, n.pattern, n.resetFy]);
  }
}
