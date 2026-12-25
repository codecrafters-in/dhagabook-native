import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { fillTemplate, templateVarCount, templateVarProblems, type WhatsappTemplate } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { friendly } from "./meta";
import { WhatsappService } from "./whatsapp.service";

type Input = Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt" | "headerFormat" | "buttons" | "unsupported">;
const COLS = `id, name, language, category, header_text AS "headerText", body, footer, examples, header_format AS "headerFormat", buttons, unsupported, status, reject_reason AS "rejectReason", updated_at AS "updatedAt"`;

@Injectable()
export class WhatsappTemplatesService {
  constructor(private readonly db: Db, private readonly wa: WhatsappService) {}

  list(): Promise<WhatsappTemplate[]> { return this.db.q<WhatsappTemplate>(`SELECT ${COLS} FROM whatsapp_templates ORDER BY updated_at DESC`); }

  private async get(id: string) {
    const t = await this.db.one<WhatsappTemplate & { meta_id: string }>(`SELECT ${COLS}, meta_id FROM whatsapp_templates WHERE id = $1`, [id]);
    if (!t) throw new NotFoundException();
    return t;
  }

  async create(b: Input): Promise<WhatsappTemplate> {
    try {
      return (await this.db.one<WhatsappTemplate>(`INSERT INTO whatsapp_templates (team_id, name, language, category, header_text, body, footer, examples, header_format) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, $7, CASE WHEN $4 <> '' THEN 'TEXT' ELSE 'NONE' END) RETURNING ${COLS}`,
        [b.name, b.language, b.category, b.headerText, b.body, b.footer, JSON.stringify(b.examples)]))!;
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("You already have a template with this name and language."); throw e; }
  }

  async update(id: string, b: Input): Promise<WhatsappTemplate> {
    const t = await this.get(id);
    if (t.status === "pending" || t.status === "approved") throw new ConflictException("An approved or pending template cannot be edited. Copy it into a new template instead.");
    try {
      return (await this.db.one<WhatsappTemplate>(`UPDATE whatsapp_templates SET name = $2, language = $3, category = $4, header_text = $5, header_format = CASE WHEN $5 <> '' THEN 'TEXT' ELSE 'NONE' END, buttons = '[]', unsupported = '', body = $6, footer = $7, examples = $8, status = 'draft', reject_reason = '', updated_at = now() WHERE id = $1 RETURNING ${COLS}`,
        [id, b.name, b.language, b.category, b.headerText, b.body, b.footer, JSON.stringify(b.examples)]))!;
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("You already have a template with this name and language."); throw e; }
  }

  async remove(id: string): Promise<void> {
    const t = await this.get(id);
    if (t.meta_id) { // also remove it at Meta, best effort
      const w = await this.waba();
      if (w) await this.wa.call(`${w.waba}/message_templates?name=${encodeURIComponent(t.name)}`, w.token, { method: "DELETE" }).catch(() => undefined);
    }
    await this.db.q("DELETE FROM whatsapp_templates WHERE id = $1", [id]);
  }

  private async waba(): Promise<{ waba: string; token: string } | null> {
    const c = await this.db.one<{ waba_id: string }>("SELECT waba_id FROM whatsapp_connections");
    if (!c) throw new ConflictException("WhatsApp is not connected. Connect it under Settings, WhatsApp number.");
    if (!c.waba_id) return null;
    return { waba: c.waba_id, token: (await this.wa.conn()).token };
  }
  private async needWaba() {
    const w = await this.waba();
    if (!w) throw new ConflictException("Add your WhatsApp Business Account ID under Settings, WhatsApp number, to send templates to Meta for approval.");
    return w;
  }

