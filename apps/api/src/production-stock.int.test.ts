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
  it("a component linked to a stock item with no rate takes that item's cost", async () => {
    const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
    const p = (await call("POST", "/products", { designNo: "COST-1", name: "Costed voile", cost: 80, sizeIds: [sizes[0]!.id] })).body;
    const b = await call("POST", "/boms", { name: "Costed", outputQty: 1, lines: [{ component: "Voile", qty: 2, unit: "m", rate: 0, variantId: p.variants[0].id }] });
    expect(b.status).toBe(201);
    expect((await call<{ id: string; cost: number }[]>("GET", "/boms")).body.find((x) => x.id === b.body.id)!.cost).toBe(160);
  });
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
    expect(await level(fabric)).toBe(50); // an In progress plan has its material out; only the finished goods go back
    expect(await level(kurta)).toBe(0);
    expect((await plan(pl)).stockPosted).toBe(false);
    expect((await call("PATCH", `/production-plans/${pl}`, { status: "planned" })).status).toBe(200);
    expect(await level(fabric)).toBe(100);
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
  it("only a supplier can be the job worker", async () => {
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
    expect(await jw(id)).toMatchObject({ status: "part", balanceM: 8 }); // 60 sent - 40 back - 2 lost - 10 returned
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 20, pieces: 9, jobCharge: 450.5 })).status).toBe(400); // 72 of 60: more than went out
    expect((await call("POST", `/job-works/${id}/receive`, { receivedM: 8, pieces: 9, jobCharge: 450.5 })).status).toBe(200);
    expect(await jw(id)).toMatchObject({ receivedM: 48, wastageM: 2, returnedQty: 10, jobCharge: 1350.5, piecesIn: 27, status: "received", balanceM: 0 });
    expect(await level(kurta)).toBe(27);
  });
  it("a job with wastage reaches Received, and finished cloth comes back in decimal metres", async () => {
    const dye = (await call("POST", "/job-works", { partyId: vendor, workType: "Dyeing", sentM: 40.5, materialVariantId: fabric, outputVariantId: fabric, vehicleNo: "GJ05AB1234" })).body.id;
    const before = await level(fabric);
    expect(await jw(dye)).toMatchObject({ issuedQty: 40.5, vehicleNo: "GJ05AB1234", outputUnit: expect.any(String) });
    expect((await call("POST", `/job-works/${dye}/receive`, { receivedM: 38, wastageM: 2.5, pieces: 37.5 })).status).toBe(200);
    expect(await level(fabric)).toBe(before + 37.5);
    expect(await jw(dye)).toMatchObject({ status: "received", balanceM: 0, piecesIn: 37.5 });
    expect((await call("POST", `/job-works/${dye}/receive`, { receivedM: 5 })).status).toBe(400); // fabric cannot come back longer than it went out
    expect((await call("DELETE", `/job-works/${dye}?reason=Test cleanup`)).status).toBe(204);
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
    expect(await row("Low Earner")).toMatchObject({ daysPaid: 11, earned: 3666.67, advance: 3666.67, netPay: 0 });
    const v = (await call<PayrollView>("GET", `/payroll?month=${month}`)).body;
    expect(v.total).toBe(3666.67); expect(v.basic).toBe(10000);
    await call("POST", "/accounts", { name: "Pay Cash", kind: "cash", book: "gst", openingAmount: 50000 });
    acc = (await call<{ id: string; name: string }[]>("GET", "/accounts")).body.find((a) => a.name === "Pay Cash")!.id;
    expect((await call("POST", "/payroll/pay", { month, accountId: acc, date: `${month}-30`, employeeIds: [low] })).status).toBe(200);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === low)!.advance).toBe(5333.33);
    expect(await row("Low Earner")).toMatchObject({ earned: 3666.67, advance: 3666.67, netPay: 0, paidOn: `${month}-30` });
    expect((await call("POST", "/payroll/unpay", { month, employeeId: low })).status).toBe(200);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === low)!.advance).toBe(9000);
  });
  it("approved casual, sick and earned leave are paid days; unpaid leave is not", async () => {
    paid = (await call("POST", "/employees", { name: "Leave Taker", basic: 26000, advance: 0, joinedOn: "2025-01-01" })).body.id;
    for (let d = 1; d <= 10; d++) await call("PUT", "/attendance", { employeeId: paid, date: `${month}-${String(d).padStart(2, "0")}`, mark: "P" });
    expect((await row("Leave Taker")).daysPaid).toBe(10);
    const apply = async (type: string, from: number, to: number) => { const l = await call("POST", "/leave-requests", { employeeId: paid, type, fromDate: `${month}-${String(from).padStart(2, "0")}`, toDate: `${month}-${String(to).padStart(2, "0")}` }); await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" }); return l.body.id as string; };
    await apply("casual", 11, 12); await apply("sick", 13, 13); await apply("earned", 14, 14);
    expect(await row("Leave Taker")).toMatchObject({ daysPaid: 14, earned: 12133.33, netPay: 12133.33 });
    const un = await apply("unpaid", 15, 17);
    expect(await row("Leave Taker")).toMatchObject({ daysPaid: 14, netPay: 12133.33 });
    await call("POST", `/leave-requests/${un}/decision`, { status: "cancelled" });
    // a hand-marked L with no approved leave earns nothing
    await call("PUT", "/attendance", { employeeId: paid, date: `${month}-18`, mark: "L" });
    expect((await row("Leave Taker")).daysPaid).toBe(14);
  });
});

