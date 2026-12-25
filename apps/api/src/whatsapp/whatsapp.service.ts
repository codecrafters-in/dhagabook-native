import sharp from "sharp";
import { BadGatewayException, BadRequestException, ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import { whatsappNumber, type WhatsappStatus } from "@dhagabook/shared";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { friendly, graph, tail10 } from "./meta";
import { open, seal } from "./secret";
import { randomBytes } from "node:crypto";

@Injectable()
export class WhatsappService {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  async call(path: string, token: string, init: RequestInit = {}): Promise<{ ok: boolean; json: { error?: { code?: number; message?: string } } & Record<string, unknown> }> {
    let r: Response;
    try { r = await fetch(`${graph()}/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) }); }
    catch { throw new BadGatewayException("Could not reach WhatsApp. Try again in a minute."); }
    return { ok: r.ok, json: (await r.json().catch(() => ({}))) as never };
  }

  async status(): Promise<WhatsappStatus> {
    let c = await this.db.one<{ display_number: string; verified_name: string; verify_token: string; app_secret_enc: string; waba_id: string }>("SELECT display_number, verified_name, verify_token, app_secret_enc, waba_id FROM whatsapp_connections");
    if (c && !c.verify_token) { const t = randomBytes(16).toString("hex"); await this.db.q("UPDATE whatsapp_connections SET verify_token = $1", [t]); c = { ...c, verify_token: t }; }
    const tid = await this.db.one<{ t: string }>("SELECT app_tid()::text AS t");
    const recent = await this.db.q<WhatsappStatus["recent"][number]>(
      `SELECT m.id, m.to_number AS "to", m.peer, m.direction, m.kind, m.body, m.status, m.error, m.created_at AS at, p.name AS "partyName"
       FROM whatsapp_messages m LEFT JOIN parties p ON p.id = m.party_id ORDER BY m.created_at DESC LIMIT 30`);
    const n = await this.db.one<{ sent: number; got: number }>("SELECT count(*) FILTER (WHERE direction = 'out' AND status <> 'failed')::int AS sent, count(*) FILTER (WHERE direction = 'in')::int AS got FROM whatsapp_messages WHERE created_at >= date_trunc('month', now())");
    return { connected: !!c, displayNumber: c?.display_number ?? "", verifiedName: c?.verified_name ?? "", sentThisMonth: n?.sent ?? 0, receivedThisMonth: n?.got ?? 0,
      webhook: c ? { path: `/whatsapp/webhook/${tid?.t}`, verifyToken: c.verify_token, secured: !!c.app_secret_enc, wabaId: c.waba_id } : null, recent };
  }

  /** Checks the details with Meta before saving anything, so a wrong ID or token is caught here. */
  async connect(userId: string, b: { phoneNumberId: string; token: string; wabaId?: string; appSecret?: string }): Promise<WhatsappStatus> {
    const r = await this.call(`${b.phoneNumberId}?fields=display_phone_number,verified_name`, b.token);
    if (!r.ok) throw new BadRequestException(friendly(r.json.error?.code, r.json.error?.message ?? "unknown error"));
    await this.db.q(
      `INSERT INTO whatsapp_connections (team_id, phone_number_id, token_enc, display_number, verified_name, connected_by, verify_token, app_secret_enc, waba_id) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (team_id) DO UPDATE SET phone_number_id = $1, token_enc = $2, display_number = $3, verified_name = $4, connected_by = $5, connected_at = now(), waba_id = $8,
         app_secret_enc = CASE WHEN $7 <> '' THEN $7 ELSE whatsapp_connections.app_secret_enc END`,
      [b.phoneNumberId, seal(b.token, this.cfg.whatsappSecret ?? this.cfg.jwtSecret), String(r.json.display_phone_number ?? ""), String(r.json.verified_name ?? ""), userId, randomBytes(16).toString("hex"), b.appSecret ? seal(b.appSecret, this.cfg.whatsappSecret ?? this.cfg.jwtSecret) : "", b.wabaId ?? ""]);
    return this.status();
  }

  /** Numbers (last 10 digits) that replied STOP. Automatic and broadcast messages skip them. */
  async optouts(): Promise<{ numbers: string[] }> { return { numbers: (await this.db.q<{ number: string }>("SELECT number FROM whatsapp_optouts ORDER BY created_at")).map((r) => r.number) }; }

  /** The Meta app secret signs every webhook call; it is kept encrypted like the token. */
  async saveSecret(appSecret: string): Promise<WhatsappStatus> {
    await this.conn();
    await this.db.q("UPDATE whatsapp_connections SET app_secret_enc = $1", [seal(appSecret, this.cfg.whatsappSecret ?? this.cfg.jwtSecret)]);
    return this.status();
  }

  async disconnect(): Promise<WhatsappStatus> { await this.db.q("DELETE FROM whatsapp_connections"); return this.status(); }

  async conn() {
    const c = await this.db.one<{ phone_number_id: string; token_enc: string }>("SELECT phone_number_id, token_enc FROM whatsapp_connections");
    if (!c) throw new ConflictException("WhatsApp is not connected. Connect it under Settings, WhatsApp number.");
    return { id: c.phone_number_id, token: open(c.token_enc, this.cfg.whatsappSecret ?? this.cfg.jwtSecret, this.cfg.jwtSecret) };
  }

  private async log(to: string, kind: string, body: string, waId: string | null, error: string, file?: { filename: string; mime: string }, extra: { template?: string; code?: string } = {}) {
    await this.db.q(
      `INSERT INTO whatsapp_messages (team_id, to_number, peer, kind, body, wa_id, status, error, party_id, filename, mime, template_name, error_code)
       VALUES (app_tid(), $1, $1, $2, $3, $4, $5, $6, (SELECT id FROM parties WHERE right(regexp_replace(phone, '\\D', '', 'g'), 10) = $7 AND phone <> '' LIMIT 1), $8, $9, $10, $11)`, [to, kind, body, waId, error ? "failed" : "sent", error, tail10(to), file?.filename ?? "", file?.mime ?? "", extra.template ?? "", extra.code ?? ""]);
  }

  /** Sends one message and logs it. A refusal is logged and returned (not thrown), because a thrown error would undo the log entry. */
  async deliver(kind: string, to: string, body: string, payload: Record<string, unknown>, c: { id: string; token: string }, file?: { filename: string; mime: string }): Promise<string | undefined> {
    const template = String((payload.template as { name?: string } | undefined)?.name ?? "");
    const r = await this.call(`${c.id}/messages`, c.token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to, ...payload }) });
    if (!r.ok) { const code = r.json.error?.code, e = friendly(code, r.json.error?.message ?? "unknown error"); await this.log(to, kind, body, null, e, file, { template, code: code ? String(code) : "" }); return e; }
    await this.log(to, kind, body, (r.json.messages as { id: string }[] | undefined)?.[0]?.id ?? null, "", file, { template });
    return undefined;
  }

  private async answer(error: string | undefined): Promise<WhatsappStatus> { return { ...(await this.status()), ...(error ? { error } : {}) }; }

  numberOf(raw: string): string {
    const to = whatsappNumber(raw);
    if (!to) throw new BadRequestException("Type the WhatsApp number with its country code, for example 98765 43210");
    return to;
  }

  /** Meta's own "hello_world" template: the one message a brand-new number is allowed to send to anyone on its list. */
  async test(rawTo: string): Promise<WhatsappStatus> {
    return this.answer(await this.deliver("test", this.numberOf(rawTo), "hello_world", { type: "template", template: { name: "hello_world", language: { code: "en_US" } } }, await this.conn()));
  }

  async send(b: { to: string; text: string; pdf?: { filename: string; base64: string } }): Promise<WhatsappStatus> {
    const to = this.numberOf(b.to), c = await this.conn();
    if (!b.pdf) return this.answer(await this.deliver("text", to, b.text, { type: "text", text: { body: b.text } }, c));
    const bytes = Buffer.from(b.pdf.base64, "base64");
    if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new BadRequestException("That file is not a PDF");
    const form = new FormData();
    form.append("messaging_product", "whatsapp"); form.append("type", "application/pdf");
    form.append("file", new Blob([bytes], { type: "application/pdf" }), b.pdf.filename);
    const up = await this.call(`${c.id}/media`, c.token, { method: "POST", body: form });
    const mediaId = up.json.id as string | undefined;
    if (!up.ok || !mediaId) { const e = friendly(up.json.error?.code, up.json.error?.message ?? "upload failed"); await this.log(to, "document", b.text, null, e); return this.answer(e); }
    return this.answer(await this.deliver("document", to, b.text, { type: "document", document: { id: mediaId, filename: b.pdf.filename, caption: b.text } }, c));
  }

  /** Uploads a file to Meta and returns its media id, or the reason it was refused. */
  async upload(c: { id: string; token: string }, bytes: Buffer, mime: string, filename: string): Promise<{ id?: string; error?: string }> {
    const form = new FormData();
    form.append("messaging_product", "whatsapp"); form.append("type", mime);
    form.append("file", new Blob([new Uint8Array(bytes)], { type: mime }), filename);
    const up = await this.call(`${c.id}/media`, c.token, { method: "POST", body: form });
    const id = up.json.id as string | undefined;
    return up.ok && id ? { id } : { error: friendly(up.json.error?.code, up.json.error?.message ?? "upload failed") };
  }

  /** A free-form reply (text, or a photo, video, voice note or document). WhatsApp allows it only within 24 hours of the customer's last message. Returns the reason when it is refused. */
  async sendFree(peer: string, b: { text: string; file?: { filename: string; mime: string; base64: string } }): Promise<{ error?: string }> {
    const c = await this.conn();
    const last = await this.db.one<{ at: Date | null }>("SELECT max(created_at) AS at FROM whatsapp_messages WHERE peer = $1 AND direction = 'in'", [peer]);
    if (!last?.at || Date.now() - new Date(last.at).getTime() >= 24 * 3600 * 1000) {
      const e = "This customer has not messaged you in the last 24 hours, so WhatsApp only allows an approved template message. Send a template instead.";
      await this.log(peer, b.file ? "document" : "text", b.text, null, e, b.file);
      return { error: e };
    }
    if (!b.file) return { error: await this.deliver("text", peer, b.text, { type: "text", text: { body: b.text } }, c) };
    const mime = b.file.mime.toLowerCase();
    const bytes = Buffer.from(b.file.base64, "base64");
    const type = mime.startsWith("image/") ? "image" : mime.startsWith("video/") ? "video" : mime.startsWith("audio/") ? "audio" : "document";
    if (type === "image" && !/^image\/(jpeg|png)$/.test(mime)) throw new BadRequestException("WhatsApp accepts photos as JPEG or PNG");
    const up = await this.upload(c, bytes, mime, b.file.filename);
    if (!up.id) { await this.log(peer, type, b.text, null, up.error!, b.file); return { error: up.error }; }
    const media = { id: up.id, ...(type !== "audio" && b.text ? { caption: b.text } : {}), ...(type === "document" ? { filename: b.file.filename } : {}) };
    return { error: await this.deliver(type, peer, b.text, { type, [type]: media }, c, { filename: b.file.filename, mime }) };
  }

  /** The bytes of a photo, voice note or document a customer sent. */
  async media(messageId: string): Promise<{ bytes: Buffer; mime: string; filename: string }> {
    const m = await this.db.one<{ media_id: string | null; mime: string; filename: string }>("SELECT media_id, mime, filename FROM whatsapp_messages WHERE id = $1 AND direction = 'in'", [messageId]);
    if (!m?.media_id) throw new NotFoundException();
    const c = await this.conn();
    const meta = await this.call(m.media_id, c.token);
    const url = meta.json.url as string | undefined;
    if (!meta.ok || !url) throw new BadGatewayException("WhatsApp no longer has this file.");
    let r: Response;
    try { r = await fetch(url, { headers: { authorization: `Bearer ${c.token}` }, signal: AbortSignal.timeout(20_000) }); } catch { throw new BadGatewayException("Could not download the file from WhatsApp."); }
    if (!r.ok) throw new BadGatewayException("Could not download the file from WhatsApp.");
    return { bytes: Buffer.from(await r.arrayBuffer()), mime: m.mime || String(meta.json.mime_type ?? "application/octet-stream"), filename: m.filename };
  }

  /** Sends design photos with their captions one after another (a "carousel" of up to 10). Stops at the first refusal and says why. */
  async shareProducts(peer: string, items: { productId: string; caption: string }[]): Promise<{ error?: string; sent: number }> {
    const c = await this.conn();
    const last = await this.db.one<{ at: Date | null }>("SELECT max(created_at) AS at FROM whatsapp_messages WHERE peer = $1 AND direction = 'in'", [peer]);
    if (!last?.at || Date.now() - new Date(last.at).getTime() >= 24 * 3600 * 1000)
      return { sent: 0, error: "This customer has not messaged you in the last 24 hours, so WhatsApp only allows an approved template. Send a template first; once they reply you can share designs." };
    const opted = await this.db.one("SELECT 1 FROM whatsapp_optouts WHERE number = right($1, 10)", [peer]);
    if (opted) return { sent: 0, error: "This customer opted out. Do not message them until they send START." };
    let sent = 0;
    for (const it of items) {
      const img = await this.db.one<{ large: Buffer }>("SELECT large FROM product_images WHERE product_id = $1 ORDER BY (slot = 'front') DESC, position, created_at LIMIT 1", [it.productId]);
      const exists = await this.db.one("SELECT 1 FROM products WHERE id = $1", [it.productId]);
      if (!exists) throw new NotFoundException("A selected design no longer exists.");
      if (!img) { const e = await this.deliver("text", peer, it.caption, { type: "text", text: { body: it.caption } }, c); if (e) return { sent, error: e }; sent++; continue; }
      const jpeg = await sharp(img.large).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
      const up = await this.upload(c, jpeg, "image/jpeg", "design.jpg");
      if (!up.id) { await this.log(peer, "image", it.caption, null, up.error!, { filename: "design.jpg", mime: "image/jpeg" }); return { sent, error: up.error }; }
      const e = await this.deliver("image", peer, it.caption, { type: "image", image: { id: up.id, caption: it.caption } }, c, { filename: "design.jpg", mime: "image/jpeg" });
      if (e) return { sent, error: e };
      sent++;
    }
    return { sent };
  }
}
