import { Injectable } from "@nestjs/common";
import { TIER_LIMIT, type WhatsappLimitsSchema, type WhatsappLog, type WhatsappLogQuerySchema, type WhatsappUsage } from "@dhagabook/shared";
import type { z } from "zod";
import { Db } from "../db/db.service";

@Injectable()
export class WhatsappLogService {
  constructor(private readonly db: Db) {}

  /** Every message we tried to send, newest first, with the customer and the reason when it failed. */
  async list(q: z.output<typeof WhatsappLogQuerySchema>): Promise<WhatsappLog> {
    const w = ["m.direction = 'out'"], a: unknown[] = [];
    const add = (sql: string, v: unknown) => { a.push(v); w.push(sql.replace("?", `$${a.length}`)); };
    if (q.status === "failed") w.push("m.status = 'failed'"); else if (q.status === "sent") w.push("m.status <> 'failed'");
    if (q.template) add("m.template_name = ?", q.template);
    if (q.from) add("m.created_at >= ?::date", q.from);
    if (q.to) add("m.created_at < (?::date + 1)", q.to);
    if (q.q) { a.push(`%${q.q}%`); const i = a.length; w.push(`(coalesce(pp.name, '') ILIKE $${i} OR m.peer LIKE $${i} OR m.error ILIKE $${i})`); }
    const where = w.join(" AND ");
    const from = "FROM whatsapp_messages m LEFT JOIN parties pp ON pp.id = m.party_id";
    const rows = await this.db.q<WhatsappLog["rows"][number]>(
      `SELECT m.id, m.created_at AS at, m.peer, pp.name AS "partyName", m.kind, m.template_name AS "templateName", m.body, m.status, m.error, m.error_code AS "errorCode" ${from} WHERE ${where} ORDER BY m.created_at DESC LIMIT ${q.limit} OFFSET ${q.offset}`, a);
    const n = await this.db.one<{ total: number }>(`SELECT count(*)::int AS total ${from} WHERE ${where}`, a);
    const failed = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM whatsapp_messages WHERE direction = 'out' AND status = 'failed' AND created_at > now() - interval '7 days'");
    const templates = (await this.db.q<{ t: string }>("SELECT DISTINCT template_name AS t FROM whatsapp_messages WHERE direction = 'out' AND template_name <> '' ORDER BY 1")).map((r) => r.t);
    return { rows, total: n?.total ?? 0, failed: failed?.n ?? 0, templates };
  }

  async usage(): Promise<WhatsappUsage> {
    const c = await this.db.one<{ send_per_minute: number; daily_cap: number; tier_per_day: number | null; quality: string }>("SELECT send_per_minute, daily_cap, tier_per_day, quality FROM whatsapp_connections");
    const perMinute = c?.send_per_minute ?? 20, dailyCap = c?.daily_cap ?? 250, tier = c?.tier_per_day ?? null;
    const n = await this.db.one<{ m: number; d: number }>(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS m, count(DISTINCT peer) FILTER (WHERE status <> 'failed' AND kind = 'template' AND created_at > now() - interval '24 hours')::int AS d FROM whatsapp_messages WHERE direction = 'out'`);
    return { perMinute, dailyCap, tierPerDay: tier, effectiveCap: tier ? Math.min(dailyCap, tier) : dailyCap, sentLastMinute: n?.m ?? 0, customersToday: n?.d ?? 0, quality: c?.quality ?? "" };
  }

  async setLimits(b: z.output<typeof WhatsappLimitsSchema>): Promise<WhatsappUsage> {
    await this.db.q("UPDATE whatsapp_connections SET send_per_minute = $1, daily_cap = $2", [b.perMinute, b.dailyCap]);
    return this.usage();
  }
}
export const tierPerDay = (tier: string): number | null => TIER_LIMIT[tier]?.perDay ?? null;
