import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BomRow, EmployeeList, JobWorkRow, LeaveRow, PayrollView, PlanRow, StockLevelPage } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
const call = <R = any>(method: string, path: string, body?: unknown, t: { token: string } = o) => api.call<R>(method, `${T()}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let godown: string, fabric: string, kurta: string, vendor: string, customer: string;
const level = async (variant: string) => (await call<StockLevelPage>("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i) => i.variantId === variant)?.qty ?? 0;
const plan = async (id: string) => (await call<PlanRow[]>("GET", "/production-plans")).body.find((p) => p.id === id)!;
const jw = async (id: string) => (await call<JobWorkRow[]>("GET", "/job-works")).body.find((p) => p.id === id)!;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("prod");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string) => (await call("POST", "/products", { designNo, name: `Item ${designNo}`, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  fabric = await mk("FAB-1"); kurta = await mk("KUR-1");
  vendor = (await call("POST", "/parties", { name: "Sahyog Dyeing", kinds: ["vendor"], phone: "9100000003" })).body.id;
  customer = (await call("POST", "/parties", { name: "Retail Customer", kinds: ["customer"], phone: "9100000004" })).body.id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: fabric, qty: 100 }] });
});
afterAll(async () => { await api.app.close(); });

describe("production plan stock effect", () => {
  let bom: string, pl: string;
  it("a BOM needs at least one component and valid stock links", async () => {
    expect((await call("POST", "/boms", { name: "Empty", outputQty: 1, lines: [] })).status).toBe(400);
    expect((await call("POST", "/boms", { name: "Bad", outputQty: 1, lines: [{ component: "x", qty: 1, variantId: o.userId }] })).status).toBe(400);
    bom = (await call("POST", "/boms", { name: "Kurta batch", outputQty: 10, unit: "pcs", outputVariantId: kurta, lines: [{ component: "Fabric", qty: 25, unit: "m", rate: 200, variantId: fabric }] })).body.id;
    expect((await call<BomRow[]>("GET", "/boms")).body[0]).toMatchObject({ outputVariantId: kurta, cost: 5000 });
  });
  it("marking Done consumes components and adds finished goods; reopening puts it back", async () => {
    pl = (await call("POST", "/production-plans", { item: "Kurta", bomId: bom, qty: 20 })).body.id; // 2 batches: 50 m of fabric, 20 pieces
    expect((await call("POST", "/production-plans", { item: "Bad dates", qty: 1, startDate: "2026-12-10", dueDate: "2026-12-01" })).status).toBe(400);
    expect(await level(fabric)).toBe(100);
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "done" })).status).toBe(200);
    expect(await level(fabric)).toBe(50);
    expect(await level(kurta)).toBe(20);
    expect(await plan(pl)).toMatchObject({ status: "done", stockPosted: true, godownId: godown });
    // marking Done again does nothing more
    await call("PATCH", `/production-plans/${pl}`, { status: "done", note: "again" });
    expect(await level(fabric)).toBe(50);
    // the plan appears in the item's stock ledger
    const led = (await call<{ kind: string; qty: number; note: string }[]>("GET", `/stock/ledger/${kurta}`)).body;
    expect(led[0]).toMatchObject({ kind: "production", qty: 20 });
    expect(led[0]!.note).toContain("PP-0001");
    // stock is posted: quantity cannot change quietly
    expect((await call("PATCH", `/production-plans/${pl}`, { qty: 5 })).status).toBe(409);
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "in_progress" })).status).toBe(200);
    expect(await level(fabric)).toBe(100);
    expect(await level(kurta)).toBe(0);
    expect((await plan(pl)).stockPosted).toBe(false);
  });
  it("refuses Done when raw material is short and leaves stock untouched", async () => {
    const big = (await call("POST", "/production-plans", { item: "Kurta big", bomId: bom, qty: 100 })).body.id; // needs 250 m, have 100
    const r = await call("PATCH", `/production-plans/${big}`, { status: "done" });
    expect(r.status).toBe(400);
    expect(JSON.stringify(r.body)).toMatch(/Not enough stock/);
    expect(await level(fabric)).toBe(100);
    expect((await plan(big)).status).toBe("planned");
  });
  it("cancel needs a reason and reverses; a done plan can be deleted and reverses; the finished goods must still be there", async () => {
    await call("PATCH", `/production-plans/${pl}`, { status: "done" });
    expect(await level(kurta)).toBe(20);
    expect((await call("POST", `/production-plans/${pl}/cancel`, { reason: "x" })).status).toBe(400);
    expect((await call("POST", `/production-plans/${pl}/cancel`, { reason: "Order dropped" })).status).toBe(200);
    expect(await level(fabric)).toBe(100); expect(await level(kurta)).toBe(0);
    expect(await plan(pl)).toMatchObject({ status: "cancelled", cancelReason: "Order dropped", stockPosted: false });
    expect((await call("POST", `/production-plans/${pl}/cancel`, { reason: "again again" })).status).toBe(409);
    // done, sold, then deleting would take goods that are gone
    await call("PATCH", `/production-plans/${pl}`, { status: "done" });
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: kurta, qty: -15 }] });
    const del = await call("DELETE", `/production-plans/${pl}?reason=Mistake`);
    expect(del.status).toBe(400);
    expect(await level(fabric)).toBe(50); // nothing was reversed
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: kurta, qty: 15 }] });
    expect((await call("DELETE", `/production-plans/${pl}`)).status).toBe(400); // a reason is required
    expect((await call("DELETE", `/production-plans/${pl}?reason=Mistake`)).status).toBe(204);
    expect(await level(fabric)).toBe(100); expect(await level(kurta)).toBe(0);
    expect((await call<PlanRow[]>("GET", "/production-plans")).body.find((p) => p.id === pl)).toBeUndefined();
  });
  it("a BOM used by a plan cannot be deleted; an unused one can, with a reason", async () => {
    expect((await call("DELETE", `/boms/${bom}?reason=Cleanup`)).status).toBe(409);
    const spare = (await call("POST", "/boms", { name: "Spare", lines: [{ component: "Thread", qty: 1 }] })).body.id;
    expect((await call("DELETE", `/boms/${spare}`)).status).toBe(400);
    expect((await call("DELETE", `/boms/${spare}?reason=Cleanup`)).status).toBe(204);
  });
});

describe("job work stock effect", () => {
  let id: string;
  it("only a vendor can be the job worker", async () => {
    expect((await call("POST", "/job-works", { partyId: customer, workType: "Dyeing", sentM: 10 })).status).toBe(400);
  });
  it("sending takes the material out of the godown; refused when short", async () => {
    expect((await call("POST", "/job-works", { partyId: vendor, workType: "Dyeing", sentM: 500, materialVariantId: fabric, outputVariantId: kurta })).status).toBe(400);
    expect(await level(fabric)).toBe(100);
    id = (await call("POST", "/job-works", { partyId: vendor, workType: "Stitching", sentM: 60, materialVariantId: fabric, outputVariantId: kurta })).body.id;
    expect(await level(fabric)).toBe(40);
    expect(await jw(id)).toMatchObject({ issuedQty: 60, godownId: godown, status: "with_party" });
  });
  it("edits are checked: received cannot pass 1.2 x sent, and stock-linked quantities cannot change quietly", async () => {
    expect((await call("PATCH", `/job-works/${id}`, { receivedM: 80 })).status).toBe(400);
    expect((await call("PATCH", `/job-works/${id}`, { receivedM: 50 })).status).toBe(409);
    expect((await call("PATCH", `/job-works/${id}`, { sentM: 10 })).status).toBe(409);
    expect((await call("PATCH", `/job-works/${id}`, { note: "rush" })).status).toBe(200);
    const plain = (await call("POST", "/job-works", { partyId: vendor, workType: "Print", sentM: 100 })).body.id;
    expect((await call("PATCH", `/job-works/${plain}`, { receivedM: 130 })).status).toBe(400);
    expect((await call("PATCH", `/job-works/${plain}`, { receivedM: 100 })).status).toBe(200);
    expect((await call("PATCH", `/job-works/${plain}`, { sentM: 50 })).status).toBe(400); // received 100 would be over 1.2 x 50
  });
  it("receiving brings finished pieces in, returns leftover and records wastage and the job charge", async () => {
    expect((await call("POST", `/job-works/${id}/receive`, {})).status).toBe(400);
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 40, wastageM: 2, pieces: 18, returnedQty: 10, jobCharge: 900 })).status).toBe(200);
    expect(await level(kurta)).toBe(18);
    expect(await level(fabric)).toBe(50);
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 1, returnedQty: 60 })).status).toBe(400); // more than was sent
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 100 })).status).toBe(400); // over 1.2 x sent
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 20, pieces: 9, jobCharge: 450.5 })).status).toBe(200);
    expect(await jw(id)).toMatchObject({ receivedM: 60, wastageM: 2, jobCharge: 1350.5, piecesIn: 27, status: "received" });
    expect(await level(kurta)).toBe(27);
  });
  it("cancel with a reason puts everything back; delete after cancel only removes the record", async () => {
    expect((await call("POST", `/job-works/${id}/cancel`, { reason: "no" })).status).toBe(400);
    // finished pieces were sold, so the cancel is refused and nothing changes
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: kurta, qty: -20 }] });
    expect((await call("POST", `/job-works/${id}/cancel`, { reason: "Wrong party" })).status).toBe(400);
    expect(await level(fabric)).toBe(50);
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: kurta, qty: 20 }] });
    expect((await call("POST", `/job-works/${id}/cancel`, { reason: "Wrong party" })).status).toBe(200);
    expect(await level(fabric)).toBe(100); expect(await level(kurta)).toBe(0);
    expect(await jw(id)).toMatchObject({ status: "cancelled", cancelReason: "Wrong party" });
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 1 })).status).toBe(409);
    expect((await call("PATCH", `/job-works/${id}`, { note: "x" })).status).toBe(409);
    expect((await call("DELETE", `/job-works/${id}?reason=Cleanup`)).status).toBe(204);
    expect(await level(fabric)).toBe(100);
    const again = (await call("POST", "/job-works", { partyId: vendor, workType: "Dyeing", sentM: 30, materialVariantId: fabric })).body.id;
    expect(await level(fabric)).toBe(70);
    expect((await call("DELETE", `/job-works/${again}?reason=Entered twice`)).status).toBe(204);
    expect(await level(fabric)).toBe(100);
  });
});

describe("payroll advance and paid leave", () => {
  const month = "2026-09";
  const row = async (name: string) => (await call<PayrollView>("GET", `/payroll?month=${month}`)).body.rows.find((r) => r.name === name)!;
  let low: string, paid: string, acc: string;
  it("an advance bigger than the earned pay stays outstanding after paying", async () => {
    low = (await call("POST", "/employees", { name: "Low Earner", basic: 10000, advance: 9000, joinedOn: "2025-01-01" })).body.id;
    for (let d = 1; d <= 11; d++) await call("PUT", "/attendance", { employeeId: low, date: `${month}-${String(d).padStart(2, "0")}`, mark: "P" });
    expect(await row("Low Earner")).toMatchObject({ daysPaid: 11, earned: 4230.77, advance: 4230.77, netPay: 0 });
    const v = (await call<PayrollView>("GET", `/payroll?month=${month}`)).body;
    expect(v.total).toBe(4230.77); expect(v.basic).toBe(10000);
    await call("POST", "/accounts", { name: "Pay Cash", kind: "cash", book: "gst", openingAmount: 50000 });
    acc = (await call<{ id: string; name: string }[]>("GET", "/accounts")).body.find((a) => a.name === "Pay Cash")!.id;
    expect((await call("POST", "/payroll/pay", { month, accountId: acc, date: `${month}-30`, employeeIds: [low] })).status).toBe(200);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === low)!.advance).toBe(4769.23);
    expect(await row("Low Earner")).toMatchObject({ earned: 4230.77, advance: 4230.77, netPay: 0, paidOn: `${month}-30` });
    expect((await call("POST", "/payroll/unpay", { month, employeeId: low })).status).toBe(200);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === low)!.advance).toBe(9000);
  });
  it("approved casual, sick and earned leave are paid days; unpaid leave is not", async () => {
    paid = (await call("POST", "/employees", { name: "Leave Taker", basic: 26000, advance: 0, joinedOn: "2025-01-01" })).body.id;
    for (let d = 1; d <= 10; d++) await call("PUT", "/attendance", { employeeId: paid, date: `${month}-${String(d).padStart(2, "0")}`, mark: "P" });
    expect((await row("Leave Taker")).daysPaid).toBe(10);
    const apply = async (type: string, from: number, to: number) => { const l = await call("POST", "/leave-requests", { employeeId: paid, type, fromDate: `${month}-${String(from).padStart(2, "0")}`, toDate: `${month}-${String(to).padStart(2, "0")}` }); await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" }); return l.body.id as string; };
    await apply("casual", 11, 12); await apply("sick", 13, 13); await apply("earned", 14, 14);
    expect(await row("Leave Taker")).toMatchObject({ daysPaid: 14, earned: 14000, netPay: 14000 });
    const un = await apply("unpaid", 15, 17);
    expect(await row("Leave Taker")).toMatchObject({ daysPaid: 14, netPay: 14000 });
    await call("POST", `/leave-requests/${un}/decision`, { status: "cancelled" });
    // a hand-marked L with no approved leave earns nothing
    await call("PUT", "/attendance", { employeeId: paid, date: `${month}-18`, mark: "L" });
    expect((await row("Leave Taker")).daysPaid).toBe(14);
  });
});

describe("employee leave self-service", () => {
  it("an employee asks for leave for themselves, sees only their own, and the owner approves it", async () => {
    const id = (await call("POST", "/employees", { name: "Self Serve", basic: 12000, joinedOn: "2026-01-01" })).body.id as string;
    const other = (await call("POST", "/employees", { name: "Someone Else", basic: 12000, joinedOn: "2026-01-01" })).body.id as string;
    const email = api.uniqueEmail("selfserve");
    await call("PUT", `/employees/${id}/login`, { email, password: "selfserve-password-1" });
    const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password: "selfserve-password-1" } });
    const sw = await api.call<{ accessToken: string }>("POST", `${T()}/switch`, { token: li.body.accessToken });
    const me = { token: sw.body.accessToken };
    const mine = (b: unknown) => call("POST", "/me/leave-requests", b, me);
    expect((await mine({ type: "casual", fromDate: "2026-12-20", toDate: "2026-12-10" })).status).toBe(400);
    expect((await mine({ type: "holiday", fromDate: "2026-12-20", toDate: "2026-12-21" })).status).toBe(400);
    const made = await mine({ type: "casual", fromDate: "2026-12-20", toDate: "2026-12-21", reason: "Wedding" });
    expect(made.status).toBe(201);
    expect((await mine({ type: "sick", fromDate: "2026-12-21", toDate: "2026-12-22" })).status).toBe(409); // overlaps my pending request
    await call("POST", "/leave-requests", { employeeId: other, type: "sick", fromDate: "2026-12-01", toDate: "2026-12-01" });
    const list = (await call<LeaveRow[]>("GET", "/me/leave-requests", undefined, me)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ name: "Self Serve", days: 2, status: "pending", reason: "Wedding" });
    // an employee cannot approve, nor open the owner's leave list
    expect((await call("POST", `/leave-requests/${made.body.id}/decision`, { status: "approved" }, me)).status).toBe(403);
    expect((await call("GET", "/leave-requests", undefined, me)).status).toBe(403);
    expect((await call("POST", "/leave-requests", { employeeId: other, fromDate: "2026-12-05", toDate: "2026-12-05" }, me)).status).toBe(403);
    expect((await call("POST", `/leave-requests/${made.body.id}/decision`, { status: "approved" })).status).toBe(200);
    expect((await call<LeaveRow[]>("GET", "/me/leave-requests", undefined, me)).body[0]!.status).toBe("approved");
  });
});