describe("bank details and salary slip", () => {
  it("keeps the bank details, shows them in payroll, and makes the slip as a PDF for this team only", async () => {
    const e = (await call("POST", "/employees", { name: "Bank Bhavna", basic: 31000, phone: "9876500011", joinedOn: "2025-01-01", bankName: "SBI", bankAccountNo: "00123456789", bankIfsc: "sbin0001234" })).body.id as string;
    expect((await call("PATCH", `/employees/${e}`, { upiId: "bhavna@ybl" })).status).toBe(200); // changing one field keeps the others
    const want = { bankName: "SBI", bankAccountNo: "00123456789", bankIfsc: "SBIN0001234", upiId: "bhavna@ybl", bankAccountName: "" };
    expect((await call("GET", "/employees")).body.rows.find((r: { id: string }) => r.id === e)).toMatchObject(want);
    expect((await call<PayrollView>("GET", "/payroll?month=2026-11")).body.rows.find((r) => r.employeeId === e)).toMatchObject({ ...want, phone: "9876500011" });
    expect((await call("PATCH", `/employees/${e}`, { bankIfsc: "SBI123" })).status).toBe(400);
    expect((await call("PATCH", `/employees/${e}`, { bankAccountNo: "12ab" })).status).toBe(400);
    const pdf = (team: { teamId: string; token: string }) => api.app.inject({ method: "GET", url: `/teams/${team.teamId}/payroll/slip/${e}?month=2026-11`, headers: { authorization: `Bearer ${team.token}` } });
    const mine = await pdf(o); expect(mine.statusCode).toBe(200); expect(mine.headers["content-type"]).toContain("application/pdf"); expect(mine.rawPayload.subarray(0, 5).toString()).toBe("%PDF-"); expect(mine.headers["content-disposition"]).toContain("salary-2026-11-Bank-Bhavna.pdf");
    if (process.env.SLIP_OUT) (await import("node:fs")).writeFileSync(process.env.SLIP_OUT, mine.rawPayload);
    expect((await pdf(await api.newOwner("slip-other"))).statusCode).toBe(404);
  });
});

