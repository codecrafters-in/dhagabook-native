import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type AttendanceGrid, type EInvoiceList, type EmployeeList, type Gstr1, type Gstr3b, type HsnSummary, type PayrollView } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>, other: Awaited<ReturnType<TestApi["newOwner"]>>, staff: Awaited<ReturnType<TestApi["joinTeam"]>>, sales: Awaited<ReturnType<TestApi["joinTeam"]>>;
const T = (t: { teamId?: string } = o) => `/teams/${t.teamId ?? o.teamId}`;
const call = <R = any>(method: string, path: string, body?: unknown, t: { token: string; teamId?: string } = o) => api.call<R>(method, `${T(t)}${path}`, { token: t.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const month = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }).slice(0, 7);
const gstin = (b14: string) => b14 + gstinCheckChar(b14);
let b2bDoc: string, b2cDoc: string, vendorParty: string;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("ext"); other = await api.newOwner("extother");
  staff = await api.joinTeam(o, "extstaff", "staff"); sales = await api.joinTeam(o, "extsales", "salesperson");
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  const godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string, hsn: string) => (await call("POST", "/products", { designNo, name: `Item ${designNo}`, hsn, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  const v1 = await mk("E-1", "6204"), v2 = await mk("E-2", "");
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v1, qty: 1000 }, { variantId: v2, qty: 1000 }] });
  const buyer = (await call("POST", "/parties", { name: "Mehta Fabrics", kinds: ["customer"], phone: "9100000001", gstin: gstin("27ABCDE1234F1Z"), stateCode: "27" })).body.id;
  const retail = (await call("POST", "/parties", { name: "Cash sale", kinds: ["customer"], phone: "9100000002" })).body.id;
  vendorParty = (await call("POST", "/parties", { name: "Sahyog Dyeing", kinds: ["vendor", "transporter"], phone: "9100000003", gstin: gstin("27AAACS1234A1Z") })).body.id;
  b2bDoc = (await call("POST", "/sales/invoices", { partyId: buyer, godownId: godown, lines: [{ variantId: v1, qty: 10, rate: 1000, taxPct: 12 }] })).body.id;
  b2cDoc = (await call("POST", "/sales/invoices", { partyId: retail, godownId: godown, chPercent: 40, lines: [{ variantId: v2, qty: 10, rate: 1000, taxPct: 5 }] })).body.id;
  await call("POST", "/purchase/bills", { partyId: vendorParty, godownId: godown, vendorBillNo: "V-1", lines: [{ variantId: v1, qty: 10, rate: 500, taxPct: 12 }] });
});
afterAll(async () => { await api.app.close(); });

describe("GSTR-1, GSTR-3B and HSN summary from the GST book", () => {
  it("GSTR-1 splits B2B and B2C, leaves the CH part out, and flags the item with no HSN", async () => {
    const g = (await call<Gstr1>("GET", `/reports/gstr1?month=${month}`)).body;
    expect(g.invoiceCount).toBe(2);
    expect(g.taxable).toBe(16000);                   // 10,000 + the 60% GST part of 10,000
    expect(g.tax).toBe(1500);                        // 1,200 + 300
    expect(g.igst + g.cgst + g.sgst).toBe(1500);
    expect(g.b2b).toHaveLength(1);
    expect(g.b2b[0]).toMatchObject({ name: "Mehta Fabrics", invoices: 1, taxable: 10000 });
    expect(g.b2c.reduce((s, r) => s + r.taxable, 0)).toBe(6000);
    expect(g.issues.some((i) => /no HSN/.test(i.title))).toBe(true);
    expect(g.due).toBe(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 11)).toISOString().slice(0, 10));
    expect(g.documents[0]).toMatchObject({ total: 2, cancelled: 0 });
  });
  it("JSON export has the GSTN sections; HSN and 3B reconcile with GSTR-1", async () => {
    expect((await call("GET", `/reports/gstr1/json?month=${month}`)).status).toBe(400); // no company GSTIN yet
    expect((await call("PUT", "/company", { legalName: "Aura Textiles", gstin: gstin("27AABCU9603R1Z") })).status).toBe(200);
    const j = (await call("GET", `/reports/gstr1/json?month=${month}`)).body;
    expect(j.fp).toBe(month.slice(5) + month.slice(0, 4));
    expect(j.b2b[0].inv).toHaveLength(1);
    expect(j.b2b[0].inv[0]).toMatchObject({ pos: "27", rchrg: "N", inv_typ: "R" });
    expect(j.b2b[0].inv[0].itms[0].itm_det).toMatchObject({ rt: 12, txval: 10000 });
    expect(j.b2cs[0]).toMatchObject({ pos: "27", rt: 5, typ: "OE" }); // unknown place of supply falls back to the seller's state, never "No"
    expect(j.doc_issue.doc_det[0]).toMatchObject({ doc_num: 1 });
    const h = (await call<HsnSummary>("GET", `/reports/hsn-summary?month=${month}`)).body;
    expect(h.totals.taxable).toBe(16000);
    expect(h.rows.map((r) => r.hsn).sort()).toEqual(["", "6204"]);
    const b = (await call<Gstr3b>("GET", `/reports/gstr3b?month=${month}`)).body;
    expect(b.outward.taxable).toBe(16000);
    expect(b.itc.taxable).toBe(5000);                // purchase bill 10 x 500
    expect(b.payable.total).toBe(Math.round((1500 - 600) * 100) / 100);
    expect(b.s31.a.taxable + b.s31.c.taxable).toBe(b.outward.taxable);   // 3.1(a) + (c) is everything outward
    expect(b.s4.net.cgst + b.s4.net.sgst + b.s4.net.igst).toBe(600);
    expect(b.s4.available.map((r) => r.ref)).toEqual(["4A(1)", "4A(2)", "4A(3)", "4A(4)", "4A(5)"]);
    expect(b.s61.itcUsed.cgst + b.s61.itcUsed.sgst + b.s61.itcUsed.igst).toBe(600);   // all the credit is used, the rest goes in cash
    expect(b.s61.cash).toEqual({ igst: b.payable.igst, cgst: b.payable.cgst, sgst: b.payable.sgst });
    expect(h.rows.every((r) => r.uqc.length >= 3)).toBe(true);
    const bj = (await call("GET", `/reports/gstr3b/json?month=${month}`)).body;
    expect(bj).toMatchObject({ ret_period: month.slice(5) + month.slice(0, 4), sup_details: { osup_det: { txval: b.s31.a.taxable } }, itc_elg: { itc_net: { camt: b.s4.net.cgst } } });
    expect(bj.itc_elg.itc_avl.map((r: { ty: string }) => r.ty)).toEqual(["IMPG", "IMPS", "ISRC", "ISD", "OTH"]);
  });
  it("another month is empty, a bad month is 400, and a team only sees its own books", async () => {
    expect((await call<Gstr1>("GET", "/reports/gstr1?month=2020-01")).body.invoiceCount).toBe(0);
    expect((await call("GET", "/reports/gstr1?month=2020-13")).status).toBe(400);
    expect((await call<Gstr1>("GET", `/reports/gstr1?month=${month}`, undefined, other)).body.invoiceCount).toBe(0);
  });
  it("staff cannot read GST reports", async () => { expect((await call("GET", `/reports/gstr1?month=${month}`, undefined, staff)).status).toBe(403); });
});

