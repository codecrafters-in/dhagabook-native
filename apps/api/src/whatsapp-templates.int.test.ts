import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappTemplate, WhatsappThread } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
const seen: { url: string; body: string }[] = [];
let metaStatus = "PENDING", reject = false, n = 0;
const W = (t = o) => `/teams/${t.teamId}/whatsapp`;
const draft = (o2: object = {}) => ({ name: "invoice_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, invoice {{2}} is ready.", footer: "", examples: ["Mehta", "INV-1"], ...o2 });

beforeAll(async () => {
  graph = createServer((req, res) => {
    const ch: Buffer[] = [];
    req.on("data", (c: Buffer) => ch.push(c));
    req.on("end", () => {
      const url = req.url ?? "", body = Buffer.concat(ch).toString();
      seen.push({ url: `${req.method} ${url}`, body });
      if (url.startsWith("/555000111?")) { res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ display_phone_number: "+1", verified_name: "T" })); }
      const refusing = reject && req.method === "POST" && url.endsWith("/message_templates");
      res.writeHead(refusing ? 400 : 200, { "content-type": "application/json" });
      if (req.method === "POST" && url.endsWith("/message_templates")) {
        if (refusing) { return void res.end(JSON.stringify({ error: { code: 100, message: "bad", error_user_msg: "Variable at the end of the message" } })); }
        return void res.end(JSON.stringify({ id: "META1", status: "PENDING" }));
      }
      if (req.method === "GET" && url.includes("/message_templates")) return void res.end(JSON.stringify({ data: [
        { id: "META1", name: "invoice_ready", language: "en", status: metaStatus, category: "UTILITY" },
        { id: "META2", name: "made_in_meta", language: "en", status: "APPROVED", category: "MARKETING", components: [{ type: "BODY", text: "Hi from Meta" }] },
        // what an approved Odoo template looks like: a PDF header, a footer and a button whose link ends in a variable
        { id: "META3", name: "invoice", language: "en", status: "APPROVED", category: "UTILITY", components: [{ type: "HEADER", format: "DOCUMENT" }, { type: "BODY", text: "Hello {{1}}, invoice *{{2}}* is attached.", example: { body_text: [["Deco", "INV/1"]] } }, { type: "FOOTER", text: "Reply stop to unsubscribe" }, { type: "BUTTONS", buttons: [{ type: "URL", text: "Pay now", url: "https://pay.example.com/{{1}}" }, { type: "QUICK_REPLY", text: "Thanks" }] }] },
        { id: "META4", name: "event_reminder", language: "en", status: "APPROVED", category: "UTILITY", components: [{ type: "HEADER", format: "LOCATION" }, { type: "BODY", text: "See you at the event" }] }] }));
      if (req.method === "POST" && url.endsWith("/media")) return void res.end(JSON.stringify({ id: "MEDIA1" }));
      res.end(JSON.stringify({ messages: [{ id: `wamid.T${++n}` }] }));
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("tp"); other = await api.newOwner("tp2");
  await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef", wabaId: "123456789012" } });
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp templates", () => {
  let id = "";
  it("refuses bad templates: gaps in variables, a variable at the end, missing examples, bad name", async () => {
    const bad = async (x: object) => (await api.call("POST", `${W()}/templates`, { token: o.token, body: draft(x) })).status;
    expect(await bad({ body: "Hi {{1}} and {{3}}", examples: ["a", "b", "c"] })).toBe(400);
    expect(await bad({ body: "Hello {{1}}", examples: ["a"] })).toBe(400);
    expect(await bad({ examples: ["only one"] })).toBe(400);
    expect(await bad({ name: "Bad Name" })).toBe(400);
  });
  it("saves a draft, refuses a duplicate name and language", async () => {
    const r = await api.call<WhatsappTemplate>("POST", `${W()}/templates`, { token: o.token, body: draft() });
    expect(r.body).toMatchObject({ name: "invoice_ready", status: "draft" });
    id = r.body.id;
    expect((await api.call("POST", `${W()}/templates`, { token: o.token, body: draft() })).status).toBe(409);
  });
  it("shows Meta's reason when it refuses, then accepts a fixed template as pending", async () => {
    reject = true;
    const bad = await api.call<WhatsappTemplate & { error?: string }>("POST", `${W()}/templates/${id}/submit`, { token: o.token });
    expect(bad.body).toMatchObject({ status: "rejected", error: "Variable at the end of the message" });
    reject = false;
    const ok = await api.call<WhatsappTemplate>("POST", `${W()}/templates/${id}/submit`, { token: o.token });
    expect(ok.body.status).toBe("pending");
    const sent = seen.find((s) => s.url.endsWith("/123456789012/message_templates") && s.body.includes("invoice_ready") && s.url.startsWith("POST"))!;
    expect(JSON.parse(sent.body).components[0]).toMatchObject({ type: "BODY", example: { body_text: [["Mehta", "INV-1"]] } });
  });
  it("cannot edit a pending template, and cannot send it", async () => {
    expect((await api.call("PUT", `${W()}/templates/${id}`, { token: o.token, body: draft({ footer: "x" }) })).status).toBe(409);
    expect((await api.call("POST", `${W()}/conversations/919876543210/template`, { token: o.token, body: { templateId: id, vars: ["a", "b"] } })).status).toBe(409);
  });
  it("sync brings Approved status and adds a template made directly in Meta", async () => {
    metaStatus = "APPROVED";
    const r = await api.call<{ templates: WhatsappTemplate[] }>("POST", `${W()}/templates/sync`, { token: o.token });
    expect(r.body.templates.find((t) => t.name === "invoice_ready")!.status).toBe("approved");
    expect(r.body.templates.find((t) => t.name === "made_in_meta")).toMatchObject({ status: "approved", category: "MARKETING", body: "Hi from Meta" });
  });
  it("brings in templates made in Meta with their PDF header and buttons, and flags what cannot be sent here", async () => {
    const r = (await api.call<{ templates: WhatsappTemplate[]; found: number; added: number; usable: number }>("POST", `${W()}/templates/sync`, { token: o.token })).body;
    expect(r.found).toBe(4);
    const inv = r.templates.find((t) => t.name === "invoice")!;
    expect(inv).toMatchObject({ status: "approved", headerFormat: "DOCUMENT", footer: "Reply stop to unsubscribe", examples: ["Deco", "INV/1"], unsupported: "" });
    expect(inv.buttons).toEqual([{ type: "URL", text: "Pay now", url: "https://pay.example.com/{{1}}" }, { type: "QUICK_REPLY", text: "Thanks" }]);
    expect(r.templates.find((t) => t.name === "event_reminder")!.unsupported).toMatch(/location header/);
    expect(r.usable).toBe(3); // invoice_ready, made_in_meta, invoice
  });
  it("sends the PDF-header template: needs the PDF and the button value, uploads the PDF, and refuses what cannot be sent", async () => {
    const list = (await api.call<WhatsappTemplate[]>("GET", `${W()}/templates`, { token: o.token })).body;
    const inv = list.find((t) => t.name === "invoice")!, loc = list.find((t) => t.name === "event_reminder")!;
    const go = (b: object) => api.call<WhatsappThread>("POST", `${W()}/conversations/919876543211/template`, { token: o.token, body: b });
    const pdf = { filename: "INV-1.pdf", mime: "application/pdf", base64: Buffer.from("%PDF-1.4 test").toString("base64") };
    expect((await go({ templateId: inv.id, vars: ["Mehta", "INV-1"], buttonVars: ["abc"] })).status).toBe(400);            // no PDF
    expect((await go({ templateId: inv.id, vars: ["Mehta", "INV-1"], file: pdf })).status).toBe(400);                         // no button value
    expect((await go({ templateId: inv.id, vars: ["Mehta", "INV-1"], buttonVars: ["abc"], file: { ...pdf, base64: Buffer.from("nope").toString("base64") } })).status).toBe(400); // not a PDF
    const ok = await go({ templateId: inv.id, vars: ["Mehta", "INV-1"], buttonVars: ["abc"], file: pdf });
    expect(ok.body.error).toBeUndefined();
    expect(ok.body.messages.at(-1)!.body).toContain("[PDF: INV-1.pdf]");
    const sent = JSON.parse(seen.filter((s) => s.url.endsWith("/messages")).at(-1)!.body).template;
    expect(sent.components).toEqual([
      { type: "header", parameters: [{ type: "document", document: { id: "MEDIA1", filename: "INV-1.pdf" } }] },
      { type: "body", parameters: [{ type: "text", text: "Mehta" }, { type: "text", text: "INV-1" }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "abc" }] }]);
    expect((await go({ templateId: loc.id, vars: [] })).status).toBe(409);                                                    // location header
  });
  it("sends an approved template with its variables, even with no customer message in 24 hours", async () => {
    const t = await api.call<WhatsappThread>("POST", `${W()}/conversations/919876543210/template`, { token: o.token, body: { templateId: id, vars: ["Mehta", "INV-9"] } });
    expect(t.body.error).toBeUndefined();
    expect(t.body.messages.at(-1)).toMatchObject({ kind: "template", body: "Hello Mehta, invoice INV-9 is ready.", status: "sent" });
    const call = seen.filter((s) => s.url.endsWith("/messages")).at(-1)!;
    expect(JSON.parse(call.body).template).toMatchObject({ name: "invoice_ready", language: { code: "en" }, components: [{ type: "body", parameters: [{ type: "text", text: "Mehta" }, { type: "text", text: "INV-9" }] }] });
    expect((await api.call("POST", `${W()}/conversations/919876543210/template`, { token: o.token, body: { templateId: id, vars: ["Mehta"] } })).status).toBe(400);
  });
  it("does not send to a customer who opted out", async () => {
    await api.call("PUT", `${W()}/conversations/919876543210/optout`, { token: o.token, body: { out: true } });
    expect((await api.call("POST", `${W()}/conversations/919876543210/template`, { token: o.token, body: { templateId: id, vars: ["a", "b"] } })).status).toBe(409);
  });
  it("keeps teams apart and deletes", async () => {
    expect((await api.call<WhatsappTemplate[]>("GET", `${W(other)}/templates`, { token: other.token })).body).toHaveLength(0);
    expect((await api.call("DELETE", `${W()}/templates/${id}`, { token: o.token })).status).toBe(204);
  });
});
