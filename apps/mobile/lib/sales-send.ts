import { DOC_TEMPLATE, fillDocTemplateVars, templateVarProblems, whatsappNumber, type SalesDoc, type WhatsappTemplate } from "@dhagabook/shared";
import { api } from "./client";
import { fetchPdf } from "./sales-pdf";
import { pdfFileName, toBase64 } from "./sales-pdf-util";
import { rupees, shortDate } from "./format";

/** The approved template this kind of document is sent with (matched by exact name, like the web). */
export function pickTemplate(tpls: WhatsappTemplate[] | null, kind: string): WhatsappTemplate | null {
  const names = DOC_TEMPLATE[kind] ?? [];
  return tpls?.find((x) => x.status === "approved" && !x.unsupported && names.includes(x.name) && (!x.headerFormat || ["DOCUMENT", "NONE", "TEXT"].includes(x.headerFormat))) ?? null;
}

/** What goes into the template's blanks: customer, number, total, date, company. */
export function templateValues(tpl: WhatsappTemplate, d: Pick<SalesDoc, "partyName" | "number" | "total" | "dueDate" | "date">, company: string): string[] {
  return fillDocTemplateVars(tpl.body, tpl.examples, { name: d.partyName, number: d.number, total: rupees(d.total).replace("₹", ""), date: shortDate(d.dueDate || d.date, true), company });
}

/** The words of the fallback message (when no approved template exists and WhatsApp is opened instead). */
export const shareText = (d: Pick<SalesDoc, "number" | "total" | "outstanding" | "dueDate" | "kind">, label: string): string =>
  `Hello, ${label.toLowerCase()} ${d.number} for ${rupees(d.total)}${d.outstanding > 0 && d.kind === "invoice" ? ` (${rupees(d.outstanding)} due${d.dueDate ? ` by ${shortDate(d.dueDate, true)}` : ""})` : ""}. Thank you.`;

export interface WaSetup { connected: boolean; templates: WhatsappTemplate[]; company: string }
export async function loadWaSetup(): Promise<WaSetup> {
  const [st, co] = await Promise.all([api.get<{ connected: boolean }>("/whatsapp/status").catch(() => ({ connected: false })), api.get<{ tradeName?: string; legalName?: string }>("/company").catch(() => ({}) as { tradeName?: string; legalName?: string })]);
  const templates = st.connected ? await api.get<WhatsappTemplate[]>("/whatsapp/templates").catch(() => []) : [];
  return { connected: st.connected, templates, company: co.tradeName || co.legalName || "" };
}

/** Send the approved template (with the PDF when its header takes a document) to the number, through the API. Returns an error message, or "" when sent. */
export async function sendTemplateDoc(d: SalesDoc, bill: boolean, tpl: WhatsappTemplate, to: string, vars: string[]): Promise<string> {
  const bad = templateVarProblems(tpl.body, vars);
  if (bad.length) return `Not sent. ${bad[0]}.`;
  const urlBtn = (tpl.buttons ?? []).find((b) => b.type === "URL" && /\{\{\d\}\}$/.test(b.url ?? ""));
  let file: { filename: string; mime: string; base64: string } | undefined;
  if (tpl.headerFormat === "DOCUMENT") { const pdf = await fetchPdf(d.id, bill); file = { filename: pdfFileName(d.number), mime: "application/pdf", base64: toBase64(pdf.data) }; }
  const r = await api.post<{ error?: string }>(`/whatsapp/conversations/${whatsappNumber(to)}/template`, { templateId: tpl.id, vars, buttonVars: urlBtn ? [d.id] : [], ...(file ? { file } : {}) });
  return r.error ?? "";
}

/** The approved "payment received" template (by the starter name or its Odoo equivalent), if one is set up. */
export function pickReceiptTemplate(tpls: WhatsappTemplate[] | null): WhatsappTemplate | null {
  const names = ["payment_received", "payment_receipt"];
  return tpls?.find((x) => x.status === "approved" && !x.unsupported && names.includes(x.name) && (!x.headerFormat || ["NONE", "TEXT"].includes(x.headerFormat))) ?? null;
}

/** Send the thank-you for a payment through the API with the approved template. Returns an error message, or "" when sent. */
export async function sendReceiptTemplate(tpl: WhatsappTemplate, to: string, v: { name: string; number: string; amount: number; date: string; company: string }): Promise<string> {
  const vars = fillDocTemplateVars(tpl.body, tpl.examples, { name: v.name, number: v.number, total: rupees(v.amount).replace("₹", ""), date: shortDate(v.date, true), company: v.company });
  const bad = templateVarProblems(tpl.body, vars);
  if (bad.length) return `Not sent. ${bad[0]}.`;
  const r = await api.post<{ error?: string }>(`/whatsapp/conversations/${whatsappNumber(to)}/template`, { templateId: tpl.id, vars, buttonVars: [] });
  return r.error ?? "";
}
