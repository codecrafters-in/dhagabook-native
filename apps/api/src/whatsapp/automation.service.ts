import { ConflictException, Injectable } from "@nestjs/common";
import { AUTO_EVENTS, AUTO_INFO, templateVarCount, type AutoEvent, type WhatsappAutoRule, type WhatsappAutoRun, type WhatsappAutoState, type WhatsappQueueRow } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { WhatsappService } from "./whatsapp.service";
import { WhatsappTemplatesService } from "./templates.service";

const BATCH = 30; // pacing: how many messages one run sends per team

/** Automatic messages. Nothing is hooked into sales code: each run looks for things that deserve a message, queues them once, and sends. */
@Injectable()
export class WhatsappAutomationService {
  constructor(private readonly db: Db, private readonly wa: WhatsappService, private readonly tpl: WhatsappTemplatesService) {}

  async state(): Promise<WhatsappAutoState> {
    const saved = await this.db.q<WhatsappAutoRule>(`SELECT event, enabled, template_id AS "templateId", days FROM whatsapp_automation`);
    const rules = AUTO_EVENTS.map((e) => saved.find((r) => r.event === e) ?? { event: e, enabled: false, templateId: null, days: e === "due_soon" ? 2 : 7 });
    const queue = await this.db.q<WhatsappQueueRow>(`SELECT id, event, party_name AS "partyName", peer, status, attempts, error, coalesce(done_at, created_at) AS at FROM whatsapp_queue ORDER BY created_at DESC LIMIT 40`);
    const c = await this.db.q<{ status: keyof WhatsappAutoState["counts"]; n: number }>("SELECT status, count(*)::int AS n FROM whatsapp_queue GROUP BY status");
    const counts = { queued: 0, sent: 0, failed: 0, skipped: 0 };
    for (const r of c) counts[r.status] = r.n;
    return { rules, queue, counts };
  }

  async setRule(event: AutoEvent, b: { enabled: boolean; templateId: string | null; days: number }): Promise<WhatsappAutoRule> {
    if (b.enabled) {
      if (!b.templateId) throw new ConflictException("Choose an approved template first.");
      const t = await this.db.one<{ status: string; body: string }>("SELECT status, body FROM whatsapp_templates WHERE id = $1", [b.templateId]);
      if (!t) throw new ConflictException("That template no longer exists.");
      const need = AUTO_INFO[event].vars.length;
      if (templateVarCount(t.body) !== need) throw new ConflictException(`This message fills in ${need} values (${AUTO_INFO[event].vars.join(", ")}). Pick a template with exactly ${need} blanks.`);
      if (t.status !== "approved") throw new ConflictException("Only an approved template can be used. Check its status under Templates.");
    }
    // `since` moves forward only when it is switched on, so turning it on never sends for old documents
    await this.db.q(`INSERT INTO whatsapp_automation (team_id, event, enabled, template_id, days) VALUES (app_tid(), $1, $2, $3, $4)
      ON CONFLICT (team_id, event) DO UPDATE SET enabled = $2, template_id = $3, days = $4, since = CASE WHEN $2 AND NOT whatsapp_automation.enabled THEN now() ELSE whatsapp_automation.since END`, [event, b.enabled, b.templateId, b.days]);
    return (await this.state()).rules.find((r) => r.event === event)!;
  }