describe("e-Invoice, manual upload (no GSP connected)", () => {
  const irn = "a".repeat(64);
  it("lists bills of GSTIN customers as pending; the JSON file is refused until the details are complete", async () => {
    const l = (await call<EInvoiceList>("GET", `/e-invoices?month=${month}`)).body;
    expect(l.gspConnected).toBe(false);
    expect(l.rows.map((r) => r.number)).toHaveLength(1);   // the walk-in has no GSTIN
    expect(l.rows[0]!.status).toBe("pending");
    expect((await call("GET", `/e-invoices/json?ids=${b2bDoc}`)).status).toBe(400);   // company GSTIN / pincode / buyer pincode missing
    expect((await call("GET", `/e-invoices/json?ids=${b2cDoc}`)).status).toBe(400);
    expect((await call("GET", "/e-invoices/json")).status).toBe(400);
  });
  it("Mark as generated stores the IRN the owner typed; a bad IRN, a cash sale and a second try are refused", async () => {
    expect((await call("POST", `/e-invoices/${b2bDoc}/done`, { irn: "short", ackNo: "112", ackDate: "2026-12-01" })).status).toBe(400);
    expect((await call("POST", `/e-invoices/${b2bDoc}/done`, { irn, ackNo: "12x", ackDate: "2026-12-01" })).status).toBe(400);
    expect((await call("POST", `/e-invoices/${b2cDoc}/done`, { irn, ackNo: "112", ackDate: "2026-12-01" })).status).toBe(400);
    expect((await call("POST", `/e-invoices/${b2bDoc}/done`, { irn, ackNo: "112233445566", ackDate: "2026-12-01" }, staff)).status).toBe(403);
    expect((await call("POST", `/e-invoices/${b2bDoc}/done`, { irn, ackNo: "112233445566", ackDate: "2026-12-01" })).status).toBe(200);
    const after = (await call<EInvoiceList>("GET", `/e-invoices?month=${month}`)).body;
    expect(after.rows[0]).toMatchObject({ status: "done", irn, ackNo: "112233445566", ackDate: "2026-12-01" });
    expect(after.doneThisMonth).toBe(1);
    expect((await call("POST", `/e-invoices/${b2bDoc}/done`, { irn, ackNo: "1", ackDate: "2026-12-01" })).status).toBe(400);
  });
  it("a bill with an IRN cannot be cancelled until the IRN is marked cancelled", async () => {
    const chk = (await call("GET", `/sales/docs/${b2bDoc}/delete-check`)).body;
    expect(chk.blockers.map((x: { text: string }) => x.text).join(" ")).toMatch(/IRN/);
    expect((await call("POST", `/sales/docs/${b2bDoc}/cancel`, { reason: "Wrong rate" })).status).toBe(409);
    expect((await call("POST", `/e-invoices/${b2bDoc}/cancel`, {})).status).toBe(200);
    expect((await call("POST", `/e-invoices/${b2bDoc}/cancel`, {})).status).toBe(400);   // nothing left to cancel
    expect((await call<EInvoiceList>("GET", `/e-invoices?month=${month}`)).body.rows[0]!.status).toBe("cancelled");
  });
});

