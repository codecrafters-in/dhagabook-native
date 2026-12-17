import { afterAll, beforeAll, expect, it } from "vitest";
import type { SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let godown: string, v: string, party: string;
beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("vnote");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  v = (await call("POST", "/products", { designNo: "VN-1", name: "Cloth", hsn: "5208", sizeIds: [sizes[0]!.id] })).body.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100 }] });
  party = (await call("POST", "/parties", { name: "VN Buyer", kinds: ["customer"], phone: "9500000601" })).body.id;
});
afterAll(async () => { await api.app.close(); });

it("a rate-difference credit note lowers the invoice, moves no goods and keeps returns possible", async () => {
  const inv = (await call<SalesDoc>("POST", "/sales/invoices", { partyId: party, godownId: godown, lines: [{ variantId: v, qty: 10, rate: 100, taxPct: 5 }] })).body;
  const n = await call<SalesDoc>("POST", `/sales/docs/${inv.id}/value-note`, { type: "rate_difference", amount: 100, reason: "Rate was Rs 90" });
  expect(n.status).toBe(201);
  expect(n.body).toMatchObject({ kind: "credit_note", subtotal: 100, tax: 5, total: 105 });
  expect((await call("POST", `/sales/docs/${inv.id}/value-note`, { type: "discount", amount: 5000, reason: "too much" })).status).toBe(400);
  const ret = await call("POST", `/sales/docs/${inv.id}/credit-note`, { reason: "returned", godownId: godown, lines: [{ variantId: v, qty: 10 }] });
  expect(ret.status).toBe(201);   // the price note did not use up any returnable quantity
});

it("GST paid to the government reduces the payable on the Ledger and carries forward", async () => {
  await call("POST", "/sales/invoices", { partyId: party, godownId: godown, lines: [{ variantId: v, qty: 10, rate: 100, taxPct: 5 }] });
  const before = (await call<{ gst: number }>("GET", "/reports/ledger-totals?book=gst")).body.gst;
  expect(before).toBeGreaterThan(0);
  const add = await call("POST", "/gst-payments", { date: "2026-12-01", amount: before, challan: "CIN123" });
  expect(add.status).toBe(201);
  expect((await call<{ gst: number }>("GET", "/reports/ledger-totals?book=gst")).body.gst).toBe(0);
  const g = (await call<{ rows: { vals: number[] }[] }>("GET", "/reports/ledger-group?group=gst&book=gst")).body;
  expect(g.rows[0]!.vals.at(-1)).toBe(0);
  expect((await call("DELETE", `/gst-payments/${add.body[0].id}`)).status).toBe(200);
});

it("a purchase bill moves the product cost to the weighted average of stock and purchase", async () => {
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  const pr = (await call("POST", "/products", { designNo: "WA-1", name: "WA", hsn: "5208", cost: 60, sizeIds: [sizes[0]!.id] })).body;
  const vid = pr.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: vid, qty: 100 }] });
  const vendor = (await call("POST", "/parties", { name: "WA Vendor", kinds: ["vendor"], phone: "9500000699" })).body.id;
  const bill = await call("POST", "/purchase/bills", { partyId: vendor, godownId: godown, vendorBillNo: "WA-1", lines: [{ variantId: vid, qty: 100, rate: 40, taxPct: 0 }] });
  expect(bill.status).toBe(201);
  expect((await call("GET", `/products/${pr.id}`)).body.cost).toBe(50);
});

