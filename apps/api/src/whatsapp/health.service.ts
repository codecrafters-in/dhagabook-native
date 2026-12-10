import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { TIER_LIMIT, type WhatsappFailure, type WhatsappHealth } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { friendly } from "./meta";
import { WhatsappService } from "./whatsapp.service";

@Injectable()
export class WhatsappHealthService {
  constructor(private readonly db: Db, private readonly wa: WhatsappService) {}

  /** Number quality and daily limit from Meta, plus our own 30-day delivery numbers and the messages that failed. */
  async health(): Promise<WhatsappHealth> {
    const conn = await this.db.one<{ phone_number_id: string }>("SELECT phone_number_id FROM whatsapp_connections");
    const empty = { sent: 0, delivered: 0, read: 0, failed: 0, received: 0 };
    if (!conn) return { connected: false, quality: "UNKNOWN", tier: "", tierLabel: "", perDay: null, error: null, stats: empty, failures: [] };
    let quality: WhatsappHealth["quality"] = "UNKNOWN", tier = "", error: string | null = null;
    try {
      const c = await this.wa.conn();
      const r = await this.wa.call(`${c.id}?fields=quality_rating,messaging_limit_tier`, c.token);
      if (r.ok) { const q = String(r.json.quality_rating ?? ""); quality = q === "GREEN" || q === "YELLOW" || q === "RED" ? q : "UNKNOWN"; tier = String(r.json.messaging_limit_tier ?? ""); }
      else error = friendly(r.json.error?.code, r.json.error?.message ?? "could not read the number's health");
    } catch (e) { error = e instanceof Error ? e.message : "Could not reach WhatsApp."; }
    const st = await this.db.one<typeof empty>(
      `SELECT count(*) FILTER (WHERE direction = 'out')::int AS sent, count(*) FILTER (WHERE direction = 'out' AND status IN ('delivered','read'))::int AS delivered,
              count(*) FILTER (WHERE direction = 'out' AND status = 'read')::int AS read, count(*) FILTER (WHERE direction = 'out' AND status = 'failed')::int AS failed,
              count(*) FILTER (WHERE direction = 'in')::int AS received FROM whatsapp_messages WHERE created_at > now() - interval '30 days'`);
    const failures = await this.db.q<WhatsappFailure>(
      `SELECT m.id, m.peer, pp.name AS "partyName", m.kind, m.body, m.error, m.created_at AS at, (m.kind = 'text') AS "canResend"
         FROM whatsapp_messages m LEFT JOIN parties pp ON pp.phone_key <> '' AND pp.phone_key = right(m.peer, 10)
        WHERE m.direction = 'out' AND m.status = 'failed' AND m.created_at > now() - interval '30 days' ORDER BY m.created_at DESC LIMIT 20`);
    const t = TIER_LIMIT[tier];
    if (!error) await this.db.q("UPDATE whatsapp_connections SET quality = $1, tier_per_day = $2", [quality === "UNKNOWN" ? "" : quality, t?.perDay ?? null]);
    return { connected: true, quality, tier, tierLabel: t?.label ?? (tier ? tier : "Not known yet"), perDay: t?.perDay ?? null, error, stats: st ?? empty, failures };
  }

  /** Sends a failed plain-text message again (the failed one is removed once the new one goes out). */
  async resend(id: string): Promise<{ error?: string }> {
    const m = await this.db.one<{ peer: string; kind: string; body: string; status: string }>("SELECT peer, kind, body, status FROM whatsapp_messages WHERE id = $1 AND direction = 'out'", [id]);
    if (!m) throw new NotFoundException();
    if (m.status !== "failed") throw new ConflictException("This message did not fail.");
    if (m.kind !== "text") throw new ConflictException("Only plain text messages can be resent from here. Open the chat to send it again.");
    const r = await this.wa.sendFree(m.peer, { text: m.body });
    if (!r.error) await this.db.q("DELETE FROM whatsapp_messages WHERE id = $1", [id]); // the new copy is in the chat; the failed one is resolved
    return r;
  }
}
