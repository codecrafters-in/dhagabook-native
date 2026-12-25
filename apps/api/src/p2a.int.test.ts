import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlanRow, SalesDoc, StockLevelPage } from "@dhagabook/shared";
import { Db } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
const call = <R = any>(method: string, path: string, body?: unknown, t: { token: string } = o) => api.call<R>(method, `${T()}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const todayIst = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
let godown: string, fabric: string, kurta: string;
const level = async (variant: string) => (await call<StockLevelPage>("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === variant)?.qty ?? 0;
const plan = async (id: string) => (await call<PlanRow[]>("GET", "/production-plans")).body.find((p) => p.id === id)!;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("p2a");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string) => (await call("POST", "/products", { designNo, name: `Item ${designNo}`, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  fabric = await mk("P2-FAB"); kurta = await mk("P2-KUR");
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: fabric, qty: 100 }] });
});
afterAll(async () => { await api.app.close(); });

describe("production plan: starting it takes the material out of stock once", () => {
  let bom: string;
  it("In progress takes the raw material out; repeating it or editing a note does not take it again", async () => {
    bom = (await call("POST", "/boms", { name: "P2 batch", outputQty: 10, unit: "pcs", outputVariantId: kurta, lines: [{ component: "Fabric", qty: 25, unit: "m", rate: 200, variantId: fabric }] })).body.id;
    const pl = (await call("POST", "/production-plans", { item: "Kurta", bomId: bom, qty: 20 })).body.id;
    expect(await level(fabric)).toBe(100);
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "in_progress" })).status).toBeLessThan(300);
    expect(await level(fabric)).toBe(50);
    expect(await level(kurta)).toBe(0);
    await call("PATCH", `/production-plans/${pl}`, { status: "in_progress" });
    await call("PATCH", `/production-plans/${pl}`, { note: "half cut" });
    expect(await level(fabric)).toBe(50);
    // quantity cannot change quietly while material is out
    expect((await call("PATCH", `/production-plans/${pl}`, { qty: 40 })).status).toBe(409);
    // Done only adds the finished goods: no second deduction
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "done" })).status).toBeLessThan(300);
    expect(await level(fabric)).toBe(50);
    expect(await level(kurta)).toBe(20);
    expect((await plan(pl)).stockPosted).toBe(true);
    // reopen to In progress: goods leave, material stays out
    await call("PATCH", `/production-plans/${pl}`, { status: "in_progress" });
    expect(await level(fabric)).toBe(50); expect(await level(kurta)).toBe(0);
    // back to Planned: material returns
    await call("PATCH", `/production-plans/${pl}`, { status: "planned" });
    expect(await level(fabric)).toBe(100);
    // start, then cancel: material returns once
    await call("PATCH", `/production-plans/${pl}`, { status: "in_progress" });
    expect(await level(fabric)).toBe(50);
    expect((await call("POST", `/production-plans/${pl}/cancel`, { reason: "Order dropped" })).status).toBe(200);
    expect(await level(fabric)).toBe(100);
  });
  it("deleting a plan that is in progress returns its material; a plan made In progress starts with the material out; going straight to Done still deducts once", async () => {
    const a = (await call("POST", "/production-plans", { item: "Kurta", bomId: bom, qty: 10, status: "in_progress" })).body.id;
    expect(await level(fabric)).toBe(75);
    expect((await call("DELETE", `/production-plans/${a}?reason=Mistake`)).status).toBe(204);
    expect(await level(fabric)).toBe(100);
    const b = (await call("POST", "/production-plans", { item: "Kurta", bomId: bom, qty: 10 })).body.id;
    await call("PATCH", `/production-plans/${b}`, { status: "done" });
    expect(await level(fabric)).toBe(75); expect(await level(kurta)).toBe(10);
    await call("PATCH", `/production-plans/${b}`, { status: "done" });
    expect(await level(fabric)).toBe(75);
    await call("PATCH", `/production-plans/${b}`, { status: "planned" });
    expect(await level(fabric)).toBe(100); expect(await level(kurta)).toBe(0);
  });
  it("starting a plan when material is short is refused and leaves the plan Planned", async () => {
    const big = (await call("POST", "/production-plans", { item: "Kurta big", bomId: bom, qty: 100 })).body.id; // needs 250 m, have 100
    expect((await call("PATCH", `/production-plans/${big}`, { status: "in_progress" })).status).toBe(400);
    expect(await level(fabric)).toBe(100);
    expect((await plan(big)).status).toBe("planned");
  });
});

describe("CGST and SGST are equal on every line", () => {
  it("a 12% line of 2350.43 gives 141.03 + 141.03, and the document totals match the lines", async () => {
    await call("PUT", "/company", { legalName: "P2 Traders", gstin: "", state: "Gujarat" });
    const st = (await call("POST", "/parties", { name: "P2 Local", kinds: ["customer"], phone: "9100000051", stateCode: "24" })).body.id;
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: kurta, qty: 100 }] });
    const made = await call<SalesDoc>("POST", "/sales/invoices", { partyId: st, godownId: godown, lines: [{ variantId: kurta, qty: 1, rate: 2350.43, taxPct: 12 }, { variantId: fabric, qty: 1, rate: 100.01, taxPct: 5 }] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const d = made.body;
    const full = (await call<SalesDoc>("GET", `/sales/docs/${d.id}`)).body;
    expect(full.cgst).toBe(full.sgst);
    expect(full.cgst * 2).toBeCloseTo(full.tax, 2);
    expect(full.lines[0]!.tax).toBe(282.06);
  });
});

describe("dates and months in report links", () => {
  it("a reversed range or a bad month answers 400 with a plain message", async () => {
    const pl = await call("GET", "/reports/profit-loss?from=2026-12-31&to=2026-12-01");
    expect(pl.status).toBe(400); expect(JSON.stringify(pl.body)).toMatch(/From must be before To/);
    const g = await call("GET", "/reports/gstr1?month=2026-13");
    expect(g.status).toBe(400); expect(JSON.stringify(g.body)).toMatch(/Pick a month like 2026-12/);
    expect((await call("GET", "/reports/gstr1?month=abc")).status).toBe(400);
    expect((await call("GET", "/reports/profit-loss?from=2026-12-01&to=2026-12-31")).status).toBe(200);
  });
});

describe("agents", () => {
  it("nobody is their own agent, and agents cannot form a loop", async () => {
    const a = (await call("POST", "/parties", { name: "P2 Agent A", kinds: ["agent", "customer"], phone: "9100000052" })).body.id;
    const b = (await call("POST", "/parties", { name: "P2 Agent B", kinds: ["agent", "customer"], phone: "9100000053" })).body.id;
    expect((await call("PATCH", `/parties/${a}`, { agentId: a })).status).toBe(400);
    expect((await call("PATCH", `/parties/${a}`, { agentId: b })).status).toBe(200);
    const loop = await call("PATCH", `/parties/${b}`, { agentId: a });
    expect(loop.status).toBe(400); expect(JSON.stringify(loop.body)).toMatch(/loop/);
  });
});

describe("company details", () => {
  it("the business name is required and the bank account number is 9 to 18 digits", async () => {
    expect((await call("PUT", "/company", { legalName: "", gstin: "" })).status).toBe(400);
    expect((await call("PUT", "/company", { legalName: "P2 Traders", bankAccount: "abc" })).status).toBe(400);
    expect((await call("PUT", "/company", { legalName: "P2 Traders", bankAccount: "12345" })).status).toBe(400);
    expect((await call("PUT", "/company", { legalName: "P2 Traders", bankAccount: "123456789012" })).status).toBe(200);
  });
});

describe("accounts and requests", () => {
  it("an account is made with its last four digits and note in one call", async () => {
    const r = await call<{ name: string; last4: string; note: string }[]>("POST", "/accounts", { name: "P2 SBI", kind: "bank", book: "gst", openingAmount: 0, last4: "4321", note: "Counter" });
    expect(r.status).toBeLessThan(300);
    expect((await call<{ name: string; last4: string; note: string }[]>("GET", "/accounts/balances")).body.find((a) => a.name === "P2 SBI")).toMatchObject({ last4: "4321", note: "Counter" });
  });
  it("a JSON content type with no body works on action routes (a client that always sends the header)", async () => {
    const e = (await call("POST", "/expenses", { accountId: (await call<{ id: string; kind: string }[]>("GET", "/accounts")).body.find((a) => a.kind === "bank")!.id, category: "Tea", amount: 10, note: "x" }));
    expect(e.status).toBeLessThan(300);
    const list = (await call<{ id: string }[] | { items: { id: string }[] }>("GET", "/expenses")).body;
    const id = (Array.isArray(list) ? list : list.items)[0]!.id;
    const res = await api.app.inject({ method: "DELETE", url: `${T()}/expenses/${id}`, headers: { authorization: `Bearer ${o.token}`, "content-type": "application/json" } });
    expect(res.statusCode).toBeLessThan(300);
    const bad = await api.app.inject({ method: "POST", url: `${T()}/parties`, headers: { authorization: `Bearer ${o.token}`, "content-type": "application/json" }, payload: "{nope" });
    expect(bad.statusCode).toBe(400);
  });
});

describe("attendance", () => {
  it("the owner, who has no employee record, gets a plain answer from /me endpoints, not a 404", async () => {
    const d = await call("GET", "/me/attendance");
    expect(d.status).toBe(200); expect(d.body).toEqual({ linked: false });
    const l = await call("GET", "/me/leave-requests");
    expect(l.status).toBe(200); expect(l.body).toEqual([]);
  });
  it("Mark today leaves out a person whose month is already paid, like marking one day does", async () => {
    const e1 = (await call("POST", "/employees", { name: "P2 Paid", phone: "9100000060", basic: 9000, joinedOn: `${month}-01` })).body.id as string;
    const e2 = (await call("POST", "/employees", { name: "P2 Open", phone: "9100000061", basic: 9000, joinedOn: `${month}-01` })).body.id as string;
    // A month can only be paid once it is over, so a paid entry for the current month is planted directly.
    const db = api.app.get(Db);
    await db.scoped({ "app.team_id": o.teamId }, () => db.q("INSERT INTO payroll_entries (team_id, employee_id, month, basic, days_paid, net_pay, paid_on) VALUES ($1, $2, $3, 9000, 1, 300, current_date)", [o.teamId, e1, month]));
    expect((await call("PUT", "/attendance", { employeeId: e1, date: todayIst, mark: "P" })).status).toBe(409);
    expect((await call("POST", "/attendance/mark-today")).body).toEqual({ marked: 1 });
    const grid = (await call<{ employees: { id: string; marks: Record<string, string> }[] }>("GET", `/attendance?month=${month}`)).body;
    const day = String(Number(todayIst.slice(8)));
    expect(grid.employees.find((x) => x.id === e1)!.marks[day]).toBeUndefined();
    expect(grid.employees.find((x) => x.id === e2)!.marks[day]).toBe("P");
  });
});

describe("shop attendance link limits", () => {
  const selfie = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
  it("a person can punch only so many times a day through the link, and the punch records where it came from", async () => {
    const id = (await call("POST", "/employees", { name: "P2 Linker", phone: "9100000070", basic: 9000, joinedOn: `${month}-01` })).body.id as string;
    await call("PUT", `/employees/${id}/pin`, { pin: "4821" });
    const key = (await call("POST", "/punch-link", {})).body.key as string;
    const go = (kind: string) => api.app.inject({ method: "POST", url: `/public/punch/${key}`, headers: { "content-type": "application/json", "user-agent": "P2-Phone/1.0" }, payload: { employeeId: id, pin: "4821", kind, photo: selfie } });
    expect((await go("in")).statusCode).toBe(200);
    expect((await go("break_start")).statusCode).toBe(200);
    expect((await go("break_end")).statusCode).toBe(200);
    const second = await go("break_start"); // one break a day
    expect(second.statusCode).toBe(409); expect(second.body).toMatch(/already taken your break/);
    const photos = async () => (await call<{ photoId: string | null }[]>("GET", `/employees/${id}/punch-photos?day=${todayIst}`)).body.length;
    expect(await photos()).toBe(3);
    // 17 more link punches today make 20: the next one is refused, although punching out would otherwise be fine
    const db = api.app.get(Db);
    await db.scoped({ "app.team_id": o.teamId }, () => db.q("INSERT INTO attendance_events (team_id, employee_id, day, kind, source) SELECT $1, $2, $3::date, 'break_end', 'link' FROM generate_series(1, 17)", [o.teamId, id, todayIst]));
    const over = await go("out");
    expect(over.statusCode).toBe(409); expect(over.body).toMatch(/Too many punches/);
  });
});
