import { BadRequestException, Injectable } from "@nestjs/common";
import { CompanySchema, financialYear, formatNumber, type Company, type NumberingSeries } from "@dhagabook/shared";
import { PREF_DEFAULTS, PREF_SCHEMAS, type PrefSection, type Prefs } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { NUMBERING } from "./seed";

const DEFAULT_SERIES: Record<string, { pattern: string; resetFy: boolean }> = Object.fromEntries(NUMBERING.map((n) => [`${n.docType}/${n.book}`, { pattern: n.pattern, resetFy: n.resetFy }]));

const COMPANY_SELECT = `legal_name AS "legalName", gstin, address, city, state, pincode, phone, email, fy_start_month AS "fyStartMonth", trade_name AS "tradeName", pan,
  bank_name AS "bankName", bank_holder AS "bankHolder", bank_account AS "bankAccount", bank_ifsc AS "bankIfsc", upi_id AS "upiId", coalesce(to_char(books_locked_till, 'YYYY-MM-DD'), '') AS "booksLockedTill"`;

/** The three sales documents that share one numbering setting. */
const SALES_SERIES = ["quotation", "order", "invoice"];

@Injectable()
export class CompanyService {
  constructor(private readonly db: Db) {}

  async get(): Promise<Company> {
    const r = await this.db.one<Company>(`SELECT ${COMPANY_SELECT} FROM team_company`);
    return r ?? CompanySchema.parse({});
  }

  /** The company as it prints on paper: the bank details come from the default Bank and cash account when one is set, else from the company form. */
  async forPrint(): Promise<Company> {
    const c = await this.get();
    const b = await this.db.one<{ bank_name: string; account_no: string; ifsc: string; upi_id: string; name: string }>("SELECT bank_name, account_no, ifsc, upi_id, name FROM accounts WHERE is_default_bank AND NOT archived AND kind = 'bank' LIMIT 1");
    if (!b || !(b.account_no || b.upi_id)) return c;
    return { ...c, bankName: b.bank_name || b.name, bankAccount: b.account_no, bankIfsc: b.ifsc, upiId: b.upi_id || c.upiId };
  }

  async put(teamId: string, c: Company): Promise<Company> {
    await this.db.q(
      `INSERT INTO team_company (team_id, legal_name, gstin, address, city, state, pincode, phone, email, fy_start_month, trade_name, pan, bank_name, bank_holder, bank_account, bank_ifsc, upi_id, books_locked_till)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)
       ON CONFLICT (team_id) DO UPDATE SET legal_name=$2, gstin=$3, address=$4, city=$5, state=$6, pincode=$7, phone=$8, email=$9, fy_start_month=$10, trade_name=$11, pan=$12,
         bank_name=$13, bank_holder=$14, bank_account=$15, bank_ifsc=$16, upi_id=$17, books_locked_till=$18, updated_at=now()`,
      [teamId, c.legalName, c.gstin, c.address, c.city, c.state, c.pincode, c.phone, c.email, c.fyStartMonth, c.tradeName, c.pan, c.bankName, c.bankHolder, c.bankAccount, c.bankIfsc, c.upiId, c.booksLockedTill || null]);
    return this.get();
  }

  /** Counts for the Home checklist: products, parties and invoices that exist (cancelled invoices do not count). */
  async started(): Promise<{ products: number; parties: number; invoices: number }> {
    const r = await this.db.one<{ products: number; parties: number; invoices: number }>(
      "SELECT (SELECT count(*) FROM products)::int AS products, (SELECT count(*) FROM parties)::int AS parties, (SELECT count(*) FROM sales_docs WHERE kind = 'invoice' AND status <> 'cancelled')::int AS invoices");
    return r!;
  }

  /** One preference block (branding, whatsapp, ...) with the design's defaults filled in for anything not saved yet. */
  async pref<K extends PrefSection>(section: K): Promise<Prefs[K]> {
    const row = await this.db.one<{ v: Partial<Prefs[K]> | null }>("SELECT prefs -> $1 AS v FROM team_company", [section]);
    const merged = { ...PREF_DEFAULTS[section], ...(row?.v ?? {}) };
    const ok = PREF_SCHEMAS[section].safeParse(merged);
    return (ok.success ? ok.data : PREF_DEFAULTS[section]) as Prefs[K];
  }

  async putPref<K extends PrefSection>(teamId: string, section: K, value: Prefs[K]): Promise<Prefs[K]> {
    await this.db.q("INSERT INTO team_company (team_id, prefs) VALUES ($1, jsonb_build_object($2::text, $3::jsonb)) ON CONFLICT (team_id) DO UPDATE SET prefs = team_company.prefs || jsonb_build_object($2::text, $3::jsonb), updated_at = now()", [teamId, section, JSON.stringify(value)]);
    return this.pref(section);
  }