describe("production", () => {
  it("job work: numbered, status follows received metres, edit and receive", async () => {
    const a = await call("POST", "/job-works", { partyId: vendorParty, workType: "Dyeing", sentM: 600, dueDate: "2026-12-12" });
    expect(a.status).toBe(201);
    let l = (await call("GET", "/job-works")).body;
    expect(l[0]).toMatchObject({ number: "JW-0001", status: "with_party", party: "Sahyog Dyeing" });
    await call("PATCH", `/job-works/${a.body.id}`, { receivedM: 250 });
    expect((await call("GET", "/job-works")).body[0].status).toBe("part");
    await call("PATCH", `/job-works/${a.body.id}`, { receivedM: 600 });
    l = (await call("GET", "/job-works")).body;
    expect(l[0].status).toBe("received");
    expect((await call("POST", "/job-works", { partyId: other.userId, workType: "x", sentM: 1 })).status).toBe(400);
    expect((await call("POST", "/job-works", { partyId: vendorParty, workType: "Print", sentM: 10 })).body.id).toBeTruthy();
    expect((await call("GET", "/job-works")).body[0].number).toBe("JW-0002");
  });
  it("BOM cost and production plan linked to it", async () => {
    const b = await call("POST", "/boms", { name: "Cotton kurta", outputQty: 10, lines: [{ component: "Cotton", qty: 25, unit: "m", rate: 120 }, { component: "Buttons", qty: 30, unit: "pcs", rate: 2 }] });
    expect((await call("GET", "/boms")).body[0]).toMatchObject({ name: "Cotton kurta", cost: 3060 });
    const p = await call("POST", "/production-plans", { item: "Cotton kurta", bomId: b.body.id, qty: 100, dueDate: "2026-12-20" });
    expect((await call("GET", "/production-plans")).body[0]).toMatchObject({ number: "PP-0001", bom: "Cotton kurta", status: "planned" });
    await call("PATCH", `/production-plans/${p.body.id}`, { status: "in_progress" });
    expect((await call("GET", "/production-plans")).body[0].status).toBe("in_progress");
    expect((await call("POST", "/production-plans", { item: "x", qty: 1, bomId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
  });
  it("staff read, only roles with the right write; salesperson has no production access", async () => {
    expect((await call("GET", "/job-works", undefined, staff)).status).toBe(200);
    expect((await call("POST", "/boms", { name: "x" }, staff)).status).toBe(403);
    expect((await call("GET", "/boms", undefined, sales)).status).toBe(403);
  });
});

describe("HR", () => {
  const emp: string[] = [];
  it("employees, attendance grid, leave approval writes L marks, payroll nets the advance", async () => {
    for (const [name, basic, advance] of [["Anita Shah", 18000, 0], ["Ravi Patel", 14000, 3000]] as const) emp.push((await call("POST", "/employees", { name, role: "Accountant", basic, advance, joinedOn: "2021-04-01" })).body.id);
    const m = "2026-11";
    for (let d = 1; d <= 26; d++) await call("PUT", "/attendance", { employeeId: emp[0], date: `${m}-${String(d).padStart(2, "0")}`, mark: "P" });
    for (let d = 1; d <= 26; d++) await call("PUT", "/attendance", { employeeId: emp[1], date: `${m}-${String(d).padStart(2, "0")}`, mark: d > 24 ? "L" : "P" });
    const g = (await call<AttendanceGrid>("GET", `/attendance?month=${m}`)).body;
    expect(g.days).toBe(30);
    expect(g.employees.find((e) => e.name === "Anita Shah")).toMatchObject({ total: 26 });
    await call("PUT", "/attendance", { employeeId: emp[1], date: `${m}-25`, mark: null });
    expect((await call<AttendanceGrid>("GET", `/attendance?month=${m}`)).body.employees.find((e) => e.name === "Ravi Patel")!.marks["25"]).toBeUndefined();
    const run = (await call<PayrollView>("POST", "/payroll/run", { month: m })).body;
    const a = run.rows.find((r) => r.name === "Anita Shah")!, r = run.rows.find((x) => x.name === "Ravi Patel")!;
    expect(a).toMatchObject({ daysPaid: 26, daysInMonth: 30, netPay: 15600 }); // 26 of 30 days: absences are deducted, never a full month
    expect(r).toMatchObject({ daysPaid: 24, advance: 3000 });
    expect(r.netPay).toBe(Math.round((14000 * 24 / 30 - 3000) * 100) / 100);
    expect(run.advance).toBe(3000);
    // an employee saved with no salary is named, not silently missing
    const np = (await call("POST", "/employees", { name: "No Pay Yet", role: "Helper", basic: 0, advance: 0, joinedOn: "2021-04-01" })).body.id;
    expect((await call<PayrollView>("GET", `/payroll?month=${m}`)).body.noSalary?.map((x) => x.name)).toContain("No Pay Yet");
    await call("DELETE", `/employees/${np}`);
    expect(run.toPay).toBe(a.netPay + r.netPay);
    expect((await call("POST", "/payroll/run", { month: "2026-13" })).status).toBe(400);
  });
  it("leave: validates dates, approve marks attendance L, a decided request cannot change", async () => {
    expect((await call("POST", "/leave-requests", { employeeId: emp[0], fromDate: "2026-12-05", toDate: "2026-12-01" })).status).toBe(400);
    const l = await call("POST", "/leave-requests", { employeeId: emp[0], type: "sick", fromDate: "2026-12-10", toDate: "2026-12-11", reason: "Fever" });
    expect((await call("GET", "/leave-requests")).body[0]).toMatchObject({ name: "Anita Shah", days: 2, status: "pending" });
    expect((await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" })).status).toBe(200);
    expect((await call<AttendanceGrid>("GET", "/attendance?month=2026-12")).body.employees.find((e) => e.name === "Anita Shah")!.marks).toMatchObject({ "10": "L", "11": "L" });
    expect((await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "rejected" })).status).toBe(409);
    expect((await call("PATCH", `/leave-requests/${l.body.id}`, { reason: "x" })).status).toBe(409);
  });
  it("employee list counts present and on leave today; Mark today fills the gaps", async () => {
    const day = "2026-12-10";
    const l = (await call<EmployeeList>("GET", `/employees?today=${day}`)).body;
    expect(l.total).toBe(2);
    expect(l.rows.find((r) => r.name === "Anita Shah")!.today).toBe("leave");
    expect(l.onLeaveToday).toBe(1);
    expect((await call("POST", "/attendance/mark-today")).body.marked).toBeGreaterThanOrEqual(1);
    expect((await call("PATCH", `/employees/${emp[0]}`, { active: false })).status).toBe(200);
    expect((await call<EmployeeList>("GET", "/employees")).body.total).toBe(1);
  });
  it("only hr roles read it: salesperson 403, other team sees nothing", async () => {
    expect((await call("GET", "/employees", undefined, sales)).status).toBe(403);
    expect((await call<EmployeeList>("GET", "/employees", undefined, other)).body.rows).toEqual([]);
  });
});

describe("CRM", () => {
  it("a lead and a follow-up can be deleted; the follow-up of a deleted lead stays; another team gets 404", async () => {
    const lead = await call("POST", "/leads", { name: "Delete Me Traders", phone: "9876500011" });
    const fu = await call("POST", "/followups", { partyName: "Delete Me Traders", leadId: lead.body.id, dueAt: "2026-12-09T15:00:00Z", about: "Call back" });
    const fu2 = await call("POST", "/followups", { partyName: "Other", dueAt: "2026-12-09T16:00:00Z", about: "Remove me" });
    expect((await call("DELETE", `/leads/${lead.body.id}`, undefined, other)).status).toBe(404);
    expect((await call("DELETE", `/followups/${fu2.body.id}`, undefined, other)).status).toBe(404);
    expect((await call("DELETE", `/leads/${lead.body.id}`)).status).toBe(204);
    expect((await call("GET", "/leads")).body.some((l: { id: string }) => l.id === lead.body.id)).toBe(false);
    expect((await call("GET", "/followups")).body.some((f: { id: string }) => f.id === fu.body.id)).toBe(true);
    expect((await call("DELETE", `/followups/${fu2.body.id}`)).status).toBe(204);
    expect((await call("GET", "/followups")).body.some((f: { id: string }) => f.id === fu2.body.id)).toBe(false);
    expect((await call("DELETE", `/followups/${fu2.body.id}`)).status).toBe(404);
  });

  it("leads and follow-ups: create, edit stage, mark done; follow-up needs a real lead", async () => {
    const lead = await call("POST", "/leads", { name: "Fashion Hub", phone: "9876500000", source: "Cash sale", interest: "Poplin 2,000 m" }, sales);
    expect(lead.status).toBe(201);
    expect((await call("PATCH", `/leads/${lead.body.id}`, { stage: "quote" }, sales)).status).toBe(200);
    expect((await call("GET", "/leads")).body[0]).toMatchObject({ name: "Fashion Hub", stage: "quote" });
    const f = await call("POST", "/followups", { partyName: "Fashion Hub", leadId: lead.body.id, dueAt: "2026-12-08T15:00:00Z", about: "Send estimate", ownerName: "Ravi" });
    expect(f.status).toBe(201);
    expect((await call("POST", "/followups", { partyName: "x", leadId: "00000000-0000-4000-8000-000000000000", dueAt: "2026-12-08T15:00:00Z" })).status).toBe(400);
    expect((await call("PATCH", `/followups/${f.body.id}`, { done: true })).status).toBe(200);
    expect((await call("GET", "/followups")).body[0]).toMatchObject({ about: "Send estimate", done: true, dueAt: "2026-12-08T15:00:00Z" });
    expect((await call("GET", "/leads", undefined, staff)).status).toBe(403);
    expect((await call("GET", "/leads", undefined, other)).body).toEqual([]);
    expect((await call("PATCH", `/leads/${lead.body.id}`, { stage: "won" }, other)).status).toBe(404);
  });
});

describe("HR flow: attendance, leave and payroll stay in step", () => {
  let e1: string, e2: string, cashAcc: string;
  const month = "2026-10";
  const payroll = async () => (await call<PayrollView>("GET", `/payroll?month=${month}`)).body;
  it("payroll follows attendance and leave by itself, without pressing anything", async () => {
    e1 = (await call("POST", "/employees", { name: "Flow Worker", basic: 26000, advance: 2000, joinedOn: "2025-01-01" })).body.id;
    e2 = (await call("POST", "/employees", { name: "Flow Helper", basic: 13000, advance: 0, joinedOn: "2025-01-01" })).body.id;
    for (let d = 1; d <= 20; d++) await call("PUT", "/attendance", { employeeId: e1, date: `${month}-${String(d).padStart(2, "0")}`, mark: "P" });
    expect((await payroll()).rows.find((r) => r.name === "Flow Worker")).toMatchObject({ daysPaid: 20, netPay: Math.round((26000 * 20 / 31 - 2000) * 100) / 100, paidOn: null });
    for (let d = 21; d <= 22; d++) await call("PUT", "/attendance", { employeeId: e1, date: `${month}-${d}`, mark: "P" });
    expect((await payroll()).rows.find((r) => r.name === "Flow Worker")).toMatchObject({ daysPaid: 22, netPay: Math.round((26000 * 22 / 31 - 2000) * 100) / 100 });
    // an approved leave over two present days turns them into L, and the pay drops by itself
    const l = await call("POST", "/leave-requests", { employeeId: e1, type: "unpaid", fromDate: `${month}-21`, toDate: `${month}-22` });
    expect((await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" })).status).toBe(200);
    expect((await payroll()).rows.find((r) => r.name === "Flow Worker")!.daysPaid).toBe(20);
    // cancelling the approved leave clears those days again
    expect((await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "cancelled" })).status).toBe(200);
    const marks = (await call<AttendanceGrid>("GET", `/attendance?month=${month}`)).body.employees.find((e) => e.name === "Flow Worker")!.marks;
    expect(marks["21"]).toBeUndefined();
    expect((await call("GET", "/leave-requests")).body.find((x: { id: string }) => x.id === l.body.id).status).toBe("cancelled");
    // a weekly off inside a leave stays off
    await call("PUT", "/attendance", { employeeId: e2, date: `${month}-05`, mark: "W" });
    const l2 = await call("POST", "/leave-requests", { employeeId: e2, type: "sick", fromDate: `${month}-04`, toDate: `${month}-06` });
    await call("POST", `/leave-requests/${l2.body.id}/decision`, { status: "approved" });
    expect((await call<AttendanceGrid>("GET", `/attendance?month=${month}`)).body.employees.find((e) => e.name === "Flow Helper")!.marks).toMatchObject({ "4": "L", "5": "W", "6": "L" });
    // overlapping approved leave is refused; future days cannot be marked by hand
    const l3 = await call("POST", "/leave-requests", { employeeId: e2, type: "casual", fromDate: `${month}-06`, toDate: `${month}-07` });
    expect((await call("POST", `/leave-requests/${l3.body.id}/decision`, { status: "approved" })).status).toBe(409);
    expect((await call("PUT", "/attendance", { employeeId: e2, date: "2027-01-01", mark: "P" })).status).toBe(400);
  });
  it("paying salary records an expense, takes the advance off, and locks the month until the payment is undone", async () => {
    await call("POST", "/accounts", { name: "Salary Cash", kind: "cash", book: "gst", openingAmount: 100000 });
    cashAcc = (await call<{ id: string; name: string }[]>("GET", "/accounts")).body.find((a) => a.name === "Salary Cash")!.id;
    const bal = async () => (await call<{ id: string; balance: number }[]>("GET", "/accounts/balances")).body.find((a) => a.id === cashAcc)!.balance;
    expect(await bal()).toBe(100000);
    const before = await payroll();
    const mine = before.rows.find((r) => r.name === "Flow Worker")!;
    const paid = (await call<PayrollView>("POST", "/payroll/pay", { month, accountId: cashAcc, date: `${month}-30`, employeeIds: [e1] })).body;
    expect(paid.rows.find((r) => r.name === "Flow Worker")).toMatchObject({ paidOn: `${month}-30`, accountName: "Salary Cash", netPay: mine.netPay });
    expect(paid.rows.find((r) => r.name === "Flow Helper")!.paidOn).toBeNull();
    expect(await bal()).toBe(100000 - mine.netPay);
    const exp = (await call<{ items: { category: string; amount: number; note: string }[] }>("GET", `/expenses-report?from=${month}-01&to=${month}-31`)).body;
    expect(exp.items.find((x) => x.category === "Salary")).toMatchObject({ amount: mine.netPay, note: `Salary ${month} for Flow Worker` });
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.name === "Flow Worker")!.advance).toBe(0); // the advance was recovered
    // locked: marking, leave and a second payment are refused with the reason
    const locked = await call("PUT", "/attendance", { employeeId: e1, date: `${month}-23`, mark: "P" });
    expect(locked.status).toBe(409);
    expect(JSON.stringify(locked.body)).toMatch(/already paid/);
    const lv = await call("POST", "/leave-requests", { employeeId: e1, type: "casual", fromDate: `${month}-24`, toDate: `${month}-24` });
    expect((await call("POST", `/leave-requests/${lv.body.id}/decision`, { status: "approved" })).status).toBe(409);
    // the other person is still open
    expect((await call("PUT", "/attendance", { employeeId: e2, date: `${month}-23`, mark: "P" })).status).toBe(204);
    // undo: expense gone, balance back, advance owed again, month open
    const back = (await call<PayrollView>("POST", "/payroll/unpay", { month, employeeId: e1 })).body;
    expect(back.rows.find((r) => r.name === "Flow Worker")!.paidOn).toBeNull();
    expect(await bal()).toBe(100000);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.name === "Flow Worker")!.advance).toBe(2000);
    expect((await call("PUT", "/attendance", { employeeId: e1, date: `${month}-23`, mark: "P" })).status).toBe(204);
    expect((await call("POST", "/payroll/unpay", { month, employeeId: e1 })).status).toBe(400);
  });
  it("an employee can be deleted unless salary was paid to them; then they are marked as left instead", async () => {
    const e3 = (await call("POST", "/employees", { name: "Temp Hand", basic: 10000, joinedOn: "2026-01-01" })).body.id;
    await call("PUT", "/attendance", { employeeId: e3, date: `${month}-02`, mark: "P" });
    await call("POST", "/payroll/pay", { month, accountId: cashAcc, date: `${month}-30`, employeeIds: [e3] });
    const refused = await call("DELETE", `/employees/${e3}`);
    expect(refused.status).toBe(409);
    expect(JSON.stringify(refused.body)).toMatch(/Mark them as left/);
    await call("POST", "/payroll/unpay", { month, employeeId: e3 });
    expect((await call("DELETE", `/employees/${e3}`)).status).toBe(204);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.some((r) => r.id === e3)).toBe(false);
    expect((await call("DELETE", `/employees/${e3}`)).status).toBe(404);
    expect((await call("DELETE", `/employees/${e1}`, undefined, staff)).status).toBe(403);
  });
  it("only hr roles pay salaries; another team cannot see this payroll", async () => {
    expect((await call("POST", "/payroll/pay", { month, accountId: cashAcc }, sales)).status).toBe(403);
    expect((await call<PayrollView>("GET", `/payroll?month=${month}`, undefined, other)).body.rows).toEqual([]);
  });
});

