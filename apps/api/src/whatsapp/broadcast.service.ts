import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { BROADCAST_PRICE_RS, templateVarCount, type WhatsappAudienceEstimate, type WhatsappBroadcast, type WhatsappBroadcastCounts, type WhatsappBroadcastDetail } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { WhatsappTemplatesService } from "./templates.service";

type Audience = { kind: "customer" | "vendor" | "agent"; city: string; partyIds: string[] };
type Vars = { source: "name" | "text"; text: string }[];
const BATCH = 25; // messages per call, so one request stays well inside the time limit
const PEER = `CASE WHEN length(regexp_replace(p.phone, '\\D', '', 'g')) = 10 THEN '91' || regexp_replace(p.phone, '\\D', '', 'g') ELSE regexp_replace(regexp_replace(p.phone, '\\D', '', 'g'), '^0+', '') END`;
const KIND = (k: string) => (k === "vendor" ? "p.is_vendor" : k === "agent" ? "p.is_agent" : "p.is_customer");
/** What WhatsApp really shows: delivered/read/failed from the message log win over our own "sent". */
const EFFECTIVE = `CASE WHEN m.status IN ('delivered','read','failed') THEN m.status ELSE i.status END`;

@Injectable()
export class WhatsappBroadcastService {
  constructor(private readonly db: Db, private readonly tpl: WhatsappTemplatesService) {}

  private where(a: Audience) {
    const args: unknown[] = []; let w = `NOT p.archived AND ${KIND(a.kind)}`;
    if (a.city) { args.push(a.city); w += ` AND lower(p.city) = lower($${args.length})`; }
    if (a.partyIds.length) { args.push(a.partyIds); w += ` AND p.id = ANY($${args.length}::uuid[])`; }
    return { w, args };
  }

