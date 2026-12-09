import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { fillTemplate, templateVarCount, type WhatsappTemplate } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { friendly } from "./meta";
import { WhatsappService } from "./whatsapp.service";

type Input = Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt">;
const COLS = `id, name, language, category, header_text AS "headerText", body, footer, examples, status, reject_reason AS "rejectReason", updated_at AS "updatedAt"`;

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
      return (await this.db.one<WhatsappTemplate>(`INSERT INTO whatsapp_templates (team_id, name, language, category, header_text, body, footer, examples) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, $7) RETURNING ${COLS}`,
        [b.name, b.language, b.category, b.headerText, b.body, b.footer, JSON.stringify(b.examples)]))!;
    } catch (e) { if ((e as { code?: string }).code === "23505") throw new ConflictException("You already have a template with this name and language."); throw e; }
  }

  async update(id: string, b: Input): Promise<WhatsappTemplate> {
    const t = await this.get(id);
    if (t.status === "pending" || t.status === "approved") throw new ConflictException("An approved or pending template cannot be edited. Copy it into a new template instead.");
    try {
      return (await this.db.one<WhatsappTemplate>(`UPDATE whatsapp_templates SET name = $2, language = $3, category = $4, header_text = $5, body = $6, footer = $7, examples = $8, status = 'draft', reject_reason = '', updated_at = now() WHERE id = $1 RETURNING ${COLS}`,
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

  /** Pulls the latest status of every template from Meta, and adds templates made directly in Meta. */
  async sync(): Promise<{ templates: WhatsappTemplate[]; error?: string }> {
    const w = await this.needWaba();
    const r = await this.wa.call(`${w.waba}/message_templates?limit=200&fields=id,name,language,status,category,rejected_reason,components`, w.token);
    if (!r.ok) return { templates: await this.list(), error: friendly(r.json.error?.code, r.json.error?.message ?? "could not read templates") };
    type M = { id: string; name: string; language: string; status: string; category: string; rejected_reason?: string; components?: { type: string; text?: string; format?: string }[] };
    for (const m of (r.json.data as M[] | undefined) ?? []) {
      const status = m.status.toLowerCase(), ok = ["approved", "pending", "rejected", "paused", "disabled"].includes(status) ? status : "pending";
      const reason = m.rejected_reason && m.rejected_reason !== "NONE" ? m.rejected_reason : "";
      const upd = await this.db.q("UPDATE whatsapp_templates SET status = $3, reject_reason = $4, meta_id = $5, updated_at = now() WHERE name = $1 AND language = $2 RETURNING id", [m.name, m.language, ok, reason, m.id]);
      if (upd.length) continue;
      const body = m.components?.find((c) => c.type === "BODY")?.text;
      if (!body || !/^[a-z][a-z0-9_]{0,59}$/.test(m.name) || !["UTILITY", "MARKETING"].includes(m.category)) continue;
      await this.db.q(`INSERT INTO whatsapp_templates (team_id, name, language, category, header_text, body, footer, examples, status, reject_reason, meta_id) VALUES (app_tid(), $1, $2, $3, $4, $5, $6, '[]', $7, $8, $9) ON CONFLICT DO NOTHING`,
        [m.name, m.language, m.category, m.components?.find((c) => c.type === "HEADER" && c.format === "TEXT")?.text ?? "", body.slice(0, 1024), m.components?.find((c) => c.type === "FOOTER")?.text ?? "", ok, reason, m.id]);
    }
    return { templates: await this.list() };
  }

  /** Sends an approved template to a customer (works any time, also after the 24-hour window). */
  async sendTo(peer: string, templateId: string, vars: string[]): Promise<{ error?: string }> {
    const t = await this.get(templateId);
    if (t.status !== "approved") throw new ConflictException("Only an approved template can be sent. Check its status first.");
    const n = templateVarCount(t.body);
    if (vars.filter((v) => v).length < n) throw new BadRequestException(`Fill all ${n} variable${n === 1 ? "" : "s"}.`);
    const opted = await this.db.one("SELECT 1 FROM whatsapp_optouts WHERE number = right($1, 10)", [peer]);
    if (opted) throw new ConflictException("This customer opted out. Do not message them until they send START.");
    const c = await this.wa.conn();
    const text = [t.headerText, fillTemplate(t.body, vars), t.footer].filter(Boolean).join("\n");
    const params = vars.slice(0, n).map((v) => ({ type: "text", text: v }));
    return { error: await this.wa.deliver("template", peer, text, { type: "template", template: { name: t.name, language: { code: t.language }, ...(n ? { components: [{ type: "body", parameters: params }] } : {}) } }, c) };
  }
}
