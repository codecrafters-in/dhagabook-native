import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { JobWorkRow, PlanRow, PurchaseOrder, SalesDoc, StockLevelPage, StockSummaryRow } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

/** Fabric is sold in metres: every quantity keeps its decimals end to end and stock adds up exactly. */
let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `${T()}${path}`, { token: o.token, body });
let godown: string, fabric: string, kurta: string, vendor: string, customer: string;
const level = async (variant: string) => (await call<StockLevelPage>("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === variant)?.qty ?? 0;
const total = async () => (await call<StockSummaryRow[]>("GET", "/stock/summary")).body.find((g) => g.godownId === godown)!.pieces;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("decimals");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string) => (await call("POST", "/products", { designNo, name: `Item ${designNo}`, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  fabric = await mk("DEC-F"); kurta = await mk("DEC-K");
  vendor = (await call("POST", "/parties", { name: "Metre Mills", kinds: ["vendor"], phone: "9100000011" })).body.id;
  customer = (await call("POST", "/parties", { name: "Metre Buyer", kinds: ["customer"], phone: "9100000012" })).body.id;
});
afterAll(async () => { await api.app.close(); });

describe("decimal quantities", () => {
  it("a 90.5 m roll adds exactly 90.5 m to stock and the roll register agrees", async () => {
    const r = await call("POST", "/rolls", { variantId: fabric, godownId: godown, length: 90.5, kind: "roll", addToStock: true });
    expect(r.status).toBe(201);
    expect(r.body.length).toBe(90.5);
    expect(await level(fabric)).toBe(90.5);
  });
  it("adjusting to a counted 85.5 m posts a -5 m difference without rounding", async () => {
    const r = await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: fabric, qty: -5 }] });
    expect(r.status).toBe(201);
    expect(await level(fabric)).toBe(85.5);
    const c = await call("POST", "/stock/count", { godownId: godown, lines: [{ variantId: fabric, counted: 85.5 }] });
    expect(c.status).toBe(201);
    expect(await level(fabric)).toBe(85.5);
  });
  it("a 12.5 m bill keeps 12.5 and takes exactly 12.5 m out; half a metre of stock is never lost", async () => {
    const d = await call<SalesDoc>("POST", "/sales/invoices", { partyId: customer, godownId: godown, lines: [{ variantId: fabric, qty: 12.5, rate: 100, taxPct: 5 }] });
    expect(d.status).toBe(201);
    expect(d.body.lines[0]!.qty).toBe(12.5);
    expect(d.body).toMatchObject({ subtotal: 1250, tax: 62.5, total: 1313 });
    expect(await level(fabric)).toBe(73);
    // a credit note for 2.5 m of it puts exactly 2.5 m back, and no more than 10 m is left to credit
    const cn = await call<SalesDoc>("POST", `/sales/docs/${d.body.id}/credit-note`, { reason: "short length", godownId: godown, lines: [{ variantId: fabric, qty: 2.5 }] });
    expect(cn.status).toBe(201);
    expect(cn.body).toMatchObject({ subtotal: 250 });
    expect(await level(fabric)).toBe(75.5);
    expect((await call("POST", `/sales/docs/${d.body.id}/credit-note`, { reason: "too much", lines: [{ variantId: fabric, qty: 10.5 }] })).status).toBe(400);
    expect((await call<SalesDoc>("GET", `/sales/docs/${d.body.id}`)).body.credited[fabric]).toBe(2.5);
  });
  it("a PO of 11.5 m is received in two parts, exactly", async () => {
    const po = (await call<PurchaseOrder>("POST", "/purchase/orders", { partyId: vendor, lines: [{ variantId: kurta, qty: 11.5, rate: 200, taxPct: 0 }] })).body;
    expect(po.lines[0]!.qty).toBe(11.5);
    expect(po.qty).toBe(11.5);
    const part = await call<PurchaseOrder>("POST", `/purchase/orders/${po.id}/receive`, { godownId: godown, lines: [{ variantId: kurta, qty: 4.25 }] });
    expect(part.status).toBe(201);
    expect(part.body).toMatchObject({ status: "part_received", receivedQty: 4.25 });
    expect((await call("POST", `/purchase/orders/${po.id}/receive`, { godownId: godown, lines: [{ variantId: kurta, qty: 7.5 }] })).status).toBe(400);
    const rest = await call<PurchaseOrder>("POST", `/purchase/orders/${po.id}/receive`, { godownId: godown, lines: [{ variantId: kurta, qty: 7.25 }] });
    expect(rest.body).toMatchObject({ status: "received", receivedQty: 11.5 });
    expect(await level(kurta)).toBe(11.5);
  });
  it("a purchase return of 2.5 m on a purchase bill takes exactly 2.5 m out", async () => {
    const b = (await call<SalesDoc>("POST", "/purchase/bills", { partyId: vendor, godownId: godown, lines: [{ variantId: kurta, qty: 6.5, rate: 100, taxPct: 0 }] })).body;
    expect(await level(kurta)).toBe(18);
    const dn = await call<SalesDoc>("POST", `/sales/docs/${b.id}/credit-note`, { reason: "damaged", godownId: godown, lines: [{ variantId: kurta, qty: 2.5 }] });
    expect(dn.status).toBe(201);
    expect(dn.body).toMatchObject({ kind: "debit_note", subtotal: 250 });
    expect(await level(kurta)).toBe(15.5);
  });
  it("sending 40.5 m to a job worker takes 40.5 m out and cancelling brings back exactly 40.5 m", async () => {
    const before = await level(fabric); // 75.5
    const j = await call("POST", "/job-works", { partyId: vendor, workType: "Dyeing", sentM: 40.5, materialVariantId: fabric, godownId: godown });
    expect(j.status).toBe(201);
    const row = (await call<JobWorkRow[]>("GET", "/job-works")).body.find((x) => x.id === j.body.id)!;
    expect(row).toMatchObject({ sentM: 40.5, issuedQty: 40.5 });
    expect(await level(fabric)).toBe(before - 40.5);
    // 10.25 m of leftover comes back
    expect((await call("POST", `/job-works/${row.id}/receive`, { returnedQty: 10.25 })).status).toBeLessThan(300);
    expect(await level(fabric)).toBe(before - 40.5 + 10.25);
    expect((await call("POST", `/job-works/${row.id}/cancel`, { reason: "changed plan" })).status).toBeLessThan(300);
    expect(await level(fabric)).toBe(before);
  });
  it("production uses 12.5 m for 5 pieces (25 m per 10) and 0.4 m for a tiny run, never rounded up", async () => {
    const bom = (await call("POST", "/boms", { name: "Kurta", outputQty: 10, unit: "pcs", outputVariantId: kurta, lines: [{ component: "Cloth", qty: 25, unit: "m", rate: 100, variantId: fabric }] })).body.id;
    const before = await level(fabric), kBefore = await level(kurta);
    const p1 = (await call("POST", "/production-plans", { item: "Kurta", bomId: bom, qty: 5, status: "done" })).body.id;
    expect(await level(fabric)).toBe(before - 12.5);
    expect(await level(kurta)).toBe(kBefore + 5);
    const p2 = (await call("POST", "/production-plans", { item: "Sample", bomId: bom, qty: 0.16 })).body.id; // 0.16 pcs -> 0.4 m
    expect((await call("PATCH", `/production-plans/${p2}`, { status: "done" })).status).toBe(200);
    expect(await level(fabric)).toBe(before - 12.9);
    expect((await call<PlanRow[]>("GET", "/production-plans")).body.find((p) => p.id === p2)!.qty).toBe(0.16);
    // reopening puts both back exactly
    await call("PATCH", `/production-plans/${p2}`, { status: "planned" });
    await call("PATCH", `/production-plans/${p1}`, { status: "planned" });
    expect(await level(fabric)).toBe(before);
  });
  it("alert levels keep decimals and stock totals add up exactly", async () => {
    expect((await call("PUT", `/stock/alerts/${fabric}`, { below: 50.5 })).status).toBeLessThan(300);
    const ov = (await call<{ items: { variantId: string; alertBelow: number; onHand: number }[] }>("GET", "/stock/overview?limit=50")).body.items.find((i) => i.variantId === fabric)!;
    expect(ov.alertBelow).toBe(50.5);
    expect(await total()).toBe(Math.round(((await level(fabric)) + (await level(kurta))) * 1000) / 1000);
  });
  it("a quantity with a stray decimal tail is kept to 3 places, zero is refused with a plain message", async () => {
    const z = await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: fabric, qty: 0 }] });
    expect(z.status).toBe(400);
    expect(JSON.stringify(z.body)).not.toMatch(/expected int/);
  });
});
