import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
let invoiceId = "", billId = "";

const get = (path: string, token = o.token) => api.app.inject({ method: "GET", url: `${T()}${path}`, headers: { authorization: `Bearer ${token}` } });
const post = (path: string, body: unknown) => api.call("POST", `${T()}${path}`, { token: o.token, body });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("docpdf");
  const sizes = Object.fromEntries(((await api.call<{ id: string; name: string }[]>("GET", `${T()}/masters/sizes`, { token: o.token })).body).map((x) => [x.name, x.id]));
  const godown = (await api.call<{ id: string }[]>("GET", `${T()}/masters/godowns`, { token: o.token })).body[0]!.id;
  const pr = await post("/products", { designNo: "PDF-1", name: "Poplin", sizeIds: [sizes["44 inch"]] });
  const variant = pr.body.variants[0].id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: variant, qty: 100 }] });
  const cust = (await post("/parties", { name: "AUD PDF Customer", kinds: ["customer"], phone: "9000000021" })).body.id;
  const vend = (await post("/parties", { name: "AUD PDF Vendor", kinds: ["vendor"], phone: "9000000022" })).body.id;
  invoiceId = ((await post("/sales/invoices", { partyId: cust, godownId: godown, lines: [{ variantId: variant, qty: 3, rate: 100, taxPct: 5, discPct: 10 }] })).body as SalesDoc).id;
  billId = ((await post("/purchase/bills", { partyId: vend, godownId: godown, vendorBillNo: "V-1", lines: [{ variantId: variant, qty: 5, rate: 50, taxPct: 5 }] })).body as SalesDoc).id;
});
afterAll(async () => { await api.app.close(); });

describe("document PDF", () => {
  it("an invoice comes back as a PDF file named after its number", async () => {
    const r = await get(`/sales/docs/${invoiceId}/pdf`);
    expect(r.statusCode).toBe(200);
    expect(r.headers["content-type"]).toBe("application/pdf");
    expect(String(r.headers["content-disposition"])).toMatch(/attachment; filename="[\w.-]+\.pdf"/);
    expect(r.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
    expect(r.rawPayload.length).toBeGreaterThan(1000);
  });
  it("a purchase bill has its own route", async () => {
    const r = await get(`/purchase/docs/${billId}/pdf`);
    expect(r.statusCode).toBe(200);
    expect(r.rawPayload.subarray(0, 5).toString()).toBe("%PDF-");
  });
  it("needs a signed-in member of this team", async () => {
    expect((await api.app.inject({ method: "GET", url: `${T()}/sales/docs/${invoiceId}/pdf` })).statusCode).toBe(401);
    const other = await api.newOwner("docpdf2");
    expect((await get(`/sales/docs/${invoiceId}/pdf`, other.token)).statusCode).toBeGreaterThanOrEqual(403);
  });
  it("an unknown document is not found", async () => {
    expect((await get(`/sales/docs/00000000-0000-4000-8000-000000000000/pdf`)).statusCode).toBe(404);
  });
});
