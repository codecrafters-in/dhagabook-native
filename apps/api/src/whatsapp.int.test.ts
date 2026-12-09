import { createServer, type Server } from "node:http";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappStatus } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

// A stand-in for Meta's Graph API: records what it was sent and refuses what a test asks it to.
let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>;
let n = 0;
const seen: { path: string; auth: string; body: string }[] = [];
const T = (t = o) => `/teams/${t.teamId}/whatsapp`;
const ST = (t = o) => `${T(t)}/status`;
const GOOD = "good-token-0123456789abcdef";
const PDF = Buffer.from(`%PDF-1.4\n${"x".repeat(300)}`).toString("base64");

beforeAll(async () => {
  graph = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks).toString("latin1"); const path = req.url ?? "";
      seen.push({ path, auth: String(req.headers.authorization), body });
      const send = (code: number, j: unknown) => { res.writeHead(code, { "content-type": "application/json" }); res.end(JSON.stringify(j)); };
      if (req.headers.authorization !== `Bearer ${GOOD}`) return send(401, { error: { code: 190, message: "Invalid OAuth access token" } });
      if (path.startsWith("/555000111?")) return send(200, { display_phone_number: "+1 555 000 111", verified_name: "Test Textiles" });
      if (path.startsWith("/999")) return send(400, { error: { code: 100, message: "Unsupported get request" } });
      if (path.endsWith("/media")) return send(200, { id: "media-1" });
      if (body.includes("919000000024")) return send(400, { error: { code: 131047, message: "Re-engagement message" } });
      return send(200, { messages: [{ id: `wamid.${++n}` }] });
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("wa");
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp Cloud API connection", () => {
  it("starts not connected; a wrong token or Phone number ID is refused in plain words and nothing is saved", async () => {
    expect((await api.call<WhatsappStatus>("GET", ST(), { token: o.token })).body).toMatchObject({ connected: false, recent: [] });
    const bad = await api.call("PUT", `${T()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "wrong-token-0123456789abcdef" } });
    expect(bad.status).toBe(400);
    expect(bad.body.message).toMatch(/token is wrong or has expired/);
    const wrongId = await api.call("PUT", `${T()}/connection`, { token: o.token, body: { phoneNumberId: "99900011122", token: GOOD } });
    expect(wrongId.body.message).toMatch(/Phone number ID is wrong/);
    expect((await api.call<WhatsappStatus>("GET", ST(), { token: o.token })).body.connected).toBe(false);
    expect((await api.call("POST", `${T()}/test`, { token: o.token, body: { to: "9876543210" } })).status).toBe(409); // not connected yet
  });

  it("connects without ever returning the token; only the owner can connect", async () => {
    const r = await api.call<WhatsappStatus>("PUT", `${T()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: GOOD } });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ connected: true, displayNumber: "+1 555 000 111", verifiedName: "Test Textiles" });
    expect(JSON.stringify(r.body)).not.toContain("good-token");
    const clerk = await api.joinTeam(o, "clerk", "salesperson");
    expect((await api.call("PUT", `${T()}/connection`, { token: clerk.token, body: { phoneNumberId: "555000111", token: GOOD } })).status).toBe(403);
  });

  it("test message uses Meta's hello_world template to the full number, with the saved token", async () => {
    seen.length = 0;
    const r = await api.call<WhatsappStatus>("POST", `${T()}/test`, { token: o.token, body: { to: "098765 43210" } });
    expect(r.status).toBe(200);
    const m = seen.find((x) => x.path === "/555000111/messages")!;
    expect(m.auth).toBe(`Bearer ${GOOD}`);
    expect(JSON.parse(m.body)).toMatchObject({ messaging_product: "whatsapp", to: "919876543210", type: "template", template: { name: "hello_world" } });
    expect(r.body.recent[0]).toMatchObject({ to: "919876543210", kind: "test", status: "sent" });
    expect(r.body.sentThisMonth).toBe(1);
  });

  it("sends a PDF: uploads it, then sends it as a document with the text as caption; a non-PDF is refused", async () => {
    seen.length = 0;
    const r = await api.call<WhatsappStatus>("POST", `${T()}/send`, { token: o.token, body: { to: "9876543210", text: "Invoice INV-1", pdf: { filename: "INV-1.pdf", base64: PDF } } });
    expect(r.status).toBe(200);
    expect(seen[0]!.path).toBe("/555000111/media");
    expect(seen[0]!.body).toContain("application/pdf");
    expect(JSON.parse(seen[1]!.body)).toMatchObject({ to: "919876543210", type: "document", document: { id: "media-1", filename: "INV-1.pdf", caption: "Invoice INV-1" } });
    const notPdf = await api.call("POST", `${T()}/send`, { token: o.token, body: { to: "9876543210", text: "x", pdf: { filename: "a.pdf", base64: Buffer.from("not a pdf ".repeat(20)).toString("base64") } } });
    expect(notPdf.status).toBe(400);
    expect((await api.call("POST", `${T()}/send`, { token: o.token, body: { to: "12", text: "x" } })).status).toBe(400);
  });

  it("a refusal by WhatsApp (24-hour rule) comes back in plain words and is logged as failed", async () => {
    const r = await api.call("POST", `${T()}/send`, { token: o.token, body: { to: "9000000024", text: "Hello" } });
    expect(r.status).toBe(200);
    expect(r.body.error).toMatch(/24 hours/);
    const list = (await api.call<WhatsappStatus>("GET", ST(), { token: o.token })).body;
    expect(list.recent[0]).toMatchObject({ status: "failed", kind: "text" });
    expect(list.recent[0]!.error).toMatch(/24 hours/);
  });

  it("another team sees nothing, and disconnect removes the connection", async () => {
    const other = await api.newOwner("wa2");
    expect((await api.call<WhatsappStatus>("GET", ST(other), { token: other.token })).body).toMatchObject({ connected: false, recent: [] });
    expect((await api.call("GET", ST(), { token: other.token })).status).toBeGreaterThanOrEqual(400); // not their team
    expect((await api.call<WhatsappStatus>("DELETE", `${T()}/connection`, { token: o.token })).body.connected).toBe(false);
    expect((await api.call("POST", `${T()}/test`, { token: o.token, body: { to: "9876543210" } })).status).toBe(409);
  });
});
