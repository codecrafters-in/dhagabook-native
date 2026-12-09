import { BadGatewayException, BadRequestException, ConflictException, Inject, Injectable } from "@nestjs/common";
import { whatsappNumber, type WhatsappStatus } from "@dhagabook/shared";
import { CONFIG, type AppConfig } from "../config";
import { Db } from "../db/db.service";
import { open, seal } from "./secret";

const graph = () => process.env.WHATSAPP_GRAPH_URL ?? "https://graph.facebook.com/v21.0";

/** What Meta's error codes mean for a shop owner. */
function friendly(code: number | undefined, msg: string): string {
  if (code === 190) return "The access token is wrong or has expired. Make a new permanent token and connect again.";
  if (code === 131047) return "This customer has not messaged you in the last 24 hours, so WhatsApp only allows an approved template message. Share the PDF from your own phone instead.";
  if (code === 131030) return "This number is not on the allowed list. While the number is in test mode, add the recipient under API Setup, To, Manage phone number list.";
  if (code === 131026) return "That number is not on WhatsApp, or cannot receive this message.";
  if (code === 100 || code === 33) return "The Phone number ID is wrong, or this token cannot use it.";
  return `WhatsApp refused the message: ${msg}`;
}

@Injectable()
export class WhatsappService {
  constructor(private readonly db: Db, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private async call(path: string, token: string, init: RequestInit = {}): Promise<{ ok: boolean; json: { error?: { code?: number; message?: string } } & Record<string, unknown> }> {
    let r: Response;
    try { r = await fetch(`${graph()}/${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) }, signal: AbortSignal.timeout(20_000) }); }
    catch { throw new BadGatewayException("Could not reach WhatsApp. Try again in a minute."); }
    return { ok: r.ok, json: (await r.json().catch(() => ({}))) as never };
  }

  async status(): Promise<WhatsappStatus> {
    const c = await this.db.one<{ display_number: string; verified_name: string }>("SELECT display_number, verified_name FROM whatsapp_connections");
    const recent = await this.db.q<WhatsappStatus["recent"][number]>(`SELECT id, to_number AS "to", kind, body, status, error, created_at AS at FROM whatsapp_messages ORDER BY created_at DESC LIMIT 30`);
    const n = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM whatsapp_messages WHERE status = 'sent' AND created_at >= date_trunc('month', now())");
    return { connected: !!c, displayNumber: c?.display_number ?? "", verifiedName: c?.verified_name ?? "", sentThisMonth: n?.n ?? 0, recent };
  }

  /** Checks the details with Meta before saving anything, so a wrong ID or token is caught here. */
  async connect(userId: string, b: { phoneNumberId: string; token: string }): Promise<WhatsappStatus> {
    const r = await this.call(`${b.phoneNumberId}?fields=display_phone_number,verified_name`, b.token);
    if (!r.ok) throw new BadRequestException(friendly(r.json.error?.code, r.json.error?.message ?? "unknown error"));
    await this.db.q(
      `INSERT INTO whatsapp_connections (team_id, phone_number_id, token_enc, display_number, verified_name, connected_by) VALUES (app_tid(), $1, $2, $3, $4, $5)
       ON CONFLICT (team_id) DO UPDATE SET phone_number_id = $1, token_enc = $2, display_number = $3, verified_name = $4, connected_by = $5, connected_at = now()`,
      [b.phoneNumberId, seal(b.token, this.cfg.jwtSecret), String(r.json.display_phone_number ?? ""), String(r.json.verified_name ?? ""), userId]);
    return this.status();
  }

  async disconnect(): Promise<WhatsappStatus> { await this.db.q("DELETE FROM whatsapp_connections"); return this.status(); }

  private async conn() {
    const c = await this.db.one<{ phone_number_id: string; token_enc: string }>("SELECT phone_number_id, token_enc FROM whatsapp_connections");
    if (!c) throw new ConflictException("WhatsApp is not connected. Connect it under Settings, WhatsApp number.");
    return { id: c.phone_number_id, token: open(c.token_enc, this.cfg.jwtSecret) };
  }

  private async log(to: string, kind: "test" | "text" | "document", body: string, waId: string | null, error: string) {
    await this.db.q("INSERT INTO whatsapp_messages (team_id, to_number, kind, body, wa_id, status, error) VALUES (app_tid(), $1, $2, $3, $4, $5, $6)", [to, kind, body, waId, error ? "failed" : "sent", error]);
  }

  /** Sends one message and logs it. A refusal is logged and returned (not thrown), because a thrown error would undo the log entry. */
  private async deliver(kind: "test" | "text" | "document", to: string, body: string, payload: Record<string, unknown>, c: { id: string; token: string }): Promise<string | undefined> {
    const r = await this.call(`${c.id}/messages`, c.token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ messaging_product: "whatsapp", to, ...payload }) });
    if (!r.ok) { const e = friendly(r.json.error?.code, r.json.error?.message ?? "unknown error"); await this.log(to, kind, body, null, e); return e; }
    await this.log(to, kind, body, (r.json.messages as { id: string }[] | undefined)?.[0]?.id ?? null, "");
    return undefined;
  }

  private async answer(error: string | undefined): Promise<WhatsappStatus> { return { ...(await this.status()), ...(error ? { error } : {}) }; }

  private numberOf(raw: string): string {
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
}
