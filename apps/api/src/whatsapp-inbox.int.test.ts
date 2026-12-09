import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappConversation, WhatsappThread } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
const SECRET = "not-a-real-app-secret", PEER = "919876543210";
const calls: string[] = [];
let n = 0;
const W = (t = o) => `/teams/${t.teamId}/whatsapp`;
const hook = (payload: unknown) => {
  const raw = JSON.stringify(payload);
  return api.app.inject({ method: "POST", url: `/whatsapp/webhook/${o.teamId}`, headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}` }, payload: raw });
};
const inbound = (id: string, m: object) => hook({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "555000111" }, messages: [{ id, from: PEER, ...m }] } }] }] });

beforeAll(async () => {
  graph = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      calls.push(`${req.method} ${req.url}`);
      const url = req.url ?? "";
      if (url === "/MEDIA1") { res.writeHead(200, { "content-type": "application/json" }); res.end(JSON.stringify({ url: `http://127.0.0.1:${(graph.address() as { port: number }).port}/file`, mime_type: "image/jpeg" })); return; }
      if (url === "/file") { res.writeHead(200, { "content-type": "image/jpeg" }); res.end(Buffer.from("fake-jpeg-bytes")); return; }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(url.startsWith("/555000111?") ? { display_phone_number: "+1 555", verified_name: "T" } : url.endsWith("/media") ? { id: "UPLOADED1" } : { messages: [{ id: `wamid.X${++n}` }] }));
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("ib");
  other = await api.newOwner("ib2");
  await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef", appSecret: SECRET } });
  await api.call("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", email: "", gstin: "", address: "", city: "", pincode: "", state: "" } });
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp inbox", () => {
  it("lists one chat per customer with the party name, last message and unread count; opening it clears the count", async () => {
    await inbound("wamid.I1", { type: "text", text: { body: "Send me the price list" } });
    await inbound("wamid.I2", { type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg", caption: "this design" } });
    const l = (await api.call<{ items: WhatsappConversation[] }>("GET", `${W()}/conversations?q=`, { token: o.token })).body.items;
    expect(l).toHaveLength(1);
    expect(l[0]).toMatchObject({ peer: PEER, partyName: "Mehta Fabrics", unread: 2, windowOpen: true, lastDirection: "in" });
    expect((await api.call<{ unread: number }>("GET", `${W()}/unread`, { token: o.token })).body.unread).toBe(2);
    const t = (await api.call<WhatsappThread>("GET", `${W()}/conversations/${PEER}`, { token: o.token })).body;
    expect(t).toMatchObject({ partyName: "Mehta Fabrics", windowOpen: true });
    expect(t.messages.map((m) => m.kind)).toEqual(["text", "image"]);
    expect(t.messages[1]).toMatchObject({ hasMedia: true, body: "this design" });
    await api.call("POST", `${W()}/conversations/${PEER}/read`, { token: o.token });
    expect((await api.call<{ unread: number }>("GET", `${W()}/unread`, { token: o.token })).body.unread).toBe(0);
  });

  it("searches by name or number", async () => {
    const by = async (q: string) => (await api.call<{ items: unknown[] }>("GET", `${W()}/conversations?q=${q}`, { token: o.token })).body.items.length;
    expect([await by("mehta"), await by("98765"), await by("zzz")]).toEqual([1, 1, 0]);
  });

  it("replies with text, and with a PDF (uploaded to Meta first, then sent as a document)", async () => {
    const t = await api.call<WhatsappThread>("POST", `${W()}/conversations/${PEER}/messages`, { token: o.token, body: { text: "Rate is 450" } });
    expect(t.body.error).toBeUndefined();
    expect(t.body.messages.at(-1)).toMatchObject({ direction: "out", body: "Rate is 450", status: "sent" });
    const f = await api.call<WhatsappThread>("POST", `${W()}/conversations/${PEER}/messages`, { token: o.token, body: { text: "Price list", file: { filename: "list.pdf", mime: "application/pdf", base64: Buffer.from("%PDF-1.4 fake body for a test").toString("base64") } } });
    expect(f.body.messages.at(-1)).toMatchObject({ kind: "document", filename: "list.pdf", mime: "application/pdf" });
    expect(calls.some((c) => c.endsWith("/media"))).toBe(true);
  });

  it("refuses an empty reply and a non-JPEG/PNG photo", async () => {
    expect((await api.call("POST", `${W()}/conversations/${PEER}/messages`, { token: o.token, body: { text: "" } })).status).toBe(400);
    expect((await api.call("POST", `${W()}/conversations/${PEER}/messages`, { token: o.token, body: { text: "", file: { filename: "a.webp", mime: "image/webp", base64: Buffer.from("x".repeat(40)).toString("base64") } } })).status).toBe(400);
  });

  it("downloads the customer's photo through the server, so the token never reaches the browser", async () => {
    const t = (await api.call<WhatsappThread>("GET", `${W()}/conversations/${PEER}`, { token: o.token })).body;
    const id = t.messages.find((m) => m.kind === "image")!.id;
    const r = await api.app.inject({ method: "GET", url: `${W()}/media/${id}`, headers: { authorization: `Bearer ${o.token}` } });
    expect([r.statusCode, r.headers["content-type"], r.body]).toEqual([200, "image/jpeg", "fake-jpeg-bytes"]);
  });

  it("refuses a free reply once the customer's last message is over 24 hours old, and says why", async () => {
    const db = new Client({ connectionString: process.env.TEST_ADMIN_URL });
    await db.connect();
    await db.query("UPDATE whatsapp_messages SET created_at = now() - interval '25 hours' WHERE direction = 'in' AND team_id = $1", [o.teamId]);
    await db.end();
    const l = (await api.call<{ items: WhatsappConversation[] }>("GET", `${W()}/conversations?q=`, { token: o.token })).body.items;
    expect(l[0]!.windowOpen).toBe(false);
    const t = await api.call<WhatsappThread>("POST", `${W()}/conversations/${PEER}/messages`, { token: o.token, body: { text: "hello again" } });
    expect(t.body.error).toMatch(/24 hours/);
  });

  it("blocks and unblocks a customer, and keeps teams apart", async () => {
    await api.call("PUT", `${W()}/conversations/${PEER}/optout`, { token: o.token, body: { out: true } });
    expect((await api.call<WhatsappThread>("GET", `${W()}/conversations/${PEER}`, { token: o.token })).body.optedOut).toBe(true);
    await api.call("PUT", `${W()}/conversations/${PEER}/optout`, { token: o.token, body: { out: false } });
    expect((await api.call<WhatsappThread>("GET", `${W()}/conversations/${PEER}`, { token: o.token })).body.optedOut).toBe(false);
    expect((await api.call<{ items: unknown[] }>("GET", `${W(other)}/conversations?q=`, { token: other.token })).body.items).toHaveLength(0);
    expect((await api.call("GET", `${W(other)}/conversations/${PEER}`, { token: other.token })).body).toMatchObject({ messages: [] });
  });
});
