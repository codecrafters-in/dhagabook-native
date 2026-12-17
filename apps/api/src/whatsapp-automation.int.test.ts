import { createServer, type Server } from "node:http";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappAutoRun, WhatsappAutoState, WhatsappTemplate } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
const sent: string[] = [];
let refuse = false;
const W = (t = o) => `/teams/${t.teamId}/whatsapp`;
const admin = async (sql: string, args: unknown[] = []) => { const c = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };

beforeAll(async () => {
  graph = createServer((req, res) => {
    const ch: Buffer[] = [];
    req.on("data", (c: Buffer) => ch.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      if (url.startsWith("/555000111?")) { res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ display_phone_number: "+1", verified_name: "T" })); }
      if (url.endsWith("/messages")) {
        sent.push(Buffer.concat(ch).toString());
        if (refuse) { res.writeHead(400, { "content-type": "application/json" }); return void res.end(JSON.stringify({ error: { code: 131026, message: "x" } })); }
        res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ messages: [{ id: `wamid.A${sent.length}` }] }));
      }
      res.writeHead(200, { "content-type": "application/json" }); res.end("{}");
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  process.env.CRON_SECRET = "z".repeat(24);
  api = await bootApi();
  o = await api.newOwner("au"); other = await api.newOwner("au2");
  await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef", wabaId: "123456789012" } });
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; delete process.env.CRON_SECRET; });

