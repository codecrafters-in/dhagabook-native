import { Injectable } from "@nestjs/common";
import type { WhatsappChatMessage, WhatsappConversation, WhatsappThread } from "@dhagabook/shared";
import { Db } from "../db/db.service";

const PARTY = `(SELECT p.id FROM parties p WHERE p.phone <> '' AND right(regexp_replace(p.phone, '\\D', '', 'g'), 10) = right(%PEER%, 10) ORDER BY p.created_at LIMIT 1)`;
const DAY_MS = 24 * 3600 * 1000;

/** Chats: one per customer number, newest first, with unread counts and the 24-hour window. */
@Injectable()
export class WhatsappInboxService {
  constructor(private readonly db: Db) {}

  async conversations(q: string, before?: string): Promise<{ items: WhatsappConversation[]; next: string | null }> {
    const like = q ? `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%` : "";
    const rows = await this.db.q<WhatsappConversation & { lastInboundAt: Date | null }>(
      `WITH last AS (SELECT DISTINCT ON (peer) peer, body AS "lastBody", kind AS "lastKind", direction AS "lastDirection", status AS "lastStatus", created_at AS "lastAt"
                       FROM whatsapp_messages WHERE peer <> '' ORDER BY peer, created_at DESC)
       SELECT l.*, pp.id AS "partyId", pp.name AS "partyName",
              (SELECT count(*) FROM whatsapp_messages i WHERE i.peer = l.peer AND i.direction = 'in' AND i.created_at > coalesce((SELECT r.last_read_at FROM whatsapp_reads r WHERE r.peer = l.peer), 'epoch'))::int AS unread,
              (SELECT max(i.created_at) FROM whatsapp_messages i WHERE i.peer = l.peer AND i.direction = 'in') AS "lastInboundAt",
              EXISTS (SELECT 1 FROM whatsapp_optouts o WHERE o.number = right(l.peer, 10)) AS "optedOut"
         FROM last l LEFT JOIN parties pp ON pp.id = ${PARTY.replace("%PEER%", "l.peer")}
        WHERE ($1 = '' OR pp.name ILIKE $1 OR l.peer LIKE $1) AND ($2::timestamptz IS NULL OR l."lastAt" < $2::timestamptz)
        ORDER BY l."lastAt" DESC LIMIT 31`, [like, before ?? null]);
    const more = rows.length > 30, page = rows.slice(0, 30);
    const now = Date.now();
    return {
      items: page.map(({ lastInboundAt, ...r }) => ({ ...r, partyId: r.partyId ?? null, partyName: r.partyName ?? null, windowOpen: !!lastInboundAt && now - new Date(lastInboundAt).getTime() < DAY_MS })),
      next: more ? new Date(page[page.length - 1]!.lastAt).toISOString() : null,
    };
  }

  async unreadTotal(): Promise<number> {
    const r = await this.db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM whatsapp_messages i WHERE i.direction = 'in' AND i.created_at > coalesce((SELECT r.last_read_at FROM whatsapp_reads r WHERE r.peer = i.peer), 'epoch')`);
    return r?.n ?? 0;
  }

  /** Latest 60 messages (or the 60 before `before`), oldest first. */
  async thread(peer: string, before?: string): Promise<WhatsappThread> {
    const rows = await this.db.q<WhatsappChatMessage>(
      `SELECT id, direction, kind, body, status, error, created_at AS at, filename, mime, (media_id IS NOT NULL) AS "hasMedia"
         FROM whatsapp_messages WHERE peer = $1 AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz) ORDER BY created_at DESC LIMIT 61`, [peer, before ?? null]);
    const head = await this.db.one<{ partyId: string | null; partyName: string | null; lastIn: Date | null; optedOut: boolean }>(
      `SELECT pp.id AS "partyId", pp.name AS "partyName", (SELECT max(i.created_at) FROM whatsapp_messages i WHERE i.peer = $1 AND i.direction = 'in') AS "lastIn",
              EXISTS (SELECT 1 FROM whatsapp_optouts o WHERE o.number = right($1, 10)) AS "optedOut"
         FROM (SELECT 1) x LEFT JOIN parties pp ON pp.id = ${PARTY.replace("%PEER%", "$1")}`, [peer]);
    const ends = head?.lastIn ? new Date(new Date(head.lastIn).getTime() + DAY_MS) : null;
    return { peer, partyId: head?.partyId ?? null, partyName: head?.partyName ?? null, windowOpen: !!ends && ends.getTime() > Date.now(), windowEndsAt: ends && ends.getTime() > Date.now() ? ends.toISOString() : null,
      optedOut: head?.optedOut ?? false, more: rows.length > 60, messages: rows.slice(0, 60).reverse() };
  }

  async markRead(peer: string): Promise<void> {
    await this.db.q("INSERT INTO whatsapp_reads (team_id, peer) VALUES (app_tid(), $1) ON CONFLICT (team_id, peer) DO UPDATE SET last_read_at = now()", [peer]);
  }

  async setOptOut(peer: string, out: boolean): Promise<void> {
    if (out) await this.db.q("INSERT INTO whatsapp_optouts (team_id, number) VALUES (app_tid(), right($1, 10)) ON CONFLICT DO NOTHING", [peer]);
    else await this.db.q("DELETE FROM whatsapp_optouts WHERE number = right($1, 10)", [peer]);
  }
}
