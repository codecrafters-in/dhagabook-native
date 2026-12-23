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
let ravi: string, meena: string, gopal: string;
/** Ravi cuts and Meena stitches; each action carries the PIN of the person whose section it is, unless a test says otherwise. */
const act = async (id: string, what: string, body: object = {}) => { const doing = (await call<ShopFloor>("GET", "/shop-floor")).body.orders.find((x) => x.id === id)?.worker; const p = what === "undo" ? undefined : (await call("GET", `/work-orders/${id}/people`)).body.people.find((x: { name: string }) => x.name === (doing || (["Ravi", "Meena"].includes(x.name) ? x.name : ""))); return raw(id, what, { ...(p ? { employeeId: p.id, pin: PIN[p.name] } : {}), ...body }); };
const PIN: Record<string, string> = { Ravi: "1111", Meena: "2222", Gopal: "3333" };
const raw = (id: string, what: string, body: object) => call("POST", `/work-orders/${id}/${what}`, body);
const lines = () => [{ component: "Cloth", qty: 20, unit: "m", variantId: cloth, step: 1 }, { component: "Thread", qty: 10, unit: "pcs", variantId: thread, step: 2 }];
const steps = () => [{ name: "Cutting", workCenterId: cut, minutes: 60 }, { name: "Stitching", workCenterId: stitch, minutes: 300 }];
const make = async (b: object = {}) => { const r = await call("POST", "/production-plans", { item: "Kurta", qty: 10, godownId: godown, outputVariantId: kurta, lines: lines(), operations: steps(), ...b }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.id as string; };

beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("steps");
  size = (await call("GET", "/masters/sizes")).body[0].id; godown = (await call("GET", "/masters/godowns")).body[0].id;
  const emp = async (name: string, workCenterId: string | null) => { const id = (await call("POST", "/employees", { name, workCenterId })).body.id as string; expect((await call("PUT", `/employees/${id}/pin`, { pin: PIN[name] })).status).toBe(204); return id; };
  cut = (await call("POST", "/work-centers", { name: "Cutting" })).body.id; stitch = (await call("POST", "/work-centers", { name: "Stitching" })).body.id;
  ravi = await emp("Ravi", cut); meena = await emp("Meena", stitch); gopal = await emp("Gopal", cut);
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
  it("cannot be started or finished past its steps", async () => {
    const id = await make();
    for (const status of ["in_progress", "done"]) expect((await call("PATCH", `/production-plans/${id}`, { status })).status).toBe(409);
    expect((await call("POST", "/production-plans", { item: "Kurta", qty: 1, status: "done", operations: steps() })).status).toBe(409);
  });
});

describe("only the right person, by PIN", () => {
  const first = async () => { const id = await make(); return { id, s: (await plan(id)).steps }; };
  it("refuses no PIN, a wrong PIN and someone of another section", async () => {
    const { id, s } = await first();
    expect((await raw(s[0]!.id, "start", {})).status).toBe(400);
    expect((await raw(s[0]!.id, "start", { employeeId: ravi, pin: "9999" })).body.message).toBe("Wrong name or PIN");
    const other = await raw(s[0]!.id, "start", { employeeId: meena, pin: PIN.Meena }); expect(other.status).toBe(400); expect(other.body.message).toMatch(/people of Cutting/);
    expect((await plan(id)).plan.status).toBe("planned"); expect(await lvl(cloth)).toBe(100);
    expect((await raw(s[0]!.id, "start", { employeeId: ravi, pin: PIN.Ravi })).status).toBe(200); expect((await plan(id)).steps[0]).toMatchObject({ worker: "Ravi", workerId: ravi });
  });
  it("only the one doing it finishes it; another takes over after a pause", async () => {
    const { id, s } = await first(), step = s[0]!.id, by = (e: string, n: string) => ({ employeeId: e, pin: PIN[n] });
    await raw(step, "start", by(ravi, "Ravi"));
    expect((await raw(step, "done", by(gopal, "Gopal"))).body.message).toMatch(/Ravi is doing/);
    expect((await raw(step, "start", by(gopal, "Gopal"))).status).toBe(409);
    expect((await raw(step, "pause", by(gopal, "Gopal"))).status).toBe(200); expect((await raw(step, "start", by(gopal, "Gopal"))).status).toBe(200);
    expect((await raw(step, "done", by(gopal, "Gopal"))).status).toBe(200); expect((await plan(id)).steps[0]!.doneBy).toBe("Gopal");
  });
  it("locks a person after five wrong PINs, and a section with nobody takes anyone", async () => {
    const pack = (await call("POST", "/work-centers", { name: "Packing" })).body.id;
    const id = await make({ operations: [{ name: "Packing", workCenterId: pack }] }), step = (await plan(id)).steps[0]!.id;
    expect((await call("GET", `/work-orders/${step}/people`)).body.people).toHaveLength(3);
    for (let i = 0; i < 5; i++) expect((await raw(step, "start", { employeeId: gopal, pin: "0000" })).status).toBe(400);
    expect((await raw(step, "start", { employeeId: gopal, pin: PIN.Gopal })).body.message).toMatch(/Too many wrong PINs/);
    expect((await raw(step, "start", { employeeId: meena, pin: PIN.Meena })).status).toBe(200);
    expect((await call("GET", "/work-centers")).body.find((c: { id: string }) => c.id === cut).staff.map((x: { name: string }) => x.name)).toEqual(["Gopal", "Ravi"]);
  });
});