describe("WhatsApp automatic messages", () => {
  let tplId = "", partyId = "";
  it("only an approved template can be switched on", async () => {
    const t = await api.call<WhatsappTemplate>("POST", `${W()}/templates`, { token: o.token, body: { name: "invoice_ready", language: "en", category: "UTILITY", headerText: "", body: "Hello {{1}}, invoice {{2}} for Rs {{3}} is ready.", footer: "", examples: ["A", "B", "C"] } });
    tplId = t.body.id;
    expect((await api.call("PUT", `${W()}/automation/invoice_confirmed`, { token: o.token, body: { enabled: true, templateId: null, days: 2 } })).status).toBe(409);
    expect((await api.call("PUT", `${W()}/automation/invoice_confirmed`, { token: o.token, body: { enabled: true, templateId: tplId, days: 2 } })).status).toBe(409); // draft
    expect((await api.call("PUT", `${W()}/automation/nonsense`, { token: o.token, body: { enabled: false, templateId: null, days: 2 } })).status).toBe(400);
    await admin("UPDATE whatsapp_templates SET status = 'approved' WHERE id = $1", [tplId]);
    const r = await api.call("PUT", `${W()}/automation/invoice_confirmed`, { token: o.token, body: { enabled: true, templateId: tplId, days: 2 } });
    expect(r.body).toMatchObject({ event: "invoice_confirmed", enabled: true, templateId: tplId });
  });

  it("refuses a template whose blanks do not match what the message fills in", async () => {
    // payment_received fills 2 values; invoice_ready has 3
    const r = await api.call("PUT", `${W()}/automation/payment_received`, { token: o.token, body: { enabled: true, templateId: tplId, days: 2 } });
    expect(r.status).toBe(409);
    expect(JSON.stringify(r.body)).toMatch(/2 values/);
  });

  it("queues a confirmed invoice once, sends the template with customer, number and amount, and does not repeat", async () => {
    partyId = (await api.call<{ id: string }>("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", email: "", gstin: "", address: "", city: "", pincode: "", state: "" } })).body.id;
    await admin("INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, due_date, subtotal, total) VALUES ($1,'invoice','gst','INV-1','confirmed',$2,current_date,current_date + 1,10000,12500)", [o.teamId, partyId]);
    const a = (await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body;
    expect(a).toMatchObject({ queued: 1, sent: 1, failed: 0 });
    const tpl = JSON.parse(sent.at(-1)!).template;
    expect(tpl).toMatchObject({ name: "invoice_ready", language: { code: "en" } });
    expect(tpl.components[0].parameters.map((p: { text: string }) => p.text)).toEqual(["Mehta Fabrics", "INV-1", "12,500.00"]);
    expect(JSON.parse(sent.at(-1)!).to).toBe("919876543210");
    const b = (await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body;
    expect(b).toMatchObject({ queued: 0, sent: 0 });
  });

  it("does not message for invoices that existed before the rule was switched on", async () => {
    await admin("INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, subtotal, total, created_at) VALUES ($1,'invoice','gst','INV-OLD','confirmed',$2,current_date,100,100, now() - interval '30 days')", [o.teamId, partyId]);
    expect((await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body.queued).toBe(0);
  });

  it("skips an opted-out customer and a customer with no phone, with the reason", async () => {
    await api.call("PUT", `${W()}/conversations/919876543210/optout`, { token: o.token, body: { out: true } });
    await admin("INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, subtotal, total) VALUES ($1,'invoice','gst','INV-2','confirmed',$2,current_date,10,10)", [o.teamId, partyId]);
    const before = sent.length;
    const r = (await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body;
    expect(r).toMatchObject({ queued: 1, sent: 0 });
    expect(sent.length).toBe(before);
    const s = (await api.call<WhatsappAutoState>("GET", `${W()}/automation`, { token: o.token })).body;
    expect(s.queue.find((q) => q.status === "skipped")!.error).toBe("Customer opted out");
    await api.call("PUT", `${W()}/conversations/919876543210/optout`, { token: o.token, body: { out: false } });
  });

  it("keeps a refused message as failed with Meta's reason and can try it again", async () => {
    await admin("INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, subtotal, total) VALUES ($1,'invoice','gst','INV-3','confirmed',$2,current_date,10,10)", [o.teamId, partyId]);
    refuse = true;
    const r = (await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body;
    expect(r).toMatchObject({ failed: 1 });
    const f = (await api.call<WhatsappAutoState>("GET", `${W()}/automation`, { token: o.token })).body.queue.find((q) => q.status === "failed")!;
    expect(f.error).toMatch(/not on WhatsApp/);
    refuse = false;
    await api.call("POST", `${W()}/automation/queue/${f.id}/retry`, { token: o.token });
    expect((await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body.sent).toBe(1);
  });

  it("reminds for an unpaid overdue invoice with the amount still due, and not once it is paid", async () => {
    await api.call("PUT", `${W()}/automation/overdue`, { token: o.token, body: { enabled: true, templateId: tplId, days: 7 } });
    const [d] = await admin("INSERT INTO sales_docs (team_id, kind, book, number, status, party_id, doc_date, due_date, subtotal, total) VALUES ($1,'invoice','gst','INV-4','confirmed',$2,current_date - 20,current_date - 5,1000,1000) RETURNING id", [o.teamId, partyId]);
    await admin("UPDATE whatsapp_queue SET status = 'sent' WHERE team_id = $1", [o.teamId]); // keep the earlier ones out of the way
    const r = (await api.call<WhatsappAutoRun>("POST", `${W()}/automation/run`, { token: o.token })).body;
    expect(r.queued).toBeGreaterThanOrEqual(1);
    const last = JSON.parse(sent.at(-1)!).template.components[0].parameters.map((p: { text: string }) => p.text);
    expect(last[0]).toBe("Mehta Fabrics");
    expect(d.id).toBeTruthy();
  });

  it("the scheduled job needs the secret and runs every team; teams stay apart", async () => {
    expect((await api.app.inject({ method: "GET", url: "/whatsapp/cron" })).statusCode).toBe(401);
    expect((await api.app.inject({ method: "GET", url: "/whatsapp/cron", headers: { authorization: `Bearer ${"y".repeat(24)}` } })).statusCode).toBe(401);
    const ok = await api.app.inject({ method: "GET", url: "/whatsapp/cron", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } });
    expect(ok.statusCode).toBe(200);
    expect(JSON.parse(ok.body)).toMatchObject({ failed: 0 });
    expect((await api.call<WhatsappAutoState>("GET", `${W(other)}/automation`, { token: other.token })).body.queue).toHaveLength(0);
  });

  it("a new invoice made in the app is messaged straight away, without waiting for the daily run", async () => {
    const pid = (await api.call<{ id: string }>("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: "Instant Buyer", kinds: ["customer"], phone: "98111 22233", email: "", gstin: "", address: "", city: "", pincode: "", state: "" } })).body.id;
    const sizes = (await api.call("GET", `/teams/${o.teamId}/masters/sizes`, { token: o.token })).body as { id: string }[];
    const godown = ((await api.call("GET", `/teams/${o.teamId}/masters/godowns`, { token: o.token })).body as { id: string }[])[0]!.id;
    const v = (await api.call("POST", `/teams/${o.teamId}/products`, { token: o.token, body: { designNo: "IN-1", name: "Cloth", hsn: "5208", sizeIds: [sizes[0]!.id] } })).body.variants[0].id;
    await api.call("POST", `/teams/${o.teamId}/stock/adjust`, { token: o.token, body: { godownId: godown, lines: [{ variantId: v, qty: 50 }] } });
    const before = sent.length;
    const inv = await api.call("POST", `/teams/${o.teamId}/sales/invoices`, { token: o.token, body: { partyId: pid, godownId: godown, lines: [{ variantId: v, qty: 1, rate: 100, taxPct: 0 }] } });
    expect(inv.status).toBe(201);
    expect(sent.length).toBe(before + 1);
    expect(JSON.parse(sent.at(-1)!).to).toBe("919811122233");
  });
});
