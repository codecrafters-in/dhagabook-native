import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappHealth } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
let refuse = true, n = 0, quality = "GREEN";
const W = (t = o) => `/teams/${t.teamId}/whatsapp`;
beforeAll(async () => {
  graph = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      const url = req.url ?? "";
      if (url.startsWith("/555000111?fields=quality")) { res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ quality_rating: quality, messaging_limit_tier: "TIER_1K" })); }
      if (url.startsWith("/555000111?")) { res.writeHead(200, { "content-type": "application/json" }); return void res.end(JSON.stringify({ display_phone_number: "+1", verified_name: "T" })); }
      if (refuse) { res.writeHead(400, { "content-type": "application/json" }); return void res.end(JSON.stringify({ error: { code: 131026, message: "x" } })); }
      res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ messages: [{ id: `wamid.H${++n}` }] }));
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("hl"); other = await api.newOwner("hl2");
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp health", () => {
  it("says not connected before connecting", async () => {
    expect((await api.call<WhatsappHealth>("GET", `${W()}/health`, { token: o.token })).body).toMatchObject({ connected: false, failures: [] });
  });
  it("reads quality and the daily limit from Meta, and lists failed sends with the reason", async () => {
    await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef" } });
    await api.call("POST", `${W()}/send`, { token: o.token, body: { to: "9876543210", text: "Hello" } }); // refused by the stand-in
    const h = (await api.call<WhatsappHealth>("GET", `${W()}/health`, { token: o.token })).body;
    expect(h).toMatchObject({ connected: true, quality: "GREEN", tier: "TIER_1K", tierLabel: "1,000 customers a day", perDay: 1000, error: null });
    expect(h.stats.failed).toBe(1);
    expect(h.failures[0]).toMatchObject({ kind: "text", canResend: true, error: expect.stringMatching(/not on WhatsApp/) });
    quality = "RED";
    expect((await api.call<WhatsappHealth>("GET", `${W()}/health`, { token: o.token })).body.quality).toBe("RED");
  });
  it("cannot resend while the customer is outside the 24-hour window, and says why", async () => {
    const f = (await api.call<WhatsappHealth>("GET", `${W()}/health`, { token: o.token })).body.failures[0]!;
    refuse = false;
    const r = await api.call<{ error?: string }>("POST", `${W()}/messages/${f.id}/resend`, { token: o.token });
    expect(r.body.error).toMatch(/24 hours/);
  });
  it("keeps teams apart", async () => {
    expect((await api.call<WhatsappHealth>("GET", `${W(other)}/health`, { token: other.token })).body.failures).toHaveLength(0);
    const f = (await api.call<WhatsappHealth>("GET", `${W()}/health`, { token: o.token })).body.failures[0]!;
    expect((await api.call("POST", `${W(other)}/messages/${f.id}/resend`, { token: other.token })).status).toBe(404);
  });
});