describe("given to one person, with instructions and files", () => {
  const upload = async () => (await call("POST", "/attachments", { kind: "step", entityId: crypto.randomUUID(), name: "cut-plan.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 x").toString("base64") })).body.id as string;
  it("goes from the bill to the order, stays when the order changes, and can be given to someone else", async () => {
    const file = { id: await upload(), name: "cut-plan.pdf", mime: "application/pdf" };
    const ops = [{ name: "Cutting", workCenterId: cut, employeeId: gopal, instructions: "Leave 2 cm margin", files: [file] }, { name: "Stitching", workCenterId: stitch }];
    const id = await make({ operations: ops, saveBom: true }), d = await plan(id);
    expect(d.steps[0]).toMatchObject({ assigned: "Gopal", assignedId: gopal, instructions: "Leave 2 cm margin", files: [file] });
    const b = (await call<BomRow[]>("GET", "/boms")).body.find((x) => x.id === d.plan.bomId)!; expect(b.operations[0]).toMatchObject({ employeeId: null, instructions: "Leave 2 cm margin", files: [file] }); // a name is for one order only
    const again = (await call("POST", "/production-plans", { item: "Kurta", bomId: b.id, qty: 5, outputVariantId: kurta })).body.id; expect((await plan(again)).steps[0]).toMatchObject({ assigned: "", assignedId: null, files: [file] });
    await call("PATCH", `/production-plans/${id}`, { lines: lines() }); const step = (await plan(id)).steps[0]!; expect(step).toMatchObject({ assigned: "Gopal", instructions: "Leave 2 cm margin", files: [file] });
    expect((await raw(step.id, "start", { employeeId: ravi, pin: PIN.Ravi })).body.message).toBe("This step is for Gopal");
    expect((await call("PATCH", `/work-orders/${step.id}`, { employeeId: ravi, instructions: "Use the new blade" })).status).toBe(200);
    expect((await plan(id)).steps[0]).toMatchObject({ assigned: "Ravi", instructions: "Use the new blade", files: [file] });
    expect((await raw(step.id, "start", { employeeId: ravi, pin: PIN.Ravi })).status).toBe(200);
    expect((await call("PATCH", `/work-orders/${step.id}`, { files: [{ ...file, id: crypto.randomUUID() }] })).status).toBe(400);
  });
  it("says who is here today, from attendance", async () => {
    const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10), of = async (id: string) => (await call("GET", "/shop-floor/people")).body.find((p: { id: string }) => p.id === id).today;
    expect(await of(ravi)).toBe("unknown");
    expect((await call("PUT", "/attendance", { employeeId: ravi, date: day, mark: "P" })).status).toBe(204); expect((await call("PUT", "/attendance", { employeeId: gopal, date: day, mark: "A" })).status).toBe(204);
    expect([await of(ravi), await of(gopal), await of(meena)]).toEqual(["here", "absent", "not_in"]);
  });
  it("workers have their own page: PIN once, only their work, nothing about the customer", async () => {
    const pub = (path: string, body?: unknown) => api.call(body ? "POST" : "GET", `/public/floor/${path}`, { body });
    expect((await pub("not-a-real-key")).status).toBe(404);
    const key = (await call("POST", "/floor-link", {})).body.key as string, page = await pub(key);
    expect(page.body.people.map((p: { name: string }) => p.name)).toEqual(expect.arrayContaining(["Ravi", "Gopal", "Meena"])); expect(Object.keys(page.body.people[0]).sort()).toEqual(["id", "name"]);
    expect((await pub(`${key}/open`, { employeeId: ravi, pin: "0000" })).status).toBe(400);
    const enter = async (employeeId: string, pin: string) => { const r = await pub(`${key}/open`, { employeeId, pin }); expect(r.status).toBe(200); return { employeeId, pass: r.body.pass as string }; };
    const by = await enter(ravi, PIN.Ravi!), meenaBy = await enter(meena, PIN.Meena!), f = { id: await upload(), name: "cut-plan.pdf", mime: "application/pdf" };
    const a = (await plan(await make({ operations: [{ name: "Cutting", workCenterId: cut, employeeId: ravi, files: [f] }, { name: "Stitching", workCenterId: stitch }] }))).steps, g = (await plan(await make({ operations: [{ name: "Cutting", workCenterId: cut, employeeId: gopal }] }))).steps[0]!;
    const work = await pub(`${key}/work`, by), ids = work.body.map((x: { id: string }) => x.id);
    expect(ids).toContain(a[0]!.id); expect(ids).not.toContain(a[1]!.id); expect(ids).not.toContain(g.id);
    for (const k of ["customer", "orderNumber", "planId", "note"]) expect(Object.keys(work.body[0])).not.toContain(k);
    expect((await pub(`${key}/files/${f.id}`, by)).body.name).toBe("cut-plan.pdf"); expect((await pub(`${key}/files/${f.id}`, meenaBy)).status).toBe(400);
    const step = (id: string, what: string, b: object) => pub(`${key}/steps/${id}/${what}`, b);
    expect((await step(g.id, "start", by)).body.message).toBe("This step is for Gopal");
    const before = await lvl(cloth);
    for (const what of ["start", "pause", "start"]) expect((await step(a[0]!.id, what, by)).status).toBe(200);
    expect(await lvl(cloth)).toBe(before - 20);
    expect((await step(a[0]!.id, "done", { ...by, goodQty: 9 })).status).toBe(200);
    expect((await step(a[1]!.id, "start", by)).status).toBe(400);
    const made = await lvl(kurta); expect((await step(a[1]!.id, "start", meenaBy)).status).toBe(200); expect((await step(a[1]!.id, "done", meenaBy)).status).toBe(200); expect(await lvl(kurta)).toBe(made + 9);
    expect((await pub(`${key}/work`, { ...by, employeeId: gopal })).body.message).toBe("Enter your PIN again");
    expect((await pub(`${key}/work`, { ...by, pass: `${Date.now() + 9e9}.${by.pass.split(".")[1]}` })).status).toBe(400);
    // Another company's link does not open this one's work.
    const other = await api.newOwner("floor2"), k2 = (await api.call("POST", `/teams/${other.teamId}/floor-link`, { token: other.token, body: {} })).body.key;
    expect((await api.call("POST", `/public/floor/${k2}/work`, { body: by })).status).toBe(400); expect((await api.call("GET", `/public/floor/${k2}`, {})).body.people).toEqual([]);
    await call("PUT", `/employees/${ravi}/pin`, { pin: "1111" }); expect((await pub(`${key}/work`, by)).body.message).toBe("Enter your PIN again");
    await call("POST", "/floor-link", {}); expect((await pub(key)).status).toBe(404);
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
