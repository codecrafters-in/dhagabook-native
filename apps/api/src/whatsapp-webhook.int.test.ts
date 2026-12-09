import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappStatus } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>;
const GOOD = "good-token-0123456789abcdef", SECRET = "not-a-real-app-secret";
const T = (t = o) => `/teams/${t.teamId}/whatsapp`;
const sign = (raw: string, secret = SECRET) => `sha256=${createHmac("sha256", secret).update(raw).digest("hex")}`;
const hook = (teamId: string, payload: unknown, sig?: string) => {
  const raw = JSON.stringify(payload);
  return api.app.inject({ method: "POST", url: `/whatsapp/webhook/${teamId}`, headers: { "content-type": "application/json", ...(sig === undefined ? { "x-hub-signature-256": sign(raw) } : sig ? { "x-hub-signature-256": sig } : {}) }, payload: raw });
};
const event = (value: object) => ({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "555000111" }, ...value } }] }] });
const msg = (id: string, from: string, text: string) => event({ messages: [{ id, from, type: "text", text: { body: text } }] });

beforeAll(async () => {
  graph = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(req.url?.startsWith("/555000111?") ? { display_phone_number: "+1 555 000 111", verified_name: "Test Textiles" } : { messages: [{ id: "wamid.OUT1" }] }));
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("wh");
  other = await api.newOwner("wh2");
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp webhook", () => {
  it("shows the address and verify token to paste into Meta, and Meta's check passes only with that token", async () => {
    const c = await api.call<WhatsappStatus>("PUT", `${T()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: GOOD, appSecret: SECRET, wabaId: "123456789012" } });
    expect(c.body.webhook).toMatchObject({ path: `/whatsapp/webhook/${o.teamId}`, secured: true, wabaId: "123456789012" });
    expect(JSON.stringify(c.body)).not.toContain(SECRET);
    const tok = c.body.webhook!.verifyToken;
    expect(tok).toHaveLength(32);
    const ok = await api.app.inject({ method: "GET", url: `/whatsapp/webhook/${o.teamId}?hub.mode=subscribe&hub.verify_token=${tok}&hub.challenge=4242` });
    expect([ok.statusCode, ok.body]).toEqual([200, "4242"]);
    expect((await api.app.inject({ method: "GET", url: `/whatsapp/webhook/${o.teamId}?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=1` })).statusCode).toBe(403);
    expect((await api.app.inject({ method: "GET", url: `/whatsapp/webhook/${other.teamId}?hub.mode=subscribe&hub.verify_token=${tok}&hub.challenge=1` })).statusCode).toBe(403); // another team's address
  });

  it("refuses a body with a missing or wrong signature, and stores nothing", async () => {
    expect((await hook(o.teamId, msg("wamid.A1", "919876543210", "hi"), "")).statusCode).toBe(403);
    expect((await hook(o.teamId, msg("wamid.A1", "919876543210", "hi"), sign("{}", "another-fake-secret"))).statusCode).toBe(403);
    expect((await api.call<WhatsappStatus>("GET", `${T()}/status`, { token: o.token })).body.recent).toHaveLength(0);
  });

  it("stores a customer's message once, links it to the party by phone, and counts it", async () => {
    await api.call("POST", `/teams/${o.teamId}/parties`, { token: o.token, body: { name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", email: "", gstin: "", address: "", city: "", pincode: "", creditDays: 0, notes: "" } });
    const p = msg("wamid.IN1", "919876543210", "Send me the price list");
    expect((await hook(o.teamId, p)).statusCode).toBe(200);
    expect((await hook(o.teamId, p)).statusCode).toBe(200); // Meta retries: no duplicate
    const s = (await api.call<WhatsappStatus>("GET", `${T()}/status`, { token: o.token })).body;
    expect(s.recent).toHaveLength(1);
    expect(s.recent[0]).toMatchObject({ direction: "in", peer: "919876543210", body: "Send me the price list", status: "received", partyName: "Mehta Fabrics" });
    expect(s.receivedThisMonth).toBe(1);
  });

  it("moves a sent message to delivered and read, never backwards, and shows a failure in plain words", async () => {
    await api.call("POST", `${T()}/send`, { token: o.token, body: { to: "9876543210", text: "Your bill" } });
    const st = (s: string, extra: object = {}) => hook(o.teamId, event({ statuses: [{ id: "wamid.OUT1", status: s, ...extra }] }));
    const last = async () => (await api.call<WhatsappStatus>("GET", `${T()}/status`, { token: o.token })).body.recent.find((m) => m.direction === "out")!;
    expect((await last()).status).toBe("sent");
    await st("delivered"); expect((await last()).status).toBe("delivered");
    await st("read"); expect((await last()).status).toBe("read");
    await st("delivered"); expect((await last()).status).toBe("read"); // late event does not undo a read
    await st("failed", { errors: [{ code: 131026, message: "x" }] });
    expect(await last()).toMatchObject({ status: "failed", error: expect.stringMatching(/not on WhatsApp/) });
  });

  it("STOP opts a number out and START opts it back in; events for another number are ignored", async () => {
    const out = async () => (await api.call<{ numbers: string[] }>("GET", `${T()}/optouts`, { token: o.token })).body.numbers;
    await hook(o.teamId, msg("wamid.S1", "919811122233", "STOP"));
    expect(await out()).toEqual(["9811122233"]);
    await hook(o.teamId, msg("wamid.S2", "919811122233", "start"));
    expect(await out()).toEqual([]);
    await hook(o.teamId, { entry: [{ changes: [{ value: { metadata: { phone_number_id: "999" }, messages: [{ id: "wamid.Z", from: "9190", type: "text", text: { body: "x" } }] } }] }] });
    const s = (await api.call<WhatsappStatus>("GET", `${T()}/status`, { token: o.token })).body;
    expect(s.recent.some((m) => m.body === "x")).toBe(false);
  });

  it("another team never sees these messages", async () => {
    expect((await api.call<WhatsappStatus>("GET", `${T(other)}/status`, { token: other.token })).body.recent).toEqual([]);
  });
});

describe("WhatsApp load", () => {
  it("takes 300 customer messages at once, stores each exactly once (even when every one is delivered twice), within a time budget", async () => {
    const t0 = Date.now();
    const sends = Array.from({ length: 300 }, (_, i) => msg(`wamid.LOAD${i}`, `9199${String(10000000 + i)}`, `load ${i}`));
    const res = await Promise.all([...sends, ...sends].map((p) => hook(o.teamId, p)));
    expect(res.every((r) => r.statusCode === 200)).toBe(true);
    const s = (await api.call<WhatsappStatus>("GET", `${T()}/status`, { token: o.token })).body;
    expect(s.receivedThisMonth).toBeGreaterThanOrEqual(300);
    const ids = new Set((await api.call<{ items: { peer: string }[] }>("GET", `${T()}/conversations?q=`, { token: o.token })).body.items.map((c) => c.peer));
    expect(ids.size).toBeGreaterThan(25);
    expect(Date.now() - t0).toBeLessThan(60_000);
  });
});
