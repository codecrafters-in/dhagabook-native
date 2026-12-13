import { createHmac, timingSafeEqual } from "node:crypto";
import { ForbiddenException, Inject, Injectable } from "@nestjs/common";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { friendly, tail10 } from "./meta";
import { open } from "./secret";

interface InMsg { id: string; from: string; type: string; text?: { body: string }; image?: Media; video?: Media; audio?: Media; document?: Media; sticker?: Media; button?: { text: string }; interactive?: { button_reply?: { title: string }; list_reply?: { title: string } }; location?: { name?: string; address?: string }; reaction?: { emoji: string } }
type Media = { id: string; mime_type?: string; caption?: string; filename?: string };
interface Status { id: string; status: "sent" | "delivered" | "read" | "failed"; errors?: { code?: number; message?: string; title?: string }[] }
export interface Hook { entry?: { changes?: { value?: { metadata?: { phone_number_id?: string }; messages?: InMsg[]; statuses?: Status[] } }[] }[] }

const KIND: Record<string, string> = { text: "text", image: "image", video: "video", audio: "audio", document: "document", sticker: "sticker", location: "location", contacts: "contact", interactive: "interactive", button: "interactive", reaction: "reaction" };
const RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3 };
const STOP = /^(stop|stop all|unsubscribe|cancel subscription)$/i, START = /^(start|subscribe|unstop)$/i;

/** Messages and delivery ticks that Meta pushes to the webhook. Each team has its own address, verify token and app secret. */
@Injectable()
export class WhatsappWebhookService {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private scope<T>(teamId: string, fn: () => Promise<T>) { return this.db.scoped({ "app.team_id": teamId }, fn); }

  /** Meta's one-time check when the webhook is saved: echo the challenge only if the verify token is ours. */
  async verify(teamId: string, mode: string | undefined, token: string | undefined, challenge: string | undefined): Promise<string> {
    const c = await this.scope(teamId, () => this.db.one<{ verify_token: string }>("SELECT verify_token FROM whatsapp_connections"));
    if (mode !== "subscribe" || !c || !c.verify_token || token !== c.verify_token) throw new ForbiddenException();
    return challenge ?? "";
  }

  /** The body must be signed with the team's Meta app secret. Without a saved secret nothing is accepted. */
  async receive(teamId: string, raw: Buffer | undefined, signature: string | undefined, body: Hook): Promise<void> {
    const c = await this.scope(teamId, () => this.db.one<{ app_secret_enc: string; phone_number_id: string }>("SELECT app_secret_enc, phone_number_id FROM whatsapp_connections"));
    if (!c || !c.app_secret_enc || !raw || !signature) throw new ForbiddenException();
    const want = Buffer.from(`sha256=${createHmac("sha256", open(c.app_secret_enc, this.cfg.whatsappSecret ?? this.cfg.jwtSecret, this.cfg.jwtSecret)).update(raw).digest("hex")}`);
    const got = Buffer.from(signature);
    if (want.length !== got.length || !timingSafeEqual(want, got)) throw new ForbiddenException();
    await this.scope(teamId, async () => {
      for (const e of body.entry ?? []) for (const ch of e.changes ?? []) {
        const v = ch.value;
        if (!v || v.metadata?.phone_number_id !== c.phone_number_id) continue;
        for (const m of v.messages ?? []) await this.incoming(m);
        for (const s of v.statuses ?? []) await this.tick(s);
      }
    });
  }

  private async incoming(m: InMsg) {
    const media = (m.image ?? m.video ?? m.audio ?? m.document ?? m.sticker) as Media | undefined;
    const body = m.text?.body ?? media?.caption ?? m.button?.text ?? m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? m.reaction?.emoji ?? [m.location?.name, m.location?.address].filter(Boolean).join(", ");
    const peer = m.from.replace(/\D/g, "");
    await this.db.q(
      `INSERT INTO whatsapp_messages (team_id, direction, peer, to_number, kind, body, wa_id, status, media_id, mime, filename, party_id)
       VALUES (app_tid(), 'in', $1, '', $2, $3, $4, 'received', $5, $6, $7, (SELECT id FROM parties WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = $8 AND phone <> '' LIMIT 1))
       ON CONFLICT (team_id, wa_id) WHERE wa_id IS NOT NULL DO NOTHING`,
      [peer, KIND[m.type] ?? "unknown", body, m.id, media?.id ?? null, media?.mime_type ?? "", media?.filename ?? "", tail10(peer)]);
    if (m.type === "text" && STOP.test(body.trim())) await this.db.q("INSERT INTO whatsapp_optouts (team_id, number) VALUES (app_tid(), $1) ON CONFLICT DO NOTHING", [tail10(peer)]);
    if (m.type === "text" && START.test(body.trim())) await this.db.q("DELETE FROM whatsapp_optouts WHERE number = $1", [tail10(peer)]);
  }

  /** Sent, delivered and read only move forward; a failure can arrive at any time. */
  private async tick(s: Status) {
    const m = await this.db.one<{ status: string }>("SELECT status FROM whatsapp_messages WHERE wa_id = $1 AND direction = 'out'", [s.id]);
    if (!m) return;
    if (s.status === "failed") {
      const e = s.errors?.[0];
      await this.db.q("UPDATE whatsapp_messages SET status = 'failed', error = $2 WHERE wa_id = $1", [s.id, friendly(e?.code, e?.message ?? e?.title ?? "unknown error")]);
      return;
    }
    if ((RANK[s.status] ?? 0) <= (RANK[m.status] ?? 0)) return;
    await this.db.q(
      `UPDATE whatsapp_messages SET status = $2, delivered_at = CASE WHEN $2 IN ('delivered','read') THEN coalesce(delivered_at, now()) ELSE delivered_at END,
        read_at = CASE WHEN $2 = 'read' THEN now() ELSE read_at END WHERE wa_id = $1`, [s.id, s.status]);
  }
}
