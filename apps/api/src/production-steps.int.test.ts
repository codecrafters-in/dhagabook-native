import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BomRow, PlanDetail, PlanRow, ShopFloor, StockLevelPage } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

/** Production with and without a bill of materials, step by step on the shop floor, and what it does to stock. */
let api: TestApi, o: Awaited<ReturnType<TestApi["newOwner"]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = <R = any>(m: string, p: string, body?: unknown) => api.call<R>(m, `/teams/${o.teamId}${p}`, { token: o.token, body });
let godown: string, size: string, cloth: string, thread: string, kurta: string, cut: string, stitch: string, n = 0;
const lvl = async (v: string) => (await call<StockLevelPage>("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === v)?.qty ?? 0;
const mk = async (name: string) => (await call("POST", "/products", { designNo: `${name}-${++n}`, name, sizeIds: [size] })).body.variants[0].id as string;
const plan = async (id: string) => (await call<PlanDetail>("GET", `/production-plans/${id}`)).body;
const act = (id: string, what: string, body: object = {}) => call("POST", `/work-orders/${id}/${what}`, body);
const lines = () => [{ component: "Cloth", qty: 20, unit: "m", variantId: cloth, step: 1 }, { component: "Thread", qty: 10, unit: "pcs", variantId: thread, step: 2 }];
const steps = () => [{ name: "Cutting", workCenterId: cut, minutes: 60 }, { name: "Stitching", workCenterId: stitch, minutes: 300 }];
const make = async (b: object = {}) => { const r = await call("POST", "/production-plans", { item: "Kurta", qty: 10, godownId: godown, outputVariantId: kurta, lines: lines(), operations: steps(), ...b }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.id as string; };

beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("steps");
  size = (await call("GET", "/masters/sizes")).body[0].id; godown = (await call("GET", "/masters/godowns")).body[0].id;
  cut = (await call("POST", "/work-centers", { name: "Cutting" })).body.id; stitch = (await call("POST", "/work-centers", { name: "Stitching" })).body.id;
});
beforeEach(async () => {
  cloth = await mk("Cloth"); thread = await mk("Thread"); kurta = await mk("Kurta");
  expect((await call("POST", "/stock/adjust", { godownId: godown, note: "open", lines: [{ variantId: cloth, qty: 100 }, { variantId: thread, qty: 50 }] })).status).toBeLessThan(300);
});
afterAll(async () => { await api.app.close(); });

describe("production without a bill of materials", () => {
  it("takes its own materials and steps, and stock follows the steps", async () => {
    const id = await make(), d = await plan(id);
    expect(d.plan.bomId).toBeNull(); expect(d.components.map((c) => [c.name, c.need])).toEqual([["Cloth", 20], ["Thread", 10]]);
    expect(d.steps.map((x) => [x.name, x.status, x.minutes, x.inQty])).toEqual([["Cutting", "ready", 60, 10], ["Stitching", "waiting", 300, 10]]);
    expect(d.steps[0]!.uses).toEqual([{ name: "Cloth", unit: "m", qty: 20 }]);
    expect((await act(d.steps[1]!.id, "start")).status).toBe(409);
    expect((await act(d.steps[0]!.id, "start")).status).toBe(200);
    expect([await lvl(cloth), await lvl(thread), await lvl(kurta)]).toEqual([80, 40, 0]);
    expect((await act(d.steps[0]!.id, "pause")).status).toBe(200);
    expect((await plan(id)).steps[0]!.runningSince).toBeNull(); expect((await call<PlanRow[]>("GET", "/production-plans")).body.find((p) => p.id === id)!.step).toBe("Cutting, paused");
    expect((await act(d.steps[0]!.id, "start")).status).toBe(200); expect((await plan(id)).steps[0]!.runningSince).not.toBeNull();
    expect((await act(d.steps[0]!.id, "done", { goodQty: 11 })).status).toBe(400);
    expect((await act(d.steps[0]!.id, "done", { goodQty: 9, note: "torn" })).status).toBe(200);
    let s = (await plan(id)).steps; expect(s[0]).toMatchObject({ doneQty: 9, rejectQty: 1, note: "torn" }); expect(s[1]).toMatchObject({ status: "ready", inQty: 9 });
    expect((await act(s[0]!.id, "undo")).status).toBe(200);
    s = (await plan(id)).steps; expect(s.map((x) => [x.status, x.inQty, x.rejectQty])).toEqual([["ready", 10, 0], ["waiting", 10, 0]]);
    await act(s[0]!.id, "done", { goodQty: 9 }); await act(s[1]!.id, "start");
    expect((await act(s[0]!.id, "undo")).status).toBe(409);
    expect((await act(s[1]!.id, "done", { goodQty: 8 })).status).toBe(200);
    const end = await plan(id); expect(end.plan).toMatchObject({ status: "done", madeQty: 8 });
    expect([await lvl(cloth), await lvl(thread), await lvl(kurta)]).toEqual([80, 40, 8]);
    expect((await call("PATCH", `/production-plans/${id}`, { status: "planned" })).status).toBe(200);
    expect((await plan(id)).plan.madeQty).toBeNull(); expect((await plan(id)).steps.map((x) => x.status)).toEqual(["ready", "waiting"]);
    expect([await lvl(cloth), await lvl(thread), await lvl(kurta)]).toEqual([100, 50, 0]);
  });
  it("can keep what was typed as the bill of materials for next time", async () => {
    const id = await make({ saveBom: true }), d = await plan(id);
    const b = (await call<BomRow[]>("GET", "/boms")).body.find((x) => x.id === d.plan.bomId)!;
    expect(b).toMatchObject({ outputQty: 10, outputVariantId: kurta, makeBy: "inhouse" }); expect(b.operations).toHaveLength(2);
    const next = await plan((await call("POST", "/production-plans", { item: "Kurta", bomId: b.id, qty: 5, outputVariantId: kurta })).body.id);
    expect(next.components.map((c) => c.need)).toEqual([10, 5]); expect(next.steps.map((x) => x.minutes)).toEqual([30, 150]);
    // The bill changes later: the order keeps its own copy.
    expect((await call("PATCH", `/boms/${b.id}`, { lines: [{ component: "Cloth", qty: 99, variantId: cloth }], operations: [] })).status).toBe(200);
    const same = await plan(next.plan.id); expect(same.components.map((c) => c.need)).toEqual([10, 5]); expect(same.steps).toHaveLength(2);
  });
  it("works with no steps and with nothing listed, and finishes with fewer than ordered", async () => {
    const a = await make({ operations: [] });
    expect((await call("PATCH", `/production-plans/${a}`, { status: "done", madeQty: 12 })).status).toBe(400);
    expect((await call("PATCH", `/production-plans/${a}`, { status: "done", madeQty: 7 })).status).toBe(200);
    expect([await lvl(cloth), await lvl(kurta)]).toEqual([80, 7]);
    const b = await make({ lines: undefined, operations: undefined });
    expect((await call("PATCH", `/production-plans/${b}`, { status: "done" })).status).toBe(200); expect(await lvl(kurta)).toBe(17);
  });
});

describe("changing an order", () => {
  it("only while planned; a new quantity scales what it needs", async () => {
    const id = await make();
    expect((await call("PATCH", `/production-plans/${id}`, { qty: 20 })).status).toBe(200);
    let d = await plan(id); expect(d.components.map((c) => c.need)).toEqual([40, 20]); expect(d.steps[0]!.minutes).toBe(120);
    expect((await call("PATCH", `/production-plans/${id}`, { lines: [{ component: "Cloth", qty: 200, unit: "m", variantId: cloth }] })).status).toBe(200);
    d = await plan(id); expect(d.components).toHaveLength(1); expect(d.steps.map((x) => [x.name, x.minutes])).toEqual([["Cutting", 120], ["Stitching", 600]]); expect(d.steps[0]!.short).toEqual(["Cloth"]);
    await call("PATCH", `/production-plans/${id}`, { operations: [{ name: "Dyeing" }], lines: lines() });
    d = await plan(id); expect(d.steps.map((x) => x.name)).toEqual(["Dyeing"]);
    await act(d.steps[0]!.id, "start");
    expect((await call("PATCH", `/production-plans/${id}`, { lines: lines() })).status).toBe(409);
  });
  it("finished in one go after a step with rejects: only the good pieces come in", async () => {
    const id = await make(), d = await plan(id);
    await act(d.steps[0]!.id, "done", { goodQty: 6 });
    expect((await call("PATCH", `/production-plans/${id}`, { status: "done" })).status).toBe(200);
    expect((await plan(id)).plan.madeQty).toBe(6); expect(await lvl(kurta)).toBe(6);
  });
});

describe("shop floor and buying", () => {
  it("shows the steps of every section, and cancelled orders leave it", async () => {
    const id = await make();
    const sf = async () => (await call<ShopFloor>("GET", "/shop-floor")).body.orders.filter((x) => x.planId === id);
    expect((await sf()).map((x) => x.workCenter)).toEqual(["Cutting", "Stitching"]);
    await act((await sf())[0]!.id, "start");
    expect((await call("POST", `/production-plans/${id}/cancel`, { reason: "not needed" })).status).toBe(200);
    expect(await sf()).toEqual([]); expect(await lvl(cloth)).toBe(100);
  });
  it("makes one draft purchase order for the short material", async () => {
    const vendor = (await call("POST", "/parties", { name: "Mills", kinds: ["vendor"], phone: "9100000099" })).body.id;
    const order = (v: string) => make({ lines: [{ component: "Cloth", qty: 130, unit: "m", variantId: v }] });
    expect((await call("POST", `/production-plans/${await order(cloth)}/buy`, {})).status).toBe(409); // no vendor yet
    const bought = (await call("POST", "/products", { designNo: `V-${++n}`, name: "Mill cloth", vendorId: vendor, sizeIds: [size] })).body.variants[0].id as string;
    const id = await order(bought);
    const r = await call("POST", `/production-plans/${id}/buy`, {}); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(r.body.purchaseOrders).toHaveLength(1);
    expect((await plan(id)).purchaseOrders).toHaveLength(1);
    expect((await call("POST", `/production-plans/${id}/buy`, {})).status).toBe(409);
  });
});