describe("Employee login: punch in, breaks, punch out", () => {
  it("the owner gives an employee a login; they punch in, take a break, punch out, and only see their own attendance", async () => {
    const id = (await call("POST", "/employees", { name: "Login Lata", basic: 12000, joinedOn: "2026-01-01" })).body.id as string;
    const email = api.uniqueEmail("lata");
    expect((await call("PUT", `/employees/${id}/login`, { email, password: "short" })).status).toBe(400);
    expect((await call("PUT", `/employees/${id}/login`, { email, password: "lata-password-1" }, sales)).status).toBe(403);
    expect((await call("PUT", `/employees/${id}/login`, { email, password: "lata-password-1" })).status).toBe(204);
    expect((await call("PUT", `/employees/${(await call("POST", "/employees", { name: "Twin", basic: 1 })).body.id}/login`, { email, password: "lata-password-1" })).status).toBe(409);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === id)!.loginEmail).toBe(email);

    const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password: "lata-password-1" } });
    expect(li.status).toBe(200);
    const sw = await api.call<{ accessToken: string }>("POST", `/teams/${o.teamId}/switch`, { token: li.body.accessToken });
    const me = { token: sw.body.accessToken, teamId: o.teamId };
    expect((await api.call("GET", "/auth/me", { token: me.token })).status).toBe(200);
    // an employee cannot open anything but their own punch screen
    expect((await call("GET", "/employees", undefined, me)).status).toBe(403);
    expect((await call("GET", "/payroll", undefined, me)).status).toBe(403);
    expect((await call("GET", "/parties", undefined, me)).status).toBe(403);

    const day = () => call("GET", "/me/attendance", undefined, me).then((r) => r.body);
    expect((await day()).status).toBe("not_in");
    expect((await call("POST", "/me/attendance/punch", { kind: "out" }, me)).status).toBe(409);        // must punch in first
    expect((await call("POST", "/me/attendance/punch", { kind: "in" }, me)).body.status).toBe("working");
    expect((await call("POST", "/me/attendance/punch", { kind: "in" }, me)).status).toBe(409);         // already in
    expect((await call("POST", "/me/attendance/punch", { kind: "break_start" }, me)).body.status).toBe("on_break");
    expect((await call("POST", "/me/attendance/punch", { kind: "out" }, me)).status).toBe(409);        // end the break first
    expect((await call("POST", "/me/attendance/punch", { kind: "break_end" }, me)).body.status).toBe("working");
    const done = (await call("POST", "/me/attendance/punch", { kind: "out" }, me)).body;
    expect(done.status).toBe("out");
    expect(done.events.map((e: { kind: string }) => e.kind)).toEqual(["in", "break_start", "break_end", "out"]);
    expect((await call("POST", "/me/attendance/punch", { kind: "in" }, me)).status).toBe(409);         // one shift a day

    // punching in marked the day present for payroll; the owner sees it on the board and in the log
    const row = (await call<{ id: string; status: string; mark: string; inAt: string }[]>("GET", "/attendance/today")).body.find((r) => r.id === id)!;
    expect(row).toMatchObject({ status: "out", mark: "P" });
    expect(row.inAt).toMatch(/^\d\d:\d\d$/);
    const log = (await call("GET", `/employees/${id}/attendance-log`)).body;
    expect(log.daysPresent).toBe(1);
    expect(log.rows[0]).toMatchObject({ mark: "P" });
    expect(log.employee.loginEmail).toBe(email);

    // taking the login away ends their access; the history stays
    expect((await call("DELETE", `/employees/${id}/login`)).status).toBe(204);
    expect((await call("GET", "/me/attendance", undefined, me)).status).toBeGreaterThanOrEqual(403);
    expect((await call("GET", `/employees/${id}/attendance-log`)).body.rows).toHaveLength(1);
    // another team's employee is not reachable
    expect((await call("GET", `/employees/${id}/attendance-log`, undefined, other)).status).toBeGreaterThanOrEqual(400);
  });
  it("an employee's login carries a role: it opens what that role allows, shows under Users, and only the owner can change it", async () => {
    const signIn = async (email: string, password: string) => {
      const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password } });
      return { token: (await api.call<{ accessToken: string }>("POST", `/teams/${o.teamId}/switch`, { token: li.body.accessToken })).body.accessToken, teamId: o.teamId };
    };
    const row = async (id: string) => (await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === id)!;
    const email = api.uniqueEmail("mgr"), password = "mira-password-1";
    const made = await call("POST", "/employees", { name: "Mira Manager", role: "Manager", phone: "9100000077", login: { email, password, role: "manager" } });
    const id = made.body.id as string;
    expect(await row(id)).toMatchObject({ loginEmail: email, access: "manager" });
    const mgr = await signIn(email, password);
    expect((await call("GET", "/parties", undefined, mgr)).status).toBe(200);
    expect((await call("GET", "/me/attendance", undefined, mgr)).body.employee.id).toBe(id);            // still an employee: can punch in
    const users = (await call<{ id: string; name: string; role: string; phone: string }[]>("GET", "/users")).body;
    expect(users.find((u) => u.name === "Mira Manager")).toMatchObject({ role: "manager", phone: "9100000077" });

    // the owner's role is never given away, a taken email leaves no half-made employee, and hr alone cannot hand out logins
    expect((await call("POST", "/employees", { name: "No Owner", login: { email: api.uniqueEmail("own"), password, role: "owner" } })).status).toBe(400);
    expect((await call("POST", "/employees", { name: "Half Made", login: { email, password, role: "staff" } })).status).toBe(409);
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.some((r) => r.name === "Half Made")).toBe(false);
    const acc = await api.joinTeam(o, "extacc", "accountant");
    expect((await call("POST", "/employees", { name: "By Accounts", login: { email: api.uniqueEmail("x"), password, role: "manager" } }, acc)).status).toBe(403);
    expect((await call("POST", "/employees", { name: "By Accounts" }, acc)).status).toBe(201);

    // a manager cannot take over another manager's login, nor raise an employee's role; the owner can do both
    const e2 = api.uniqueEmail("plain"), id2 = (await call("POST", "/employees", { name: "Plain Pooja", login: { email: e2, password } }, mgr)).body.id as string;
    expect((await row(id2)).access).toBe("employee");
    expect((await call("PUT", `/employees/${id2}/login`, { email: e2, password, role: "manager" }, mgr)).status).toBe(403);
    expect((await call("PUT", `/employees/${id2}/login`, { email: e2, password: "pooja-password-2" }, mgr)).status).toBe(204);
    expect((await call("PUT", `/employees/${id2}/login`, { email: e2, password, role: "salesperson" })).status).toBe(204);
    expect((await row(id2)).access).toBe("salesperson");
    expect((await call("PUT", `/employees/${id2}/login`, { email: e2, password: "stolen-password-1" }, mgr)).status).toBe(403);

    // a change under Users shows on the employee; removing the user leaves the employee without a login
    const uid = (await row(id2)).userId!;
    expect((await call("PATCH", `/members/${uid}`, { role: "accountant" })).status).toBe(200);
    expect((await row(id2)).access).toBe("accountant");
    expect((await call("DELETE", `/members/${uid}`)).status).toBe(204);
    expect(await row(id2)).toMatchObject({ loginEmail: null, access: null, userId: null });
    // taking a manager's login away really ends their access
    expect((await call("DELETE", `/employees/${id}/login`)).status).toBe(204);
    expect((await call("GET", "/parties", undefined, mgr)).status).toBeGreaterThanOrEqual(401);
  });
  it("a role the company makes opens exactly what it names, for an employee's login, a user and an invite", async () => {
    const signIn = async (email: string, pw: string) => {
      const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password: pw } });
      return { token: (await api.call<{ accessToken: string }>("POST", `/teams/${o.teamId}/switch`, { token: li.body.accessToken })).body.accessToken, teamId: o.teamId };
    };
    const password = "cashier-password-1", mgr = await api.joinTeam(o, "rolemgr", "manager");
    // the owner and managers make roles; nobody else does
    expect((await call("POST", "/roles", { name: "Cashier", access: { payments: "create" } }, sales)).status).toBe(403);
    const draft = (await call("POST", "/roles", { name: "Draft", access: { payments: "create" } }, mgr)).body.id as string;
    expect((await call("PUT", `/roles/${draft}`, { name: "Draft 2", access: { sales: "view" } }, mgr)).status).toBe(200);
    expect((await call("DELETE", `/roles/${draft}`, undefined, mgr)).status).toBe(204);
    expect((await call("POST", "/roles", { name: "Manager", access: { payments: "create" } })).status).toBe(400);
    expect((await call("POST", "/roles", { name: "Sneaky", access: { team: "full" } })).status).toBe(400);
    const role = (await call("POST", "/roles", { name: "Cashier", access: { payments: "create" } })).body.id as string;
    expect((await call("POST", "/roles", { name: "cashier", access: { sales: "view" } })).status).toBe(409);
    expect((await call("GET", "/roles", undefined, mgr)).body).toEqual([{ id: role, name: "Cashier", access: { payments: "create", parties: "view", masters: "view" }, people: 0 }]);

    const email = api.uniqueEmail("cash"), emp = (await call("POST", "/employees", { name: "Cash Chetan", role: "Cashier", login: { email, password, role } })).body.id as string;
    expect((await call<EmployeeList>("GET", "/employees")).body.rows.find((r) => r.id === emp)).toMatchObject({ access: role, accessName: "Cashier" });
    const me = await signIn(email, password), get = async (p: string) => (await call("GET", p, undefined, me)).status;
    expect([await get("/parties"), await get("/accounts/balances"), await get("/employees"), await get("/users"), await get("/company")]).toEqual([200, 200, 403, 403, 403]);
    expect((await call("POST", "/parties", { name: "Nope", kinds: ["customer"] }, me)).status).toBe(403);
    expect((await call("POST", "/roles", { name: "Mine", access: { hr: "full" } }, me)).status).toBe(403);
    expect((await api.call<{ id: string }[]>("GET", "/teams", { token: me.token })).body[0]).toMatchObject({ role: "custom", roleName: "Cashier", punches: true, access: { payments: "create" } });

    // once someone has it, changing it is for the owner
    expect((await call("PUT", `/roles/${role}`, { name: "Cashier", access: { hr: "full" } }, mgr)).status).toBe(403);
    // a change to the role counts from the next request, for everyone who has it
    expect((await call("PUT", `/roles/${role}`, { name: "Cashier", access: { hr: "view" } })).status).toBe(200);
    expect([await get("/employees"), await get("/parties")]).toEqual([200, 403]);

    // Users shows its name; a manager cannot change it, the owner can, both ways
    const uid = (await call<{ id: string; name: string; role: string; roleName: string }[]>("GET", "/users")).body.find((u) => u.name === "Cash Chetan")!;
    expect(uid).toMatchObject({ role, roleName: "Cashier" });
    expect((await call("DELETE", `/roles/${role}`)).status).toBe(409);
    expect((await call("PATCH", `/members/${uid.id}`, { role: "manager" }, mgr)).status).toBe(403);
    expect((await call("PATCH", `/members/${uid.id}`, { role: "employee" })).body.role).toBe("employee");
    expect(await get("/employees")).toBe(403);
    expect((await call("PATCH", `/members/${uid.id}`, { role })).body).toMatchObject({ role, roleName: "Cashier" });

    // an invite carries it; another company's role is refused
    const guest = await api.newUser("roleguest"), inv = await call("POST", "/users", { name: "Guest", email: guest.email, role });
    expect(inv.status).toBe(201);
    expect((await api.call("POST", "/invites/accept", { token: guest.token, body: { token: new URL(inv.body.link).searchParams.get("token") } })).status).toBe(200);
    expect((await call("GET", "/roles")).body[0].people).toBe(2);
    const theirs = (await call("POST", "/roles", { name: "Theirs", access: { sales: "full" } }, other)).body.id as string;
    expect((await call("PATCH", `/members/${uid.id}`, { role: theirs })).status).toBe(400);
    expect((await call("PUT", `/roles/${theirs}`, { name: "Taken", access: { sales: "view" } })).status).toBe(404);
    expect((await call("GET", "/roles")).body).toHaveLength(1);

    // free of people, it can go
    for (const u of (await call("GET", "/users")).body as { id: string; role: string }[]) if (u.role === role) expect((await call("DELETE", `/members/${u.id}`)).status).toBe(204);
    expect((await call("DELETE", `/roles/${role}`)).status).toBe(204);
  });
  it("an approved leave stops punching in", async () => {
    const id = (await call("POST", "/employees", { name: "Leave Lalit", basic: 12000, joinedOn: "2026-01-01" })).body.id as string;
    const email = api.uniqueEmail("lalit");
    await call("PUT", `/employees/${id}/login`, { email, password: "lalit-password-1" });
    const li = await api.call<{ accessToken: string }>("POST", "/auth/login", { body: { email, password: "lalit-password-1" } });
    const me = { token: (await api.call<{ accessToken: string }>("POST", `/teams/${o.teamId}/switch`, { token: li.body.accessToken })).body.accessToken, teamId: o.teamId };
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const l = await call("POST", "/leave-requests", { employeeId: id, type: "casual", fromDate: today, toDate: today });
    await call("POST", `/leave-requests/${l.body.id}/decision`, { status: "approved" });
    expect((await call("GET", "/me/attendance", undefined, me)).body.status).toBe("leave");
    expect((await call("POST", "/me/attendance/punch", { kind: "in" }, me)).status).toBe(409);
  });
});

