import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { BomRow, Itc04Row, JobWorkRow, PlanDetail, ShopFloor, StockLevelPage } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

/** Steps of a production order that an outside party does: cutting here, dyeing outside, stitching here. */
let api: TestApi, o: Awaited<ReturnType<TestApi["newOwner"]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = <R = any>(m: string, p: string, body?: unknown) => api.call<R>(m, `/teams/${o.teamId}${p}`, { token: o.token, body });
let godown: string, size: string, cloth: string, dye: string, kurta: string, ravi: string, rang: string, shyam: string, buyer: string, n = 0;
const lvl = async (v: string) => (await call<StockLevelPage>("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === v)?.qty ?? 0;
let last = "";
const mk = async (name: string, cost = 0) => { const p = (await call("POST", "/products", { designNo: `${name}-${++n}`, name, sizeIds: [size], cost, hsn: "5208" })).body; last = p.id; return p.variants[0].id as string; };
const plan = async (id: string) => (await call<PlanDetail>("GET", `/production-plans/${id}`)).body;
const jobs = async () => (await call<JobWorkRow[]>("GET", "/job-works")).body, job = async (id: string) => (await jobs()).find((j) => j.id === id)!;
const cost = async () => (await call("GET", `/products/${last}`)).body.cost as number;
const owed = async (id: string) => (await call("GET", `/parties/${id}/ledger?book=gst`)).body.closing as number;
const lines = () => [{ component: "Cloth", qty: 20, unit: "m", variantId: cloth, step: 1 }, { component: "Dye", qty: 10, unit: "kg", variantId: dye, step: 2 }];
const steps = () => [{ name: "Cutting" }, { name: "Dyeing", outside: true, jobPartyId: rang, jobRate: 8 }, { name: "Stitching" }];
const make = async (b: object = {}) => { const r = await call("POST", "/production-plans", { item: "Kurta", qty: 10, godownId: godown, outputVariantId: kurta, lines: lines(), operations: steps(), ...b }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.id as string; };
const act = (id: string, what: string, b: object = {}) => call("POST", `/work-orders/${id}/${what}`, { employeeId: ravi, pin: "1111", ...b });
const send = (id: string, b: object = {}) => call("POST", `/work-orders/${id}/send`, { partyId: rang, ...b });
const back = (id: string, b: object) => call("POST", `/job-works/${id}/receive`, b);
const undo = (id: string) => call("POST", `/work-orders/${id}/undo`, {});
/** Made up to the outside step: cutting is done, 9 of 10 good. */
const cut = async () => { const id = await make(), s = (await plan(id)).steps; await act(s[0]!.id, "start"); expect((await act(s[0]!.id, "done", { goodQty: 9 })).status).toBe(200); return { id, s: (await plan(id)).steps }; };

beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("outside");
  size = (await call("GET", "/masters/sizes")).body[0].id; godown = (await call("GET", "/masters/godowns")).body[0].id;
  ravi = (await call("POST", "/employees", { name: "Ravi" })).body.id; expect((await call("PUT", `/employees/${ravi}/pin`, { pin: "1111" })).status).toBe(204);
  const party = async (name: string, kind: string, phone: string) => (await call("POST", "/parties", { name, kinds: [kind], phone })).body.id as string;
  rang = await party("Rang Dyeing", "vendor", "9100000001"); shyam = await party("Shyam Dyeing", "vendor", "9100000002"); buyer = await party("Buyer", "customer", "9100000003");
});
beforeEach(async () => {
  cloth = await mk("Cloth", 50); dye = await mk("Dye", 4); kurta = await mk("Kurta");
  expect((await call("POST", "/stock/adjust", { godownId: godown, note: "open", lines: [{ variantId: cloth, qty: 100 }, { variantId: dye, qty: 50 }] })).status).toBeLessThan(300);
});
afterAll(async () => { await api.app.close(); });

describe("a step done outside", () => {
  it("waits for the step before, goes out with a challan, comes back in lots and opens the next step", async () => {
    const first = await make(), f = (await plan(first)).steps;
    expect(f[1]).toMatchObject({ outside: true, jobParty: "Rang Dyeing", jobRate: 8, status: "waiting", jobs: [] });
    expect((await send(f[1]!.id)).status).toBe(409); expect((await send(f[0]!.id)).body.message).toMatch(/done here/);
    const { id, s } = await cut(), step = s[1]!;
    expect(step).toMatchObject({ status: "ready", inQty: 9 }); expect((await plan(id)).plan.step).toBe("Dyeing, to be sent");
    expect((await act(step.id, "start")).body.message).toMatch(/outside party/);
    expect((await send(step.id, { partyId: buyer })).status).toBe(400); expect((await send(step.id, { qty: 9.5 })).status).toBe(400);
    const stock = [await lvl(cloth), await lvl(dye)], r = await send(step.id, { vehicleNo: "gj05ab1234", dueDate: "2027-02-01" }); expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect([await lvl(cloth), await lvl(dye)]).toEqual(stock); // the order took its material at the start; sending takes nothing twice
    const j = await job(r.body.id);
    expect(j).toMatchObject({ partyId: rang, workType: "Dyeing", sentM: 9, materialUnit: "pcs", materialLabel: "Kurta, after Cutting", planId: id, issuedQty: 0, rate: 8, hsn: "5208", vehicleNo: "GJ05AB1234", value: 1000, status: "with_party" });
    expect(j.challanNo).not.toBe(""); expect(j.planNumber).toMatch(/^PP-/); expect(j.extraItems).toEqual([{ item: "Dye", hsn: "5208", qty: 10, unit: "kg", rate: 4 }]);
    let d = await plan(id); expect(d.plan.step).toBe("Dyeing, with Rang Dyeing"); expect(d.steps[1]!.jobs).toMatchObject([{ id: j.id, sent: 9, left: 9, party: "Rang Dyeing", entries: 0 }]);
    expect((await send(step.id)).body.message).toMatch(/already sent/);
    for (const b of [{ receivedM: 10 }, { receivedM: 2.5 }, { receivedM: 1, pieces: 1 }, { receivedM: 1, returnedQty: 1 }]) expect((await back(j.id, b)).status, JSON.stringify(b)).toBe(400);
    expect((await back(j.id, { receivedM: 5, jobCharge: 40, gstPct: 5 })).status).toBe(200);
    d = await plan(id); expect(d.steps.map((x) => x.status)).toEqual(["done", "in_progress", "waiting"]); expect(d.steps[1]!.jobs[0]).toMatchObject({ good: 5, left: 4, charge: 40, entries: 1 });
    expect((await back(j.id, { receivedM: 3, wastageM: 1, jobCharge: 24 })).status).toBe(200);
    d = await plan(id); expect(d.steps[1]).toMatchObject({ status: "done", doneQty: 8, rejectQty: 1, doneBy: "Rang Dyeing" }); expect(d.steps[2]).toMatchObject({ status: "ready", inQty: 8 });
    expect((await job(j.id)).status).toBe("received"); expect((await back(j.id, { receivedM: 1 })).status).toBe(400);
    await act(d.steps[2]!.id, "start"); expect((await undo(step.id)).status).toBe(409); expect((await act(d.steps[2]!.id, "done")).status).toBe(200);
    expect((await plan(id)).plan).toMatchObject({ status: "done", madeQty: 8 }); expect(await lvl(kurta)).toBe(8);
    expect(await cost()).toBe(Math.round(((20 * 50 + 10 * 4 + 64) / 8) * 100) / 100); // material and the job charge
    // The worker's bill can come later: only the charge is added.
    expect((await back(j.id, { jobCharge: 80 })).status).toBe(200); expect(await cost()).toBe(148);
    expect((await undo(step.id)).status).toBe(200); expect(await cost()).toBe(138); expect((await plan(id)).plan.status).toBe("done");
    const itc = (await call<Itc04Row[]>("GET", "/job-works/itc04")).body.find((x) => x.id === j.id)!; expect(itc).toMatchObject({ unit: "pcs", hsn: "5208", sent: 9, received: 8, wastage: 1, balance: 0, charge: 64 });
  });
  it("can be shared between two parties", async () => {
    const { id, s } = await cut(), step = s[1]!.id;
    const a = (await send(step, { qty: 5 })).body.id, b = (await send(step, { partyId: shyam, rate: 9 })).body.id;
    expect((await job(b))).toMatchObject({ sentM: 4, rate: 9, party: "Shyam Dyeing" }); expect((await job(b)).extraItems[0]!.qty).toBe(4.444);
    await back(a, { receivedM: 5 }); expect((await plan(id)).steps[1]!.status).toBe("in_progress");
    await back(b, { receivedM: 4 }); expect((await plan(id)).steps[1]).toMatchObject({ status: "done", doneQty: 9, doneBy: "Rang Dyeing, Shyam Dyeing" });
  });
  it("as the first step it takes the material out of stock and lists it on the challan; as the last it finishes the order", async () => {
    const id = await make({ operations: [{ name: "Stitching", outside: true }], lines: lines().map((l) => ({ ...l, step: null })) }), step = (await plan(id)).steps[0]!;
    expect(step).toMatchObject({ jobPartyId: null, outside: true });
    const j = (await send(step.id)).body.id; expect([await lvl(cloth), await lvl(dye)]).toEqual([80, 40]);
    expect((await job(j)).extraItems.map((x) => [x.item, x.qty, x.rate])).toEqual([["Cloth", 20, 50], ["Dye", 10, 4]]);
    await back(j, { receivedM: 10, jobCharge: 100 }); expect((await plan(id)).plan.status).toBe("done"); expect(await lvl(kurta)).toBe(10); expect(await cost()).toBe(114);
  });
  it("everything rejected ends the order", async () => {
    const { id, s } = await cut(), j = (await send(s[1]!.id)).body.id; await back(j, { wastageM: 9 });
    expect((await plan(id)).plan).toMatchObject({ status: "done", madeQty: 0 }); expect(await lvl(kurta)).toBe(0);
    expect((await undo(s[1]!.id)).status).toBe(200); expect((await plan(id)).plan.status).toBe("in_progress");
  });
});

describe("taking it back", () => {
  it("undo takes off the last delivery with its charge, then the sending", async () => {
    const before = await owed(rang), { id, s } = await cut(), step = s[1]!.id, j = (await send(step)).body.id;
    await back(j, { receivedM: 4, jobCharge: 30 }); await back(j, { receivedM: 5, jobCharge: 50 }); expect((await plan(id)).steps[2]!.status).toBe("ready");
    expect(await owed(rang)).not.toBe(before);
    expect((await undo(step)).status).toBe(200); let d = await plan(id);
    expect(d.steps.map((x) => x.status)).toEqual(["done", "in_progress", "waiting"]); expect(d.steps[1]!.jobs[0]).toMatchObject({ good: 4, left: 5, charge: 30 });
    await undo(step); expect(await owed(rang)).toBe(before); await undo(step);
    d = await plan(id); expect(d.steps[1]).toMatchObject({ status: "ready", jobs: [] }); expect((await job(j)).status).toBe("cancelled");
    expect((await undo(step)).status).toBe(409); expect((await send(step)).status).toBe(201);
  });
  it("cancelling or deleting the job work opens the step again", async () => {
    const id = await make({ operations: [{ name: "Stitching", outside: true }] }), step = (await plan(id)).steps[0]!.id, j = (await send(step)).body.id; await back(j, { receivedM: 10 }); expect(await lvl(kurta)).toBe(10);
    expect((await call("POST", `/job-works/${j}/cancel`, { reason: "wrong party" })).status).toBe(200);
    expect(await lvl(kurta)).toBe(0); expect((await plan(id)).steps[0]!.status).toBe("ready"); expect((await plan(id)).plan.status).toBe("in_progress");
    const k = (await send(step)).body.id; expect((await call("DELETE", `/job-works/${k}?reason=mistake`)).status).toBe(204); expect((await plan(id)).steps[0]!.status).toBe("ready");
    expect((await call("PATCH", `/production-plans/${id}`, { status: "planned" })).status).toBe(200); expect(await lvl(cloth)).toBe(100);
  });
  it("an order with goods outside is not cancelled, deleted or sent back; its job keeps party and quantity", async () => {
    const { id, s } = await cut(), j = (await send(s[1]!.id)).body.id;
    const no = await call("POST", `/production-plans/${id}/cancel`, { reason: "not needed" }); expect(no.status).toBe(409); expect(no.body.message).toMatch(/with Rang Dyeing for Dyeing/);
    expect((await call("DELETE", `/production-plans/${id}?reason=mistake`)).status).toBe(409); expect((await call("PATCH", `/production-plans/${id}`, { status: "planned" })).status).toBe(409);
    expect((await call("PATCH", `/job-works/${j}`, { partyId: shyam })).status).toBe(409); expect((await call("PATCH", `/job-works/${j}`, { partyId: rang, sentM: 9, receivedM: 0, note: "Navy blue" })).status).toBe(200);
    await back(j, { receivedM: 9, jobCharge: 72 }); const owes = await owed(rang);
    expect((await call("PATCH", `/production-plans/${id}`, { status: "planned" })).body.message).toMatch(/was done by Rang Dyeing/);
    expect((await call("POST", `/production-plans/${id}/cancel`, { reason: "not needed" })).status).toBe(200); expect(await owed(rang)).toBe(owes); // the work was done, so it is still owed
    expect((await call("DELETE", `/production-plans/${id}?reason=mistake`)).status).toBe(204); expect(await job(j)).toMatchObject({ status: "received", planNumber: "" });
  });
});

describe("planning it", () => {
  it("a step can move outside, or back, until it has started; workers do not see it", async () => {
    const id = await make(), s = (await plan(id)).steps;
    expect((await call("PATCH", `/work-orders/${s[0]!.id}`, { outside: true, jobPartyId: shyam, jobRate: 3 })).status).toBe(200); expect((await plan(id)).steps[0]).toMatchObject({ outside: true, jobParty: "Shyam Dyeing", jobRate: 3, workCenterId: null });
    expect((await call("PATCH", `/work-orders/${s[0]!.id}`, { instructions: "Light shade" })).status).toBe(200); expect((await plan(id)).steps[0]).toMatchObject({ outside: true, jobPartyId: shyam, instructions: "Light shade" });
    const key = (await call("POST", "/floor-link", {})).body.key, pub = (p: string, body: unknown) => api.call("POST", `/public/floor/${key}/${p}`, { body }), pass = { employeeId: ravi, pass: (await pub("open", { employeeId: ravi, pin: "1111" })).body.pass };
    const seen = async () => (await pub("work", pass)).body.map((x: { id: string }) => x.id); expect(await seen()).not.toContain(s[0]!.id); expect((await pub(`steps/${s[0]!.id}/start`, pass)).status).toBe(400);
    expect((await call<ShopFloor>("GET", "/shop-floor")).body.orders.find((x) => x.id === s[0]!.id)).toMatchObject({ outside: true });
    await send(s[0]!.id); expect((await call("PATCH", `/work-orders/${s[0]!.id}`, { outside: false })).status).toBe(409); await undo(s[0]!.id);
    expect((await call("PATCH", `/work-orders/${s[0]!.id}`, { outside: false })).status).toBe(200); expect((await plan(id)).steps[0]).toMatchObject({ outside: false, jobPartyId: null, jobRate: 0 }); expect(await seen()).toContain(s[0]!.id);
    expect((await make({ operations: [{ name: "X", outside: true, jobPartyId: rang }] }))).toBeTruthy(); expect((await call("POST", "/production-plans", { item: "K", qty: 1, operations: [{ name: "X", outside: true, jobPartyId: buyer }] })).status).toBe(400);
  });
  it("is kept on the bill of materials and when the order is changed", async () => {
    const id = await make({ saveBom: true }), b = (await call<BomRow[]>("GET", "/boms")).body.find((x) => x.outputVariantId === kurta)!;
    expect(b.operations[1]).toMatchObject({ outside: true, jobPartyId: rang, jobParty: "Rang Dyeing", jobRate: 8 });
    const again = (await call("POST", "/production-plans", { item: "Kurta", bomId: b.id, qty: 5, outputVariantId: kurta })).body.id; expect((await plan(again)).steps[1]).toMatchObject({ outside: true, jobParty: "Rang Dyeing", jobRate: 8 });
    expect((await call("PATCH", `/production-plans/${id}`, { lines: lines() })).status).toBe(200); expect((await plan(id)).steps[1]).toMatchObject({ outside: true, jobPartyId: rang, jobRate: 8 });
  });
  it("a product made wholly by job work becomes an order with one outside step", async () => {
    const b = (await call("POST", "/boms", { name: "Kurta", outputQty: 1, outputVariantId: kurta, makeBy: "jobwork", jobPartyId: rang, workType: "Stitching", lines: [{ component: "Cloth", qty: 2, unit: "m", variantId: cloth }] })).body.id;
    const r = await call("POST", "/production-plans", { item: "Kurta", bomId: b, qty: 6, outputVariantId: kurta }); expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect((await plan(r.body.id)).steps).toMatchObject([{ name: "Stitching", outside: true, jobPartyId: rang }]);
  });
});