  /** Finds what needs a message and puts it in the queue (once each). */
  private async scan(): Promise<number> {
    const rules = await this.db.q<{ event: AutoEvent; template_id: string; days: number; since: Date }>("SELECT event, template_id, days, since FROM whatsapp_automation WHERE enabled AND template_id IS NOT NULL");
    let n = 0;
    const put = async (sql: string, args: unknown[]) => { n += (await this.db.q(sql, args)).length; };
    const SKIP_OPT = `CASE WHEN o.number IS NOT NULL THEN 'skipped' WHEN p.phone = '' THEN 'skipped' ELSE 'queued' END`;
    const WHY = `CASE WHEN o.number IS NOT NULL THEN 'Customer opted out' WHEN p.phone = '' THEN 'No phone number on the customer' ELSE '' END`;
    const PEER = `CASE WHEN length(regexp_replace(p.phone, '\\D', '', 'g')) = 10 THEN '91' || regexp_replace(p.phone, '\\D', '', 'g') ELSE regexp_replace(regexp_replace(p.phone, '\\D', '', 'g'), '^0+', '') END`;
    const OPT = `LEFT JOIN whatsapp_optouts o ON o.number = right(regexp_replace(p.phone, '\\D', '', 'g'), 10)`;
    const PAID = `coalesce((SELECT sum(a.amount) FROM payment_allocations a JOIN payments pm ON pm.team_id = a.team_id AND pm.id = a.payment_id WHERE a.team_id = d.team_id AND a.invoice_id = d.id AND pm.status = 'confirmed'), 0)`;
    for (const r of rules) {
      const common = `INSERT INTO whatsapp_queue (team_id, event, ref, peer, party_name, template_id, vars, status, error)`;
      if (r.event === "invoice_confirmed")
        await put(`${common} SELECT app_tid(), 'invoice_confirmed', d.id::text, ${PEER}, p.name, $1, jsonb_build_array(p.name, d.number, to_char(d.total, 'FM99,99,99,990.00')), ${SKIP_OPT}, ${WHY}
          FROM sales_docs d JOIN parties p ON p.id = d.party_id ${OPT} WHERE d.kind = 'invoice' AND d.status IN ('confirmed','invoiced') AND d.created_at >= $2 ON CONFLICT DO NOTHING RETURNING id`, [r.template_id, r.since]);
      if (r.event === "payment_received")
        await put(`${common} SELECT app_tid(), 'payment_received', pm.id::text, ${PEER}, p.name, $1, jsonb_build_array(p.name, to_char(pm.amount, 'FM99,99,99,990.00')), ${SKIP_OPT}, ${WHY}
          FROM payments pm JOIN parties p ON p.id = pm.party_id ${OPT} WHERE pm.kind = 'receipt' AND pm.status = 'confirmed' AND pm.created_at >= $2 ON CONFLICT DO NOTHING RETURNING id`, [r.template_id, r.since]);
      if (r.event === "due_soon")
        await put(`${common} SELECT app_tid(), 'due_soon', d.id::text, ${PEER}, p.name, $1, jsonb_build_array(p.name, to_char(d.total - ${PAID}, 'FM99,99,99,990.00'), to_char(d.due_date, 'DD Mon YYYY')), ${SKIP_OPT}, ${WHY}
          FROM sales_docs d JOIN parties p ON p.id = d.party_id ${OPT} WHERE d.kind = 'invoice' AND d.status IN ('confirmed','invoiced') AND d.due_date IS NOT NULL AND d.due_date >= current_date AND d.due_date <= current_date + $2::int
            AND d.total - ${PAID} > 0 AND d.created_at >= $3 ON CONFLICT DO NOTHING RETURNING id`, [r.template_id, r.days, r.since]);
      if (r.event === "overdue")
        await put(`${common} SELECT app_tid(), 'overdue', d.id::text || ':' || ((current_date - d.due_date) / $2::int)::text, ${PEER}, p.name, $1, jsonb_build_array(p.name, to_char(d.total - ${PAID}, 'FM99,99,99,990.00'), to_char(d.due_date, 'DD Mon YYYY')), ${SKIP_OPT}, ${WHY}
          FROM sales_docs d JOIN parties p ON p.id = d.party_id ${OPT} WHERE d.kind = 'invoice' AND d.status IN ('confirmed','invoiced') AND d.due_date IS NOT NULL AND d.due_date < current_date
            AND d.total - ${PAID} > 0 AND d.created_at >= $3 ON CONFLICT DO NOTHING RETURNING id`, [r.template_id, r.days, r.since]);
    }
    return n;
  }

  /** Sends what is due, a few at a time. A refused message waits and is tried again later (up to 3 times); a real refusal is kept as failed. */
  private async drain(): Promise<Pick<WhatsappAutoRun, "sent" | "failed">> {
    const rows = await this.db.q<{ id: string; peer: string; template_id: string | null; vars: string[]; attempts: number }>(
      "SELECT id, peer, template_id, vars, attempts FROM whatsapp_queue WHERE status = 'queued' AND run_after <= now() ORDER BY created_at LIMIT $1 FOR UPDATE SKIP LOCKED", [BATCH]);
    let sent = 0, failed = 0;
    for (const q of rows) {
      const { error, wait } = await this.sendOne(q);
      if (wait) { await this.db.q("UPDATE whatsapp_queue SET run_after = now() + interval '2 minutes' WHERE id = $1", [q.id]); continue; } // over a Meta-friendly limit: later, no attempt used
      if (!error) { sent++; await this.db.q("UPDATE whatsapp_queue SET status = 'sent', attempts = attempts + 1, error = '', done_at = now() WHERE id = $1", [q.id]); continue; }
      const again = /too fast|Could not reach/.test(error) && q.attempts + 1 < 3;
      if (!again) failed++;
      await this.db.q("UPDATE whatsapp_queue SET status = $2, attempts = attempts + 1, error = $3, run_after = now() + make_interval(mins => $4), done_at = CASE WHEN $2 = 'queued' THEN NULL ELSE now() END WHERE id = $1", [q.id, again ? "queued" : "failed", error, 10 * (q.attempts + 1)]);
    }
    return { sent, failed };
  }

  private async sendOne(q: { peer: string; template_id: string | null; vars: string[] }): Promise<{ error: string; wait?: boolean }> {
    try {
      const t = q.template_id ? await this.db.one<{ body: string }>("SELECT body FROM whatsapp_templates WHERE id = $1", [q.template_id]) : null;
      if (!t || !q.template_id) return { error: "The template was deleted." };
      const r = await this.tpl.sendTo(q.peer, q.template_id, q.vars.slice(0, templateVarCount(t.body)));
      return { error: r.error ?? "", wait: r.wait };
    } catch (e) { return { error: e instanceof Error ? e.message : "Could not send" }; }
  }

  async run(): Promise<WhatsappAutoRun> {
    const queued = await this.scan();
    const { sent, failed } = await this.drain();
    const skipped = (await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM whatsapp_queue WHERE status = 'skipped' AND created_at > now() - interval '1 minute'"))?.n ?? 0;
    return { queued, sent, failed, skipped };
  }

  async retry(id: string): Promise<void> {
    await this.db.q("UPDATE whatsapp_queue SET status = 'queued', attempts = 0, error = '', run_after = now(), done_at = NULL WHERE id = $1 AND status = 'failed'", [id]);
  }

  /** All teams that have a rule switched on (used by the scheduled job). */
  async activeTeams(): Promise<string[]> {
    return (await this.db.q<{ id: string }>("SELECT id FROM teams")).map((r) => r.id);
  }
  hasRules(): Promise<boolean> { return this.db.one("SELECT 1 FROM whatsapp_automation WHERE enabled").then((r) => !!r); }
}