describe("Shop attendance link: name + PIN + selfie, no account", () => {
  const selfie = "data:image/jpeg;base64,/9j/4AAQSkZJRgABAQ==";
  it("the owner makes a link and PINs; staff punch from it with a selfie; wrong PINs lock; a new link kills the old one", async () => {
    const id = (await call("POST", "/employees", { name: "Link Lakhan", phone: "9123400077", basic: 9000, joinedOn: "2026-01-01" })).body.id as string;
    expect((await call("PUT", `/employees/${id}/pin`, { pin: "12" })).status).toBe(400);
    expect((await call("PUT", `/employees/${id}/pin`, { pin: "4821" }, sales)).status).toBe(403);
    expect((await call("PUT", `/employees/${id}/pin`, { pin: "4821" })).status).toBe(204);
    expect((await call("POST", "/punch-link", {}, sales)).status).toBe(403);
    const key = (await call("POST", "/punch-link", {})).body.key as string;
    expect((await call("GET", "/punch-link")).body.key).toBe(key);

    const page = (await api.call("GET", `/public/punch/${key}`)).body;
    // The page lists no staff: the person is found by phone number, and only then is the name shown.
    expect(page).toEqual({ team: expect.any(String) });
    expect(JSON.stringify(page)).not.toMatch(/Link Lakhan|basic|hash/i);
    expect((await api.call("POST", `/public/punch/${key}/find`, { body: { phone: "9123400077" } })).body).toEqual({ id, name: "Link Lakhan" });
    expect((await api.call("POST", `/public/punch/${key}/find`, { body: { phone: "9000000000" } })).status).toBe(400);
    expect((await api.call("GET", "/public/punch/not-a-real-key")).status).toBe(404);

    const go = (kind: string | undefined, pin = "4821", photo: string | null = selfie) => api.call("POST", `/public/punch/${key}`, { body: { employeeId: id, pin, kind, photo } });
    expect((await go(undefined, "0000")).status).toBe(400);                         // wrong PIN
    expect((await go("in", "4821", null)).status).toBe(400);                   // no selfie
    expect((await go(undefined)).body.status).toBe("not_in");                       // PIN check only
    expect((await go("in")).body.status).toBe("working");
    expect((await go("break_start")).body.status).toBe("on_break");
    expect((await go("out")).status).toBe(409);
    expect((await go("break_end")).body.status).toBe("working");
    expect((await go("out")).body.status).toBe("out");
    // owner sees it as a punch from the link, with the selfie, and payroll counts the day
    expect((await call<{ id: string; status: string; mark: string }[]>("GET", "/attendance/today")).body.find((r) => r.id === id)).toMatchObject({ status: "out", mark: "P" });
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const ph = (await call("GET", `/employees/${id}/punch-photos?day=${today}`)).body as { kind: string; photoId: string | null }[];
    expect(ph.map((p) => p.kind)).toEqual(["in", "break_start", "break_end", "out"]);
    // photos are served by id as JPEG bytes, not inlined in the JSON
    expect(ph.every((p) => !!p.photoId)).toBe(true);
    const img = await api.app.inject({ method: "GET", url: `/teams/${o.teamId}/attendance/punch/${ph[0]!.photoId}/photo`, headers: { authorization: `Bearer ${o.token}` } });
    expect(img.statusCode).toBe(200);
    expect(img.headers["content-type"]).toMatch(/image\/jpeg/);
    const board = JSON.stringify((await call("GET", "/attendance/today")).body);
    expect(board).not.toMatch(/data:image/);
    expect((await call("GET", `/employees/${id}/punch-photos?day=${today}`, undefined, other)).status).toBeGreaterThanOrEqual(400);

    // five wrong PINs lock the person, even for the right PIN
    const id2 = (await call("POST", "/employees", { name: "Link Locked", basic: 9000 })).body.id as string;
    await call("PUT", `/employees/${id2}/pin`, { pin: "1111" });
    for (let i = 0; i < 5; i++) expect((await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id2, pin: "2222" } })).status).toBe(400);
    const locked = await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id2, pin: "1111" } });
    expect(locked.status).toBe(400);
    expect(JSON.stringify(locked.body)).toMatch(/Too many wrong PINs/);

    // a PIN is required: with none set, the link refuses the punch until the owner sets one
    const id3 = (await call("POST", "/employees", { name: "Link NoPin", phone: "9123400078", basic: 9000 })).body.id as string;
    expect((await api.call("POST", `/public/punch/${key}/find`, { body: { phone: "9123400078" } })).body).toEqual({ id: id3, name: "Link NoPin" });
    expect((await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id3, kind: "in" } })).status).toBe(400);
    const noPin = await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id3, kind: "in", photo: selfie } });
    expect(noPin.status).toBe(400); expect(JSON.stringify(noPin.body)).toMatch(/No PIN is set/);
    await call("PUT", `/employees/${id3}/pin`, { pin: "3333" });
    expect((await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id3, kind: "in", photo: selfie, pin: "3333" } })).body.status).toBe("working");
    expect((await call("GET", `/employees/${id3}/attendance-log?month=${today.slice(0, 7)}`)).body.rows[0]).toMatchObject({ mark: "P" });
    // someone who has a PIN cannot skip it
    expect((await api.call("POST", `/public/punch/${key}`, { body: { employeeId: id, kind: "in", photo: selfie } })).status).toBe(400);

    // a new link replaces the old; stopping it closes it
    const key2 = (await call("POST", "/punch-link", {})).body.key as string;
    expect(key2).not.toBe(key);
    expect((await api.call("GET", `/public/punch/${key}`)).status).toBe(404);
    expect((await api.call("GET", `/public/punch/${key2}`)).status).toBe(200);
    expect((await call("DELETE", "/punch-link")).status).toBe(204);
    expect((await api.call("GET", `/public/punch/${key2}`)).status).toBe(404);
  });
});