  async series(now = new Date()): Promise<NumberingSeries[]> {
    const fy = financialYear(now, (await this.get()).fyStartMonth);
    // Every normal (GST book) document type shows in Numbering, even before its first use: give older teams the series they are missing.
    for (const [key, d] of Object.entries(DEFAULT_SERIES)) {
      const [docType, book] = key.split("/") as [string, "gst" | "ch"];
      if (book === "gst") await this.db.q("INSERT INTO numbering_series (team_id, doc_type, book, pattern, reset_fy) VALUES (app_tid(), $1, $2, $3, $4) ON CONFLICT DO NOTHING", [docType, book, d.pattern, d.resetFy]);
    }
    const rows = await this.db.q<{ id: string; docType: string; book: "gst" | "ch"; pattern: string; resetFy: boolean; counter: number }>(
      `SELECT s.id, s.doc_type AS "docType", s.book, s.pattern, s.reset_fy AS "resetFy",
              coalesce((SELECT c.counter FROM numbering_counters c WHERE c.series_id = s.id AND c.fy = CASE WHEN s.reset_fy AND s.pattern LIKE '%{FY}%' THEN $1 ELSE '' END), 0) AS counter
       FROM numbering_series s ORDER BY s.doc_type, s.book`, [fy]);
    return rows.map((r) => ({ id: r.id, docType: r.docType, book: r.book, pattern: r.pattern, resetFy: r.resetFy, next: r.counter + 1, preview: formatNumber(r.pattern, r.counter + 1, fy) }));
  }

  async patchSeries(id: string, p: { pattern?: string; resetFy?: boolean; next?: number }): Promise<NumberingSeries | undefined> {
    if (p.next !== undefined) {
      // Only forward: moving the counter back could issue a number twice. Fine to skip ahead (e.g. when switching from paper books).
      const cur = (await this.series()).find((s) => s.id === id);
      if (!cur) return undefined;
      if (p.next < cur.next) throw new BadRequestException(`The next number cannot go back below ${cur.next}. Numbers are never reused.`);
      const fy = financialYear(new Date(), (await this.get()).fyStartMonth), sr = await this.db.one<{ resets: boolean }>("SELECT (reset_fy AND pattern LIKE '%{FY}%') AS resets FROM numbering_series WHERE id = $1", [id]);
      await this.db.q("INSERT INTO numbering_counters (team_id, series_id, fy, counter) VALUES (app_tid(), $1, $2, $3) ON CONFLICT (series_id, fy) DO UPDATE SET counter = $3", [id, sr?.resets === false ? "" : fy, p.next - 1]);
      await this.db.q("UPDATE numbering_series SET counter = $2, fy = $3 WHERE id = $1", [id, p.next - 1, fy]);
    }
    await this.db.q("UPDATE numbering_series SET pattern = coalesce($2, pattern), reset_fy = coalesce($3, reset_fy) WHERE id = $1", [id, p.pattern ?? null, p.resetFy ?? null]);
    // Quotes, orders and invoices are one setting: the prefix and the yearly restart are shared, while each keeps its own count.
    const me = await this.db.one<{ docType: string; book: string }>('SELECT doc_type AS "docType", book FROM numbering_series WHERE id = $1', [id]);
    if (me && me.book === "gst" && SALES_SERIES.includes(me.docType) && (p.pattern !== undefined || p.resetFy !== undefined))
      await this.db.q("UPDATE numbering_series SET pattern = coalesce($2, pattern), reset_fy = coalesce($3, reset_fy) WHERE doc_type = ANY($1::text[]) AND book = 'gst' AND id <> $4", [SALES_SERIES, p.pattern ?? null, p.resetFy ?? null, id]);
    return (await this.series()).find((s) => s.id === id);
  }

  /**
   * Takes the next number of a series. The series row is locked, so two requests can never get the same number, and a counter
   * only goes up (deleting a document never frees its number). The financial year comes from the DOCUMENT DATE, and each year has its own
   * counter (if the series resets yearly), so a back-dated or future-dated invoice never disturbs another year's numbers.
   */
  async next(docType: string, book: "gst" | "ch", date: Date | string = new Date()): Promise<string> {
    const when = typeof date === "string" ? new Date(`${date.slice(0, 10)}T00:00:00Z`) : date;
    const fy = financialYear(when, (await this.get()).fyStartMonth);
    const find = () => this.db.one<{ id: string; pattern: string; reset_fy: boolean; fy: string; counter: number }>(
      "SELECT id, pattern, reset_fy, fy, counter FROM numbering_series WHERE doc_type = $1 AND book = $2 FOR UPDATE", [docType, book]);
    let s = await find();
    if (!s) {
      // Teams created before a document type existed get its default series on first use.
      const d = DEFAULT_SERIES[`${docType}/${book}`];
      if (!d) throw new Error(`No numbering series for ${docType}/${book}`);
      await this.db.q("INSERT INTO numbering_series (team_id, doc_type, book, pattern, reset_fy) VALUES (app_tid(), $1, $2, $3, $4) ON CONFLICT DO NOTHING", [docType, book, d.pattern, d.resetFy]);
      s = await find();
      if (!s) throw new Error(`No numbering series for ${docType}/${book}`);
    }
    // A series restarts each year only when its pattern carries the year; otherwise a restart would repeat numbers.
    const resets = s.reset_fy && s.pattern.includes("{FY}"), key = resets ? fy : "";
    const row = await this.db.one<{ counter: number }>(
      "INSERT INTO numbering_counters (team_id, series_id, fy, counter) VALUES (app_tid(), $1, $2, 1) ON CONFLICT (series_id, fy) DO UPDATE SET counter = numbering_counters.counter + 1 RETURNING counter", [s.id, key]);
    const counter = row!.counter;
    if (!resets || fy >= s.fy) await this.db.q("UPDATE numbering_series SET counter = $2, fy = $3 WHERE id = $1", [s.id, counter, fy]);
    return formatNumber(s.pattern, counter, fy);
  }
}
