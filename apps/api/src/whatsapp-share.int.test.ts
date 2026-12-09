import { createHmac } from "node:crypto";
import { createServer, type Server } from "node:http";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { WhatsappThread } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi, graph: Server, o: Awaited<ReturnType<TestApi["newOwner"]>>;
const calls: { url: string; body: Buffer }[] = [];
const PEER = "919876543210", SECRET = "not-a-real-app-secret";
const W = () => `/teams/${o.teamId}/whatsapp`;

beforeAll(async () => {
  graph = createServer((req, res) => {
    const ch: Buffer[] = [];
    req.on("data", (c: Buffer) => ch.push(c));
    req.on("end", () => {
      const url = req.url ?? "";
      calls.push({ url: `${req.method} ${url}`, body: Buffer.concat(ch) });
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify(url.startsWith("/555000111?") ? { display_phone_number: "+1", verified_name: "T" } : url.endsWith("/media") ? { id: `M${calls.length}` } : { messages: [{ id: `wamid.S${calls.length}` }] }));
    });
  });
  await new Promise<void>((r) => graph.listen(0, r));
  process.env.WHATSAPP_GRAPH_URL = `http://127.0.0.1:${(graph.address() as { port: number }).port}`;
  api = await bootApi();
  o = await api.newOwner("sh");
  await api.call("PUT", `${W()}/connection`, { token: o.token, body: { phoneNumberId: "555000111", token: "good-token-0123456789abcdef", appSecret: SECRET } });
});
afterAll(async () => { await api.app.close(); graph.close(); delete process.env.WHATSAPP_GRAPH_URL; });

describe("WhatsApp share designs", () => {
  let withPhoto = "", noPhoto = "";
  it("sets up two designs, one with a photo", async () => {
    const size = (await api.call<{ id: string }[]>("GET", `/teams/${o.teamId}/masters/sizes`, { token: o.token })).body[0]!.id;
    const mk = async (designNo: string) => (await api.call<{ id: string }>("POST", `/teams/${o.teamId}/products`, { token: o.token, body: { designNo, name: `Design ${designNo}`, sizeIds: [size] } })).body.id;
    withPhoto = await mk("SH-1"); noPhoto = await mk("SH-2");
    const png = await sharp({ create: { width: 60, height: 60, channels: 3, background: "#cc3366" } }).png().toBuffer();
    expect((await api.call("POST", `/teams/${o.teamId}/products/${withPhoto}/images`, { token: o.token, raw: { data: png, type: "image/png" } })).status).toBeLessThan(300);
    expect(withPhoto && noPhoto).toBeTruthy();
  });
  it("refuses to share when the customer has not written in 24 hours, saying why", async () => {
    const r = await api.call<WhatsappThread & { sent: number; error?: string }>("POST", `${W()}/conversations/${PEER}/share`, { token: o.token, body: { items: [{ productId: withPhoto, caption: "x" }] } });
    expect(r.body).toMatchObject({ sent: 0, error: expect.stringMatching(/24 hours/) });
  });
  it("sends the photo as JPEG (WhatsApp does not take WebP) with its caption, and a text for a design without a photo", async () => {
    const raw = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: "555000111" }, messages: [{ id: "wamid.IN", from: PEER, type: "text", text: { body: "show me designs" } }] } }] }] });
    const h = await api.app.inject({ method: "POST", url: `/whatsapp/webhook/${o.teamId}`, headers: { "content-type": "application/json", "x-hub-signature-256": `sha256=${createHmac("sha256", SECRET).update(raw).digest("hex")}` }, payload: raw });
    expect(h.statusCode).toBe(200);
    const start = calls.length;
    const r = await api.call<WhatsappThread & { sent: number; error?: string }>("POST", `${W()}/conversations/${PEER}/share`, { token: o.token, body: { items: [{ productId: withPhoto, caption: "SH-1 Design\nRs 1,000" }, { productId: noPhoto, caption: "SH-2 Design" }] } });
    expect(r.body).toMatchObject({ sent: 2 });
    expect(r.body.error).toBeUndefined();
    const made = calls.slice(start);
    const up = made.find((c) => c.url.endsWith("/media"))!;
    expect(up.body.includes(Buffer.from("image/jpeg"))).toBe(true);
    expect(up.body.subarray(up.body.indexOf(Buffer.from([0xff, 0xd8])), up.body.indexOf(Buffer.from([0xff, 0xd8])) + 2).toString("hex")).toBe("ffd8"); // a real JPEG
    const sends = made.filter((c) => c.url.endsWith("/messages")).map((c) => JSON.parse(c.body.toString()));
    expect(sends[0]).toMatchObject({ type: "image", image: { caption: "SH-1 Design\nRs 1,000" } });
    expect(sends[1]).toMatchObject({ type: "text", text: { body: "SH-2 Design" } });
  });
  it("refuses more than 10 designs, none, and a design that does not exist", async () => {
    const item = { productId: withPhoto, caption: "x" };
    expect((await api.call("POST", `${W()}/conversations/${PEER}/share`, { token: o.token, body: { items: Array(11).fill(item) } })).status).toBe(400);
    expect((await api.call("POST", `${W()}/conversations/${PEER}/share`, { token: o.token, body: { items: [] } })).status).toBe(400);
    expect((await api.call("POST", `${W()}/conversations/${PEER}/share`, { token: o.token, body: { items: [{ productId: "00000000-0000-4000-8000-000000000001", caption: "x" }] } })).status).toBe(404);
  });
});
