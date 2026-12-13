import { z } from "zod";
/**
 * The number WhatsApp needs: digits only, with the country code. Indian numbers are typed many ways
 * (98765 43210, 098765 43210, +91 98765 43210, 0091...), foreign numbers keep their own code.
 * Returns "" when there is no usable number, so the link opens WhatsApp's own chooser instead of a wrong chat.
 */
export function whatsappNumber(phone: string | null | undefined): string {
  let d = (phone ?? "").replace(/\D/g, "");
  if (d.startsWith("00")) d = d.slice(2);
  if (d.length === 10) return `91${d}`;
  if (d.length === 11 && d.startsWith("0")) return `91${d.slice(1)}`;
  if (d.length >= 11 && d.length <= 15 && !d.startsWith("0")) return d;
  return "";
}

/** A click-to-chat link: opens WhatsApp with the message typed in, ready to press Send. */
export function whatsappLink(phone: string | null | undefined, text: string): string {
  return `https://wa.me/${whatsappNumber(phone)}?text=${encodeURIComponent(text)}`;
}

// ---- Inbox (chats) ----
export const WhatsappFileSchema = z.object({ filename: z.string().trim().min(1).max(120), mime: z.string().trim().min(3).max(100), base64: z.string().min(20).max(4_200_000) });
export const WhatsappChatSendSchema = z.object({ text: z.string().trim().max(1000).default(""), file: WhatsappFileSchema.optional() })
  .refine((b) => b.text.length > 0 || b.file, "Type a message or attach a file");
export const WhatsappOptOutSchema = z.object({ out: z.boolean() });
export interface WhatsappConversation { peer: string; partyId: string | null; partyName: string | null; lastBody: string; lastKind: string; lastDirection: "out" | "in"; lastStatus: string; lastAt: string; unread: number; windowOpen: boolean; optedOut: boolean }
export interface WhatsappChatMessage { id: string; direction: "out" | "in"; kind: string; body: string; status: string; error: string; at: string; filename: string; mime: string; hasMedia: boolean }
/** One chat: who it is, whether free-form replies are still allowed (24 hours after their last message), and the messages oldest first. */
export interface WhatsappThread { peer: string; partyId: string | null; partyName: string | null; windowOpen: boolean; windowEndsAt: string | null; optedOut: boolean; more: boolean; messages: WhatsappChatMessage[]; error?: string }