describe("payroll opens on the month to pay", () => {
  it("last month while it is unpaid, then this month; a weekly off alone is not a salary due", async () => {
    const now = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7), back = (n: number) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1 - n, 1)).toISOString().slice(0, 7), last = back(1);
    const sheet = async (q = "") => (await call<PayrollView>("GET", `/payroll${q}`)).body, people = async (m: string) => (await sheet()).due?.find((d) => d.month === m)?.people ?? 0;
    const before = await people(last), acc = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Pay Cash").id as string;
    const e = (await call("POST", "/employees", { name: "Month Worker", basic: 31000, joinedOn: "2025-01-01" })).body.id as string;
    await call("POST", "/employees", { name: "Only Sundays", basic: 31000, weeklyOff: 0, joinedOn: "2025-01-01" });
    await call("PUT", "/attendance", { employeeId: e, date: `${last}-10`, mark: "P" });
    const open = await sheet();
    expect(open.month).toBe(last); expect(open.due?.[0]).toMatchObject({ month: last, people: before + 1 });
    expect((await sheet(`?month=${now}`)).month).toBe(now);
    const todo = open.rows.filter((r) => !r.paidOn && r.netPay > 0).map((r) => r.employeeId);
    const paid = await call("POST", "/payroll/pay", { month: last, accountId: acc, employeeIds: todo }); expect(paid.status, JSON.stringify(paid.body)).toBe(200);
    const after = await sheet(); expect(after.month).toBe(now); expect(after.due?.some((d) => d.month === last)).toBe(false);
  });
});

describe("payroll pays only for days paid, out of the calendar month", () => {
  const month = "2026-08"; // 31 days
  const row = async (m: string, name: string) => (await call<PayrollView>("GET", `/payroll?month=${m}`)).body.rows.find((r) => r.name === name)!;
  const dd = (m: string, d: number) => `${m}-${String(d).padStart(2, "0")}`;
  it("four absences in a 31-day month are deducted, and one day present shows one day", async () => {
    const a = (await call("POST", "/employees", { name: "Absent Four", basic: 31000, joinedOn: "2025-01-01" })).body.id as string;
    for (let d = 1; d <= 31; d++) await call("PUT", "/attendance", { employeeId: a, date: dd(month, d), mark: d <= 4 ? "A" : d % 7 === 0 ? "W" : "P" });
    const r = await row(month, "Absent Four");
    expect(r).toMatchObject({ daysInMonth: 31, absentDays: 4, daysPaid: 27, earned: 27000 }); // not the full 31000
    const one = (await call("POST", "/employees", { name: "One Day", basic: 31000, joinedOn: "2025-01-01" })).body.id as string;
    await call("PUT", "/attendance", { employeeId: one, date: dd(month, 3), mark: "P" });
    expect(await row(month, "One Day")).toMatchObject({ daysPaid: 1, earned: 1000 });
  });
  it("approved leave in the future is not paid early, and the current month cannot be paid before it ends", async () => {
    const now = new Date(Date.now() + 5.5 * 3600_000), cur = now.toISOString().slice(0, 7), today = now.getUTCDate();
    const last = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    if (today >= last - 1) return; // no future days left to test on the last days of a month
    const e = (await call("POST", "/employees", { name: "Future Leave", basic: 30000, joinedOn: "2025-01-01" })).body.id as string;
    await call("PUT", "/attendance", { employeeId: e, date: dd(cur, today), mark: "P" });
    const l = await call("POST", "/leave-requests", { employeeId: e, type: "casual", fromDate: dd(cur, today + 1), toDate: dd(cur, last) });
    expect((await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" })).status).toBe(200);
    expect((await row(cur, "Future Leave")).daysPaid).toBe(1); // only today, none of the coming leave
    const acc = (await call<{ id: string; name: string }[]>("GET", "/accounts")).body.find((x) => x.name === "Pay Cash")!.id;
    const early = await call("POST", "/payroll/pay", { month: cur, accountId: acc, employeeIds: [e] });
    expect(early.status).toBe(409);
    expect(JSON.stringify(early.body)).toMatch(/once the month is over/);
    expect((await row(cur, "Future Leave")).paidOn).toBeNull();
    expect((await call("PUT", "/attendance", { employeeId: e, date: dd(cur, today), mark: "P" })).status).toBe(204); // not locked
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