  async estimate(a: Audience): Promise<WhatsappAudienceEstimate> {
    const { w, args } = this.where(a);
    const r = await this.db.one<{ total: number; noPhone: number; optedOut: number }>(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE p.phone_key = '' OR length(p.phone_key) < 10)::int AS "noPhone",
              count(*) FILTER (WHERE length(p.phone_key) >= 10 AND o.number IS NOT NULL)::int AS "optedOut"
         FROM parties p LEFT JOIN whatsapp_optouts o ON o.number = p.phone_key WHERE ${w}`, args);
    const total = r?.total ?? 0, noPhone = r?.noPhone ?? 0, optedOut = r?.optedOut ?? 0, sendable = total - noPhone - optedOut;
    return { total, sendable, noPhone, optedOut, costRs: Math.round(sendable * BROADCAST_PRICE_RS * 100) / 100 };
  }

  private async counts(id: string): Promise<WhatsappBroadcastCounts> {
    const rows = await this.db.q<{ s: keyof WhatsappBroadcastCounts; n: number }>(
      `SELECT ${EFFECTIVE} AS s, count(*)::int AS n FROM whatsapp_broadcast_items i LEFT JOIN whatsapp_messages m ON m.wa_id = i.wa_id AND i.wa_id IS NOT NULL WHERE i.broadcast_id = $1 GROUP BY 1`, [id]);
    const c: WhatsappBroadcastCounts = { queued: 0, sent: 0, delivered: 0, read: 0, failed: 0, skipped: 0 };
    for (const r of rows) c[r.s] = r.n;
    return c;
  }
  private total = (c: WhatsappBroadcastCounts) => c.queued + c.sent + c.delivered + c.read + c.failed + c.skipped;

  async list(): Promise<WhatsappBroadcast[]> {
    const rows = await this.db.q<WhatsappBroadcast>(`SELECT id, name, template_name AS "templateName", status, scheduled_at AS "scheduledAt", created_at AS "createdAt", finished_at AS "finishedAt" FROM whatsapp_broadcasts ORDER BY created_at DESC LIMIT 50`);
    for (const r of rows) { r.counts = await this.counts(r.id); r.total = this.total(r.counts); }
    return rows;
  }

  async get(id: string, status = ""): Promise<WhatsappBroadcastDetail> {
    const b = await this.db.one<WhatsappBroadcast & { vars: Vars; audience: { kind: string; city: string } }>(`SELECT id, name, template_name AS "templateName", status, scheduled_at AS "scheduledAt", created_at AS "createdAt", finished_at AS "finishedAt", vars, audience FROM whatsapp_broadcasts WHERE id = $1`, [id]);
    if (!b) throw new NotFoundException();
    b.counts = await this.counts(id); b.total = this.total(b.counts);
    const items = await this.db.q<WhatsappBroadcastDetail["items"][number]>(
      `SELECT i.id, i.party_name AS "partyName", i.peer, ${EFFECTIVE} AS status, CASE WHEN m.status = 'failed' THEN m.error ELSE i.error END AS error
         FROM whatsapp_broadcast_items i LEFT JOIN whatsapp_messages m ON m.wa_id = i.wa_id AND i.wa_id IS NOT NULL
        WHERE i.broadcast_id = $1 AND ($2 = '' OR ${EFFECTIVE} = $2) ORDER BY CASE ${EFFECTIVE} WHEN 'failed' THEN 0 WHEN 'queued' THEN 1 ELSE 2 END, i.party_name LIMIT 101`, [id, status]);
    return { ...b, items: items.slice(0, 100), moreItems: items.length > 100 };
  }

  /** Makes a draft and freezes the audience as a list of recipients, so later edits to customers do not change who gets it. */
  async create(userId: string, b: { name: string; templateId: string; vars: Vars; audience: Audience }): Promise<WhatsappBroadcastDetail> {
    const t = await this.db.one<{ name: string; status: string; body: string }>("SELECT name, status, body FROM whatsapp_templates WHERE id = $1", [b.templateId]);
    if (!t) throw new BadRequestException("Choose a template.");
    if (t.status !== "approved") throw new ConflictException("Only an approved template can be broadcast. Check its status under Templates.");
    const n = templateVarCount(t.body);
    if (b.vars.length < n || b.vars.slice(0, n).some((v) => v.source === "text" && !v.text)) throw new BadRequestException(`Fill all ${n} variable${n === 1 ? "" : "s"} of the template.`);
    const est = await this.estimate(b.audience);
    if (est.total === 0) throw new BadRequestException("No customers match this audience.");
    const row = (await this.db.one<{ id: string }>(`INSERT INTO whatsapp_broadcasts (team_id, name, template_id, template_name, vars, audience, created_by) VALUES (app_tid(), $1, $2, $3, $4, $5, $6) RETURNING id`,
      [b.name, b.templateId, t.name, JSON.stringify(b.vars.slice(0, n)), JSON.stringify(b.audience), userId]))!;
    const { w, args } = this.where(b.audience);
    await this.db.q(
      `INSERT INTO whatsapp_broadcast_items (team_id, broadcast_id, party_id, party_name, peer, status, error)
       SELECT app_tid(), $${args.length + 1}, p.id, p.name, ${PEER},
              CASE WHEN length(p.phone_key) < 10 OR o.number IS NOT NULL THEN 'skipped' ELSE 'queued' END,
              CASE WHEN length(p.phone_key) < 10 THEN 'No phone number on the customer' WHEN o.number IS NOT NULL THEN 'Customer opted out' ELSE '' END
         FROM parties p LEFT JOIN whatsapp_optouts o ON o.number = p.phone_key WHERE ${w}`, [...args, row.id]);
    return this.get(row.id);
  }

  /** Starts now, or at a later time. */
  async send(id: string, scheduledAt: string | null): Promise<WhatsappBroadcastDetail> {
    const b = await this.get(id);
    if (b.status !== "draft") throw new ConflictException("This broadcast was already started.");
    if (b.counts.queued === 0) throw new ConflictException("Nobody is left to send to.");
    if (scheduledAt && new Date(scheduledAt).getTime() < Date.now() + 60_000) throw new BadRequestException("Pick a time in the future.");
    await this.db.q(scheduledAt ? "UPDATE whatsapp_broadcasts SET status = 'scheduled', scheduled_at = $2 WHERE id = $1" : "UPDATE whatsapp_broadcasts SET status = 'sending', started_at = now() WHERE id = $1", scheduledAt ? [id, scheduledAt] : [id]);
    return scheduledAt ? this.get(id) : this.step(id);
  }

  async cancel(id: string): Promise<WhatsappBroadcastDetail> {
    const r = await this.db.q("UPDATE whatsapp_broadcasts SET status = 'cancelled', finished_at = now() WHERE id = $1 AND status IN ('draft','scheduled','sending') RETURNING id", [id]);
    if (!r.length) throw new ConflictException("This broadcast can no longer be cancelled.");
    return this.get(id);
  }

  async resendFailed(id: string): Promise<WhatsappBroadcastDetail> {
    const b = await this.get(id);
    if (b.status === "cancelled" || b.status === "draft" || b.status === "scheduled") throw new ConflictException("Nothing to resend yet.");
    await this.db.q("UPDATE whatsapp_broadcast_items SET status = 'queued', error = '', attempts = 0 WHERE broadcast_id = $1 AND status = 'failed'", [id]);
    await this.db.q("UPDATE whatsapp_broadcasts SET status = 'sending', finished_at = NULL WHERE id = $1", [id]);
    return this.step(id);
  }

  /** Sends the next few. Called again and again by the page (progress bar) and by the scheduled job until nothing is left. */
  async step(id: string): Promise<WhatsappBroadcastDetail> {
    const b = await this.db.one<{ status: string; template_id: string | null; vars: Vars; scheduled_at: Date | null }>("SELECT status, template_id, vars, scheduled_at FROM whatsapp_broadcasts WHERE id = $1 FOR UPDATE", [id]);
    if (!b) throw new NotFoundException();
    if (b.status === "scheduled" && b.scheduled_at && b.scheduled_at.getTime() <= Date.now()) { b.status = "sending"; await this.db.q("UPDATE whatsapp_broadcasts SET status = 'sending', started_at = now() WHERE id = $1", [id]); }
    if (b.status !== "sending") return this.get(id);
    const rows = await this.db.q<{ id: string; peer: string; party_name: string; attempts: number }>("SELECT id, peer, party_name, attempts FROM whatsapp_broadcast_items WHERE broadcast_id = $1 AND status = 'queued' ORDER BY party_name LIMIT $2 FOR UPDATE SKIP LOCKED", [id, BATCH]);
    for (const it of rows) {
      const { error, wait } = await this.sendOne(b.template_id, b.vars, it);
      if (wait) break; // over a Meta-friendly limit: the rest stay queued and go out on the next round
      if (error) { await this.db.q("UPDATE whatsapp_broadcast_items SET status = 'failed', error = $2, attempts = attempts + 1 WHERE id = $1", [it.id, error]); continue; }
      const m = await this.db.one<{ wa_id: string | null }>("SELECT wa_id FROM whatsapp_messages WHERE peer = $1 AND direction = 'out' ORDER BY created_at DESC LIMIT 1", [it.peer]);
      await this.db.q("UPDATE whatsapp_broadcast_items SET status = 'sent', wa_id = $2, attempts = attempts + 1, sent_at = now() WHERE id = $1", [it.id, m?.wa_id ?? null]);
    }
    const left = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM whatsapp_broadcast_items WHERE broadcast_id = $1 AND status = 'queued'", [id]);
    if (!left?.n) await this.db.q("UPDATE whatsapp_broadcasts SET status = 'done', finished_at = now() WHERE id = $1", [id]);
    return this.get(id);
  }

  private async sendOne(templateId: string | null, vars: Vars, it: { peer: string; party_name: string }): Promise<{ error: string; wait?: boolean }> {
    if (!templateId) return { error: "The template was deleted." };
    try { const r = await this.tpl.sendTo(it.peer, templateId, vars.map((v) => (v.source === "name" ? it.party_name : v.text))); return { error: r.error ?? "", wait: r.wait }; } catch (e) { return { error: e instanceof Error ? e.message : "Could not send" }; }
  }

  /** For the scheduled job: moves every sending or due broadcast of this team forward by one batch. */
  async tick(): Promise<number> {
    const ids = await this.db.q<{ id: string }>("SELECT id FROM whatsapp_broadcasts WHERE status = 'sending' OR (status = 'scheduled' AND scheduled_at <= now())");
    for (const r of ids) await this.step(r.id);
    return ids.length;
  }
}