// ---- Templates ----
/** The highest {{n}} in a text (0 when there are no variables). */
export const templateVarCount = (text: string): number => Math.max(0, ...[...text.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
/** Fills {{1}}, {{2}} … with the given values (unfilled ones stay as they are). */
export const fillTemplate = (text: string, vars: string[]): string => text.replace(/\{\{(\d+)\}\}/g, (m, n: string) => vars[Number(n) - 1]?.trim() || m);
export const WhatsappTemplateSchema = z.object({
  name: z.string().trim().regex(/^[a-z][a-z0-9_]{0,59}$/, "Use small letters, numbers and underscores, starting with a letter"),
  language: z.string().trim().regex(/^[a-z]{2}(_[A-Z]{2})?$/, "Pick a language"),
  category: z.enum(["UTILITY", "MARKETING"]),
  headerText: z.string().trim().max(60).default(""),
  body: z.string().trim().min(1, "Write the message").max(1024),
  footer: z.string().trim().max(60).default(""),
  examples: z.array(z.string().trim().max(100)).max(10).default([]),
}).superRefine((t, ctx) => {
  const n = templateVarCount(t.body);
  const used = new Set([...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
  for (let i = 1; i <= n; i++) if (!used.has(i)) { ctx.addIssue({ code: "custom", path: ["body"], message: `Variables must go {{1}}, {{2}}, {{3}} without gaps ({{${i}}} is missing)` }); break; }
  if (n > 10) ctx.addIssue({ code: "custom", path: ["body"], message: "At most 10 variables" });
  if (/^\s*\{\{|\}\}\s*$/.test(t.body)) ctx.addIssue({ code: "custom", path: ["body"], message: "WhatsApp does not allow a variable at the very start or end of the message" });
  if (t.examples.filter((e) => e).length < n) ctx.addIssue({ code: "custom", path: ["examples"], message: "Give an example value for every variable (Meta needs them to approve)" });
});
export const WhatsappTemplateSendSchema = z.object({
  templateId: z.string().uuid(), vars: z.array(z.string().trim().max(200)).max(10).default([]),
  /** Values for URL buttons that end in {{1}}, in button order. */
  buttonVars: z.array(z.string().trim().max(200)).max(3).default([]),
  /** The PDF or photo a template with a document or image header needs. */
  file: z.object({ filename: z.string().trim().min(1).max(120), mime: z.string().max(100), base64: z.string().max(12_000_000) }).optional(),
});
export type TemplateButton = { type: "URL" | "QUICK_REPLY" | "PHONE_NUMBER"; text: string; url?: string; phone?: string };
/** Does sending this template need something beyond the body variables (a file, a link value)? Such templates are sent one by one from Templates, not in bulk or automatically. */
export const templateNeedsInput = (t: Pick<WhatsappTemplate, "headerFormat" | "buttons">): boolean => (t.headerFormat === "DOCUMENT" || t.headerFormat === "IMAGE") || (t.buttons ?? []).some((b) => b.type === "URL" && /\{\{\d\}\}$/.test(b.url ?? ""));
export interface WhatsappTemplate { id: string; name: string; language: string; category: "UTILITY" | "MARKETING"; headerText: string; body: string; footer: string; examples: string[]; headerFormat?: "NONE" | "TEXT" | "DOCUMENT" | "IMAGE" | "VIDEO" | "LOCATION"; buttons?: TemplateButton[]; /** Why this template cannot be sent from here (set when it was made in Meta with parts we do not support yet). */ unsupported?: string; status: "draft" | "pending" | "approved" | "rejected" | "paused" | "disabled"; rejectReason: string; updatedAt: string }
export const STARTER_TEMPLATES: { title: string; t: Omit<WhatsappTemplate, "id" | "status" | "rejectReason" | "updatedAt"> }[] = [
  { title: "Invoice ready", t: { name: "invoice_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your invoice {{2}} for Rs {{3}} is ready. Thank you for your business.", footer: "", examples: ["Mehta", "INV-0451", "12,500"] } },
  { title: "Payment received", t: { name: "payment_received", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, we received your payment of Rs {{2}}. Thank you.", footer: "", examples: ["Mehta", "5,000"] } },
  { title: "Payment reminder", t: { name: "payment_reminder", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, a friendly reminder: Rs {{2}} is due on {{3}}. Please ignore this if already paid.", footer: "", examples: ["Mehta", "12,500", "15 Dec"] } },
  { title: "Order dispatched", t: { name: "order_dispatched", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your order {{2}} has been dispatched by {{3}}. LR number: {{4}}.", footer: "", examples: ["Mehta", "SO-0102", "Shree Transport", "LR55821"] } },
  { title: "Quotation ready", t: { name: "quotation_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your quotation {{2}} for Rs {{3}} is ready. Reply here to confirm the order.", footer: "", examples: ["Mehta", "QT-0210", "48,000"] } },
  { title: "Order confirmed", t: { name: "order_confirmed", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your order {{2}} is confirmed. We will let you know when it is packed and dispatched.", footer: "", examples: ["Mehta", "SO-0102"] } },
  { title: "Delivery confirmed", t: { name: "delivery_done", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your order {{2}} has been delivered. Please tell us if anything is missing or damaged.", footer: "", examples: ["Mehta", "SO-0102"] } },
  { title: "Order ready to pick up", t: { name: "order_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, your order {{2}} is packed and ready. You can collect it from our shop.", footer: "", examples: ["Mehta", "SO-0102"] } },
  { title: "Bring a quiet customer back", t: { name: "checking_in", language: "en", category: "MARKETING", headerText: "", body: "Hello {{1}}, it has been a while. Our new designs and rates are ready. Reply here to see them.", footer: "Reply STOP to opt out", examples: ["Mehta"] } },
  { title: "New arrivals", t: { name: "new_arrivals", language: "en", category: "MARKETING", headerText: "New arrivals", body: "Hello {{1}}, our new collection is in. Message us to see designs and rates.", footer: "Reply STOP to opt out", examples: ["Mehta"] } },
  { title: "Festival offer", t: { name: "festival_offer", language: "en", category: "MARKETING", headerText: "Festival offer", body: "Hello {{1}}, enjoy {{2}} off on selected designs till {{3}}. Visit or message us now.", footer: "Reply STOP to opt out", examples: ["Mehta", "10%", "20 Dec"] } },
];

// ---- Automatic messages ----
export const AUTO_EVENTS = ["invoice_confirmed", "payment_received", "due_soon", "overdue"] as const;
export type AutoEvent = (typeof AUTO_EVENTS)[number];
export const AUTO_INFO: Record<AutoEvent, { title: string; when: string; vars: string[]; daysLabel?: string }> = {
  invoice_confirmed: { title: "Invoice confirmed", when: "When an invoice is confirmed", vars: ["Customer name", "Invoice number", "Invoice amount"] },
  payment_received: { title: "Payment received", when: "When a payment is received", vars: ["Customer name", "Amount received"] },
  due_soon: { title: "Payment due soon", when: "Before an invoice falls due", vars: ["Customer name", "Amount still due", "Due date"], daysLabel: "days before the due date" },
  overdue: { title: "Payment overdue", when: "Repeats while an invoice stays unpaid after its due date", vars: ["Customer name", "Amount still due", "Due date"], daysLabel: "days between reminders" },
};
/** Sample values for a live preview of an automatic message. */
export const AUTO_SAMPLE: Record<AutoEvent, string[]> = {
  invoice_confirmed: ["Ramesh Textiles", "INV-0042", "Rs 24,500.00"], payment_received: ["Ramesh Textiles", "Rs 10,000.00"],
  due_soon: ["Ramesh Textiles", "Rs 14,500.00", "20 Dec 2026"], overdue: ["Ramesh Textiles", "Rs 14,500.00", "20 Dec 2026"],
};
export const WhatsappAutoRuleSchema = z.object({ enabled: z.boolean(), templateId: z.string().uuid().nullable(), days: z.number().int().min(1).max(60).default(2) });
export interface WhatsappAutoRule { event: AutoEvent; enabled: boolean; templateId: string | null; days: number }
export interface WhatsappQueueRow { id: string; event: AutoEvent; partyName: string; peer: string; status: "queued" | "sent" | "failed" | "skipped"; attempts: number; error: string; at: string }
export interface WhatsappAutoState { rules: WhatsappAutoRule[]; queue: WhatsappQueueRow[]; counts: { queued: number; sent: number; failed: number; skipped: number } }
export interface WhatsappAutoRun { queued: number; sent: number; failed: number; skipped: number }

// ---- Design sharing ----
export const WhatsappShareSchema = z.object({ items: z.array(z.object({ productId: z.string().uuid(), caption: z.string().trim().min(1).max(1000) })).min(1, "Pick at least one design").max(10, "At most 10 designs at a time") });
/** The caption sent with a design photo. */
export function designCaption(p: { designNo: string; name: string; price: number | null; unit?: string | null; colours?: number; sizes?: number }, note = ""): string {
  const price = p.price && p.price > 0 ? `Rs ${p.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${p.unit ? ` per ${p.unit}` : ""}` : "";
  const more = [p.colours ? `${p.colours} colour${p.colours === 1 ? "" : "s"}` : "", p.sizes ? `${p.sizes} size${p.sizes === 1 ? "" : "s"}` : ""].filter(Boolean).join(", ");
  return [note.trim(), `${p.designNo} ${p.name}`.trim(), price, more].filter(Boolean).join("\n");
}

// ---- Broadcast ----
export const BROADCAST_PRICE_RS = 0.86; // about what Meta charges per marketing message in India; shown as an estimate only
export const WhatsappAudienceSchema = z.object({ kind: z.enum(["customer", "vendor", "agent"]).default("customer"), city: z.string().trim().max(60).default(""), partyIds: z.array(z.string().uuid()).max(2000).default([]) });
export const WhatsappBroadcastSchema = z.object({
  name: z.string().trim().min(1, "Give the broadcast a name").max(80),
  templateId: z.string().uuid("Choose a template"),
  vars: z.array(z.object({ source: z.enum(["name", "text"]), text: z.string().trim().max(200).default("") })).max(10).default([]),
  audience: WhatsappAudienceSchema,
});
export const WhatsappBroadcastSendSchema = z.object({ scheduledAt: z.string().datetime().nullable().default(null) });
export interface WhatsappAudienceEstimate { total: number; sendable: number; noPhone: number; optedOut: number; costRs: number }
export interface WhatsappBroadcastCounts { queued: number; sent: number; delivered: number; read: number; failed: number; skipped: number }
export interface WhatsappBroadcast { id: string; name: string; templateName: string; status: "draft" | "scheduled" | "sending" | "done" | "cancelled"; scheduledAt: string | null; createdAt: string; finishedAt: string | null; total: number; counts: WhatsappBroadcastCounts }
export interface WhatsappBroadcastItem { id: string; partyName: string; peer: string; status: "queued" | "sent" | "delivered" | "read" | "failed" | "skipped"; error: string }
export interface WhatsappBroadcastDetail extends WhatsappBroadcast { items: WhatsappBroadcastItem[]; moreItems: boolean; vars: { source: "name" | "text"; text: string }[]; audience: { kind: string; city: string } }

// ---- Health ----
export const TIER_LIMIT: Record<string, { label: string; perDay: number | null }> = {
  TIER_50: { label: "50 customers a day", perDay: 50 }, TIER_250: { label: "250 customers a day", perDay: 250 }, TIER_1K: { label: "1,000 customers a day", perDay: 1000 },
  TIER_2K: { label: "2,000 customers a day", perDay: 2000 }, TIER_10K: { label: "10,000 customers a day", perDay: 10000 }, TIER_100K: { label: "100,000 customers a day", perDay: 100000 }, TIER_UNLIMITED: { label: "No daily limit", perDay: null },
};
export interface WhatsappFailure { id: string; peer: string; partyName: string | null; kind: string; body: string; error: string; at: string; canResend: boolean }
export interface WhatsappHealth {
  connected: boolean; quality: "GREEN" | "YELLOW" | "RED" | "UNKNOWN"; tier: string; tierLabel: string; perDay: number | null; error: string | null;
  stats: { sent: number; delivered: number; read: number; failed: number; received: number }; failures: WhatsappFailure[];
}

// ---- Sending limits and the message log ----
/** Slow, steady sending keeps the number in good standing with Meta: a cap per minute, and a cap on customers messaged in 24 hours. */
export const WhatsappLimitsSchema = z.object({ perMinute: z.number().int().min(1, "At least 1 a minute").max(80, "WhatsApp allows at most 80 a second; keep this far lower"), dailyCap: z.number().int().min(1, "At least 1 a day").max(100000) });
export interface WhatsappUsage { perMinute: number; dailyCap: number; tierPerDay: number | null; effectiveCap: number; sentLastMinute: number; customersToday: number; quality: string }
export const WhatsappLogQuerySchema = z.object({
  status: z.enum(["sent", "failed", "all"]).default("all"), q: z.string().trim().max(60).default(""), template: z.string().trim().max(80).default(""),
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), limit: z.coerce.number().int().min(1).max(200).default(50), offset: z.coerce.number().int().min(0).default(0),
});
export interface WhatsappLogRow { id: string; at: string; peer: string; partyName: string | null; kind: string; templateName: string; body: string; status: string; error: string; errorCode: string }
export interface WhatsappLog { rows: WhatsappLogRow[]; total: number; failed: number; templates: string[] }

/** What may be changed on a template that already lives in Meta: its words. A PDF or photo header or a link button is changed in Meta itself. */
export const WhatsappTemplateEditSchema = z.object({
  headerText: z.string().trim().max(60).default(""), body: z.string().trim().min(1, "Write the message").max(1024), footer: z.string().trim().max(60).default(""),
  examples: z.array(z.string().trim().max(100)).max(10).default([]),
}).superRefine((t, ctx) => {
  const n = templateVarCount(t.body);
  const used = new Set([...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1])));
  for (let i = 1; i <= n; i++) if (!used.has(i)) { ctx.addIssue({ code: "custom", path: ["body"], message: `Variables must go {{1}}, {{2}}, {{3}} without gaps ({{${i}}} is missing)` }); break; }
  if (/^\s*\{\{|\}\}\s*$/.test(t.body)) ctx.addIssue({ code: "custom", path: ["body"], message: "WhatsApp does not allow a variable at the very start or end of the message" });
  if (t.examples.filter((e) => e).length < n) ctx.addIssue({ code: "custom", path: ["examples"], message: "Give an example value for every variable (Meta needs them to approve)" });
});
/** Can this template's words be changed from here? Not with a PDF/photo header (Meta needs a sample file) or a button link with a variable. */
export const templateEditableHere = (t: Pick<WhatsappTemplate, "headerFormat" | "buttons" | "unsupported" | "status">): boolean =>
  !t.unsupported && (t.headerFormat === "NONE" || t.headerFormat === "TEXT" || t.headerFormat === undefined) && !(t.buttons ?? []).some((b) => b.type === "URL" && /\{\{\d\}\}/.test(b.url ?? "")) && t.status !== "pending";

/** Templates Meta puts in every new account as samples (grocery, kitchen, tickets, card carousels). They are of no use to a textile shop, so they stay out of the pickers and the default list. */
export const isMetaSample = (name: string): boolean => /^(hello_world|jaspers_market_|pos_order_|event_ticket|product_showcase|job_sharing)/.test(name);

/** Names your existing (Odoo) templates use for what each starter does. If one of them is already imported, the starter is hidden. */
export const STARTER_EQUIV: Record<string, string[]> = {
  invoice_ready: ["invoice"], payment_received: ["payment_receipt"], payment_reminder: ["payment_reminder"], order_dispatched: ["sale_order_ship"],
  quotation_ready: ["sale"], order_confirmed: ["sale"], delivery_done: ["delivery_confirmation"], order_ready: ["pos_order_ready"], checking_in: ["conversation_reviver"],
};
/** The template a document is sent with, by exact name. */
export const DOC_TEMPLATE: Partial<Record<string, string[]>> = { invoice: ["invoice", "invoice_ready"], quotation: ["quotation_ready"], order: ["sale", "order_confirmed"] };

/** What a {{n}} stands for, judged by the few words right before it in the template. */
export type VarRole = "amount" | "date" | "number" | "name" | "company" | "other";
export function templateVarRoles(body: string): VarRole[] {
  const n = templateVarCount(body);
  return Array.from({ length: n }, (_, i) => {
    const at = body.indexOf(`{{${i + 1}}}`);
    const before = (at < 0 ? "" : body.slice(Math.max(0, at - 28), at)).toLowerCase().replace(/[*_~]/g, "").split(/[.!?\n]/).pop() ?? "";
    if (/(total|amount|rs\.?|inr|₹|worth|value|balance)\s*:?\s*$/.test(before) && !/(date|on|by)\s*:?\s*$/.test(before)) return "amount";
    if (/(date|on|by|before|until|till)\s*:?\s*$/.test(before)) return "date";
    if (/(order|invoice|quotation|bill|number|no\.?|ref|receipt)\s*:?\s*$/.test(before)) return "number";
    if (/(hi|hello|dear|hey|name)\s*,?\s*$/.test(before)) return "name";
    if (/(from|at|team|regards|thanks|thank you)\s*,?\s*$/.test(before)) return "company";
    return "other";
  });
}
/** Fills the values of a document template by what each variable stands for; a variable we cannot place takes the value at its own position. */
export function fillDocTemplateVars(body: string, examples: string[], v: { name: string; number: string; total: string; date: string; company: string }): string[] {
  const pool = [v.name, v.number, v.total, v.date, v.company];
  return templateVarRoles(body).map((r, i) => (r === "amount" ? v.total : r === "date" ? v.date : r === "number" ? v.number : r === "name" ? v.name : r === "company" ? v.company : pool[i] ?? examples[i] ?? ""));
}
/** Checks the filled values against the words around them (an amount that is really a date, a date that is a company name). Empty means the values fit. */
export function templateVarProblems(body: string, vars: string[]): string[] {
  const out: string[] = [];
  templateVarRoles(body).forEach((r, i) => {
    const v = (vars[i] ?? "").trim();
    if (!v) return;
    if (r === "amount" && (!/\d/.test(v) || /[a-z]{3,}/i.test(v.replace(/rs|inr/gi, "")))) out.push(`Variable {{${i + 1}}} stands for an amount, but you have "${v}"`);
    if (r === "date" && !/\d/.test(v)) out.push(`Variable {{${i + 1}}} stands for a date, but you have "${v}"`);
  });
  return out;
}
