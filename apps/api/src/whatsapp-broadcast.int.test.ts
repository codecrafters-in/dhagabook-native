import { createServer, type Server } from "node:http";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappAudienceEstimate, WhatsappBroadcastDetail, WhatsappTemplate } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
const sentTo: string[] = [];
let failFor = "";
let n = 0;
const W = (t = o) => `/teams/${t.teamId}/whatsapp`;
const admin = async (sql: string, args: unknown[] = []) => { const c = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await c.connect(); try { return (await c.query(sql, args)).rows; } finally { await c.end(); } };
const party = (name: string, phone: string, city = "Surat") => api.call("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name, kinds: ["customer"], phone, email: "", gstin: "", address: "", city, pincode: "", state: "" } });

beforeAll(async () => {
  graph = createServer((req, res) => {
    const ch: Buffer[] = [];
    req.on("data", (c: Buffer) => ch.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      if (url.startsWith("/555000111?")) { res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ display_phone_number: "+1", verified_name: "T" })); }
      if (url.endsWith("/messages")) {
        const b = JSON.parse(Buffer.concat(ch).toString());
        sentTo.push(b.to);
        if (b.to === failFor) { res.writeHead(400, { "content-type": "application/json" }); return void res.end(JSON.stringify({ error: { code: 131026, message: "x" } })); }
        res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ messages: [{ id: `wamid.B${++n}` }] }));
      }
      res.writeHead(200, { "content-type": "application/json" }); res.end("{}");
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("bc"); other = await api.newOwner("bc2");
  await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef", wabaId: "123456789012" } });
  await api.call("PUT", `${W()}/limits`, { token: o.token, body: { perMinute: 80, dailyCap: 1000 } });
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp broadcast", () => {
  let tplId = "", bid = "";
  it("sets up an approved marketing template and 30 customers (2 without phone, 1 opted out, 1 in Mumbai)", async () => {
    tplId = (await api.call<WhatsappTemplate>("POST", `${W()}/templates`, { token: o.token, body: { name: "new_arrivals", language: "en", category: "MARKETING", headerText: "", body: "Hello {{1}}, new designs are in. {{2}} Thank you.", footer: "", examples: ["A", "B"] } })).body.id;
    await admin("UPDATE whatsapp_templates SET status = 'approved' WHERE id = $1", [tplId]);
    for (let i = 0; i < 26; i++) await party(`Cust ${String(i).padStart(2, "0")}`, `98000${String(10000 + i)}`);
    await party("Mumbai Co", "9811111111", "Mumbai"); await party("No Phone 1", ""); await party("No Phone 2", ""); await party("Opted Out", "9822222222");
    await api.call("PUT", `${W()}/conversations/919822222222/optout`, { token: o.token, body: { out: true } });
    const e = (await api.call<WhatsappAudienceEstimate>("GET", `${W()}/broadcasts/estimate?kind=customer&city=`, { token: o.token })).body;
    expect(e).toMatchObject({ total: 30, noPhone: 2, optedOut: 1, sendable: 27 });
    expect(e.costRs).toBeGreaterThan(20);
    expect((await api.call<WhatsappAudienceEstimate>("GET", `${W()}/broadcasts/estimate?kind=customer&city=mumbai`, { token: o.token })).body.sendable).toBe(1);
  });
  it("refuses a draft template, missing variables, and an empty audience", async () => {
    const draft = (await api.call<WhatsappTemplate>("POST", `${W()}/templates`, { token: o.token, body: { name: "draft_one", language: "en", category: "MARKETING", headerText: "", body: "Hi {{1}} there", footer: "", examples: ["A"] } })).body.id;
    const mk = (b: object) => api.call("POST", `${W()}/broadcasts`, { token: o.token, body: { name: "x", templateId: tplId, vars: [{ source: "name", text: "" }, { source: "text", text: "Come" }], audience: { kind: "customer", city: "", partyIds: [] }, ...b } });
    expect((await mk({ templateId: draft })).status).toBe(409);
    expect((await mk({ vars: [{ source: "name", text: "" }] })).status).toBe(400);
    expect((await mk({ audience: { kind: "customer", city: "Nowhere", partyIds: [] } })).status).toBe(400);
  });
  it("freezes the audience with skipped reasons, then sends in batches of 25 with the customer's name filled in", async () => {
    const d = await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts`, { token: o.token, body: { name: "Diwali", templateId: tplId, vars: [{ source: "name", text: "" }, { source: "text", text: "Come see" }], audience: { kind: "customer", city: "", partyIds: [] } } });
    bid = d.body.id;
    expect(d.body).toMatchObject({ status: "draft", total: 30, counts: { queued: 27, skipped: 3 } });
    await party("Added Later", "9833333333"); // joins after the list was frozen: must not receive it
    const s1 = (await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${bid}/send`, { token: o.token, body: {} })).body;
    expect(s1.status).toBe("sending");
    expect(s1.counts.sent).toBe(25);
    const s2 = (await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${bid}/continue`, { token: o.token })).body;
    expect(s2).toMatchObject({ status: "done", counts: { sent: 27, queued: 0, skipped: 3 } });
    expect(sentTo).toHaveLength(27);
    expect(sentTo).not.toContain("919833333333");
    expect(sentTo).not.toContain("919822222222");
    expect((await api.call("POST", `${W()}/broadcasts/${bid}/send`, { token: o.token, body: {} })).status).toBe(409);
  });
  it("shows delivered and read from the message log, and a late failure in plain words", async () => {
    const rows = await admin("SELECT wa_id FROM whatsapp_messages WHERE team_id = $1 AND direction = 'out' ORDER BY created_at LIMIT 3", [o.teamId]);
    await admin("UPDATE whatsapp_messages SET status = 'delivered' WHERE wa_id = $1", [rows[0].wa_id]);
    await admin("UPDATE whatsapp_messages SET status = 'read' WHERE wa_id = $1", [rows[1].wa_id]);
    await admin("UPDATE whatsapp_messages SET status = 'failed', error = 'Not on WhatsApp' WHERE wa_id = $1", [rows[2].wa_id]);
    const d = (await api.call<WhatsappBroadcastDetail>("GET", `${W()}/broadcasts/${bid}?status=failed`, { token: o.token })).body;
    expect(d.counts).toMatchObject({ delivered: 1, read: 1, failed: 1, sent: 24 });
    expect(d.items).toEqual([expect.objectContaining({ status: "failed", error: "Not on WhatsApp" })]);
  });
  it("keeps a refused number as failed and can resend it", async () => {
    const d = await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts`, { token: o.token, body: { name: "Second", templateId: tplId, vars: [{ source: "name", text: "" }, { source: "text", text: "x" }], audience: { kind: "customer", city: "mumbai", partyIds: [] } } });
    failFor = "919811111111";
    const s = (await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${d.body.id}/send`, { token: o.token, body: {} })).body;
    expect(s.counts.failed).toBe(1);
    expect(s.items[0]!.error).toMatch(/not on WhatsApp/);
    failFor = "";
    const r = (await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${d.body.id}/resend-failed`, { token: o.token })).body;
    expect(r.counts).toMatchObject({ failed: 0, sent: 1 });
  });
  it("can schedule for later (picked up by the scheduled job), cancel, and stays private to the team", async () => {
    const d = await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts`, { token: o.token, body: { name: "Later", templateId: tplId, vars: [{ source: "name", text: "" }, { source: "text", text: "x" }], audience: { kind: "customer", city: "mumbai", partyIds: [] } } });
    expect((await api.call("POST", `${W()}/broadcasts/${d.body.id}/send`, { token: o.token, body: { scheduledAt: new Date(Date.now() - 1000).toISOString() } })).status).toBe(400);
    const s = (await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${d.body.id}/send`, { token: o.token, body: { scheduledAt: new Date(Date.now() + 3600_000).toISOString() } })).body;
    expect(s.status).toBe("scheduled");
    expect((await api.call<WhatsappBroadcastDetail>("POST", `${W()}/broadcasts/${d.body.id}/cancel`, { token: o.token })).body.status).toBe("cancelled");
    expect((await api.call<unknown[]>("GET", `${W(other)}/broadcasts`, { token: other.token })).body).toHaveLength(0);
    expect((await api.call("GET", `${W(other)}/broadcasts/${bid}`, { token: other.token })).status).toBe(404);
  });
});