  /**
   * Changes the words of a template that is already in Meta and sends it for approval again (Meta usually answers within a day; the old wording keeps working
   * meanwhile only if Meta allows it, so edit at quiet times). Meta allows one edit a day and ten a month per approved template.
   */
  async editAtMeta(id: string, b: Pick<WhatsappTemplate, "headerText" | "body" | "footer" | "examples">): Promise<WhatsappTemplate & { error?: string }> {
    const t = await this.get(id), w = await this.needWaba();
    if (!t.meta_id) throw new ConflictException("This template was not sent to Meta yet. Use Send for approval.");
    if (t.status === "pending") throw new ConflictException("Meta is already reviewing this template. Wait for the answer first.");
    if (t.unsupported || (t.headerFormat && !["NONE", "TEXT"].includes(t.headerFormat)) || (t.buttons ?? []).some((x) => x.type === "URL" && /\{\{\d\}\}/.test(x.url ?? "")))
      throw new ConflictException("This template has a PDF or photo header or a link button. Change it in Meta, then press Import from Meta.");
    const n = templateVarCount(b.body);
    const components: object[] = [];
    if (b.headerText) components.push({ type: "HEADER", format: "TEXT", text: b.headerText });
    components.push({ type: "BODY", text: b.body, ...(n ? { example: { body_text: [b.examples.slice(0, n)] } } : {}) });
    if (b.footer) components.push({ type: "FOOTER", text: b.footer });
    const btns = (t.buttons ?? []).map((x) => (x.type === "QUICK_REPLY" ? { type: "QUICK_REPLY", text: x.text } : x.type === "PHONE_NUMBER" ? { type: "PHONE_NUMBER", text: x.text, phone_number: x.phone } : { type: "URL", text: x.text, url: x.url }));
    if (btns.length) components.push({ type: "BUTTONS", buttons: btns });
    const r = await this.wa.call(t.meta_id, w.token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ components }) });
    if (!r.ok) {
      const msg = String((r.json.error as { error_user_msg?: string; message?: string } | undefined)?.error_user_msg ?? r.json.error?.message ?? "Meta refused the change");
      return { ...(await this.get(id)), error: r.json.error?.code === 190 ? friendly(190, msg) : msg };
    }
    await this.db.q("UPDATE whatsapp_templates SET header_text = $2, header_format = CASE WHEN $2 <> '' THEN 'TEXT' ELSE 'NONE' END, body = $3, footer = $4, examples = $5, status = 'pending', reject_reason = '', updated_at = now() WHERE id = $1", [id, b.headerText, b.body, b.footer, JSON.stringify(b.examples)]);
    return this.get(id);
  }

  /** Sends a draft or rejected template to Meta for approval. */
  async submit(id: string): Promise<WhatsappTemplate & { error?: string }> {
    const t = await this.get(id), w = await this.needWaba();
    if (t.status !== "draft" && t.status !== "rejected") throw new ConflictException("This template was already sent to Meta.");
    const n = templateVarCount(t.body);
    const components: object[] = [];
    if (t.headerText) components.push({ type: "HEADER", format: "TEXT", text: t.headerText });
    components.push({ type: "BODY", text: t.body, ...(n ? { example: { body_text: [t.examples.slice(0, n)] } } : {}) });
    if (t.footer) components.push({ type: "FOOTER", text: t.footer });
    const r = await this.wa.call(`${w.waba}/message_templates`, w.token, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: t.name, language: t.language, category: t.category, components }) });
    if (!r.ok) {
      const msg = String((r.json.error as { error_user_msg?: string; message?: string } | undefined)?.error_user_msg ?? r.json.error?.message ?? "Meta refused the template");
      const reason = r.json.error?.code === 190 ? friendly(190, msg) : msg;
      await this.db.q("UPDATE whatsapp_templates SET status = 'rejected', reject_reason = $2, updated_at = now() WHERE id = $1", [id, reason]);
      return { ...(await this.get(id)), error: reason };
    }
    await this.db.q("UPDATE whatsapp_templates SET status = 'pending', meta_id = $2, reject_reason = '', updated_at = now() WHERE id = $1", [id, String(r.json.id ?? "")]);
    return this.get(id);
  }

  /**
   * Pulls every template of the WhatsApp Business Account from Meta: status of the ones we know, and the ones made in Meta (for example the approved
   * templates from Odoo) are added with their PDF or image header and buttons. A part we cannot send yet marks the template "unsupported" with the reason.
   */
  async sync(): Promise<{ templates: WhatsappTemplate[]; found: number; added: number; usable: number; error?: string }> {
    const w = await this.needWaba();
    type Btn = { type: string; text?: string; url?: string; phone_number?: string };
    type Comp = { type: string; text?: string; format?: string; buttons?: Btn[]; example?: { body_text?: string[][] } };
    type M = { id: string; name: string; language: string; status: string; category: string; rejected_reason?: string; parameter_format?: string; components?: Comp[] };
    const all: M[] = [];
    let path: string | null = `${w.waba}/message_templates?limit=100&fields=id,name,language,status,category,rejected_reason,parameter_format,components`;
    for (let page = 0; path && page < 10; page++) {
      const r = await this.wa.call(path, w.token);
      if (!r.ok) return { templates: await this.list(), found: all.length, added: 0, usable: 0, error: friendly(r.json.error?.code, r.json.error?.message ?? "could not read templates") };
      all.push(...((r.json.data as M[] | undefined) ?? []));
      const next = (r.json.paging as { next?: string } | undefined)?.next;
      path = next ? next.replace(/^https:\/\/graph\.facebook\.com\/v[\d.]+\//, "") : null;
    }
    let added = 0;
    for (const m of all) {
      const status = m.status.toLowerCase(), ok = ["approved", "pending", "rejected", "paused", "disabled"].includes(status) ? status : "pending";
      const reason = m.rejected_reason && m.rejected_reason !== "NONE" ? m.rejected_reason : "";
      const hdr = m.components?.find((c) => c.type === "HEADER"), bodyC = m.components?.find((c) => c.type === "BODY"), foot = m.components?.find((c) => c.type === "FOOTER");
      const btns = m.components?.find((c) => c.type === "BUTTONS")?.buttons ?? [];
      const format = (hdr?.format ?? "NONE").toUpperCase();
      const buttons = btns.filter((b) => ["URL", "QUICK_REPLY", "PHONE_NUMBER"].includes(b.type)).map((b) => ({ type: b.type, text: b.text ?? "", ...(b.url ? { url: b.url } : {}), ...(b.phone_number ? { phone: b.phone_number } : {}) }));
      const why: string[] = [];
      if (["VIDEO", "LOCATION", "GIF"].includes(format)) why.push(`${format.toLowerCase()} header`);
      if (m.parameter_format === "NAMED") why.push("named variables");
      if (btns.some((b) => !["URL", "QUICK_REPLY", "PHONE_NUMBER"].includes(b.type))) why.push("special buttons (copy code, flow or catalogue)");
      if (m.components?.some((c) => !["HEADER", "BODY", "FOOTER", "BUTTONS"].includes(c.type))) why.push("carousel or limited-time offer");
      if (m.category === "AUTHENTICATION") why.push("one-time-password message");
      const unsupported = why.length ? `Uses ${why.join(", ")}, which cannot be sent from here yet.` : "";
      const examples = JSON.stringify(bodyC?.example?.body_text?.[0] ?? []);
      const headerText = format === "TEXT" ? (hdr?.text ?? "") : "";
      const hf = ["NONE", "TEXT", "DOCUMENT", "IMAGE", "VIDEO", "LOCATION"].includes(format) ? format : "NONE";
      const upd = await this.db.q("UPDATE whatsapp_templates SET status = $3, reject_reason = $4, meta_id = $5, header_format = $6, buttons = $7, unsupported = $8, updated_at = now() WHERE name = $1 AND language = $2 RETURNING id", [m.name, m.language, ok, reason, m.id, hf, JSON.stringify(buttons), unsupported]);
      if (upd.length) continue;
      const body = bodyC?.text;
      if (!body || !/^[a-z][a-z0-9_]{0,59}$/.test(m.name) || !["UTILITY", "MARKETING", "AUTHENTICATION"].includes(m.category)) continue;
      await this.db.q(`INSERT INTO whatsapp_templates (team_id, name, language, category, header_text, body, footer, examples, status, reject_reason, meta_id, header_format, buttons, unsupported) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13) ON CONFLICT DO NOTHING`,
        [m.name, m.language, m.category === "MARKETING" ? "MARKETING" : "UTILITY", headerText, body.slice(0, 1024), foot?.text ?? "", examples, ok, reason, m.id, hf, JSON.stringify(buttons), unsupported]);
      added++;
    }
    const templates = await this.list();
    return { templates, found: all.length, added, usable: templates.filter((t) => t.status === "approved" && !t.unsupported).length };
  }

  /**
   * Meta's rules, kept for the shop: send slowly (a cap per minute), message only so many different customers in 24 hours (the lower of your cap and
   * Meta's limit for this number), and stop marketing messages when Meta rates the number Red. Returns why it must wait, or null to go ahead.
   */
  private async mustWait(peer: string, category: string): Promise<string | null> {
    const c = await this.db.one<{ send_per_minute: number; daily_cap: number; tier_per_day: number | null; quality: string }>("SELECT send_per_minute, daily_cap, tier_per_day, quality FROM whatsapp_connections");
    if (!c) return null;
    if (category === "MARKETING" && c.quality === "RED") return "Marketing messages are paused: Meta rates this number Red because customers blocked or reported messages. Send only bills and reminders until it recovers.";
    const n = await this.db.one<{ m: number; d: number; known: boolean }>(
      `SELECT count(*) FILTER (WHERE created_at > now() - interval '1 minute')::int AS m,
              count(DISTINCT peer) FILTER (WHERE status <> 'failed' AND kind = 'template' AND created_at > now() - interval '24 hours')::int AS d,
              coalesce(bool_or(peer = $1 AND status <> 'failed' AND kind = 'template' AND created_at > now() - interval '24 hours'), false) AS known FROM whatsapp_messages WHERE direction = 'out'`, [peer]);
    if ((n?.m ?? 0) >= c.send_per_minute) return `Sending slowly to follow WhatsApp's limits (${c.send_per_minute} a minute). It will go out in a minute.`;
    const cap = c.tier_per_day ? Math.min(c.daily_cap, c.tier_per_day) : c.daily_cap;
    if (!n?.known && (n?.d ?? 0) >= cap) return `Daily limit reached: ${n?.d} customers messaged in the last 24 hours (limit ${cap}). Going over can get the number limited by Meta. It will go out when the count drops, or raise your cap under Settings, WhatsApp number.`;
    return null;
  }

  /** Sends an approved template to a customer (works any time, also after the 24-hour window). A PDF or photo header needs `file`; a URL button that ends in {{1}} needs `buttonVars`. */
  async sendTo(peer: string, templateId: string, vars: string[], extra: { buttonVars?: string[]; file?: { filename: string; mime: string; base64: string } } = {}): Promise<{ error?: string; wait?: boolean }> {
    const t = await this.get(templateId);
    if (t.status !== "approved") throw new ConflictException("Only an approved template can be sent. Check its status first.");
    if (t.unsupported) throw new ConflictException(t.unsupported);
    const n = templateVarCount(t.body);
    if (vars.filter((v) => v).length < n) throw new BadRequestException(`Fill all ${n} variable${n === 1 ? "" : "s"}.`);
    const bad = templateVarProblems(t.body, vars);
    if (bad.length) throw new BadRequestException(`${bad[0]}. The message was not sent.`);
    const opted = await this.db.one("SELECT 1 FROM whatsapp_optouts WHERE number = right($1, 10)", [peer]);
    if (opted) throw new ConflictException("This customer opted out. Do not message them until they send START.");
    const hold = await this.mustWait(peer, t.category);
    if (hold) return { error: hold, wait: !/paused/.test(hold) };
    const c = await this.wa.conn();
    const components: object[] = [];
    let shown = "";
    if (t.headerFormat === "DOCUMENT" || t.headerFormat === "IMAGE") {
      const kind = t.headerFormat === "DOCUMENT" ? "document" : "image";
      if (!extra.file) throw new BadRequestException(kind === "document" ? "This template sends a PDF. Attach the PDF (for example the invoice) first." : "This template sends a photo. Attach the photo first.");
      const mime = extra.file.mime.toLowerCase(), bytes = Buffer.from(extra.file.base64, "base64");
      if (kind === "document" && (mime !== "application/pdf" || bytes.subarray(0, 5).toString() !== "%PDF-")) throw new BadRequestException("That file is not a PDF");
      if (kind === "image" && !/^image\/(jpeg|png)$/.test(mime)) throw new BadRequestException("WhatsApp accepts photos as JPEG or PNG");
      const up = await this.wa.upload(c, bytes, mime, extra.file.filename);
      if (!up.id) return { error: up.error };
      components.push({ type: "header", parameters: [{ type: kind, [kind]: { id: up.id, ...(kind === "document" ? { filename: extra.file.filename } : {}) } }] });
      shown = `[${kind === "document" ? "PDF" : "Photo"}: ${extra.file.filename}]`;
    }
    if (n) components.push({ type: "body", parameters: vars.slice(0, n).map((v) => ({ type: "text", text: v })) });
    let bi = 0;
    (t.buttons ?? []).forEach((b, i) => {
      if (b.type === "URL" && /\{\{\d\}\}$/.test(b.url ?? "")) {
        const v = extra.buttonVars?.[bi++]?.trim();
        if (!v) throw new BadRequestException(`Fill the value for the "${b.text}" button.`);
        components.push({ type: "button", sub_type: "url", index: String(i), parameters: [{ type: "text", text: v }] });
      }
    });
    const text = [shown, t.headerText, fillTemplate(t.body, vars), t.footer].filter(Boolean).join("\n");
    const error = await this.wa.deliver("template", peer, text, { type: "template", template: { name: t.name, language: { code: t.language }, ...(components.length ? { components } : {}) } }, c);
    return { error, wait: !!error && /too fast/.test(error) };
  }

  /**
   * A payment reminder through the connected business number, with the approved "payment_reminder" template: name, amount, date.
   * `sent` is true only when WhatsApp accepted it (it then also shows in the Message log); otherwise `error` says why and nothing was sent.
   */
  async sendPaymentReminder(partyId: string, amount: number, dueText: string): Promise<{ sent: boolean; error?: string }> {
    const p = await this.db.one<{ name: string; phone: string }>("SELECT name, phone FROM parties WHERE id = $1", [partyId]);
    if (!p) throw new NotFoundException("Party not found");
    const digits = p.phone.replace(/\D/g, "").replace(/^0+/, "");
    const peer = digits.length === 10 ? `91${digits}` : digits;
    if (!/^\d{8,20}$/.test(peer)) return { sent: false, error: "This customer has no valid phone number." };
    const t = await this.db.one<{ id: string }>("SELECT id FROM whatsapp_templates WHERE name = 'payment_reminder' AND status = 'approved' AND unsupported = '' ORDER BY (language = 'en') DESC, updated_at DESC LIMIT 1");
    if (!t) return { sent: false, error: "No approved \"payment_reminder\" template yet. Create it under WhatsApp, Templates." };
    const amt = amount.toLocaleString("en-IN", { minimumFractionDigits: 0, maximumFractionDigits: 2 });
    try {
      const r = await this.sendTo(peer, t.id, [p.name, amt, dueText]);
      return r.error ? { sent: false, error: r.error } : { sent: true };
    } catch (e) { return { sent: false, error: e instanceof Error ? e.message : "Could not send" }; }
  }
}
