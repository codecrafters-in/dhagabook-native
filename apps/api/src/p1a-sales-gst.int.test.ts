import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { gstinCheckChar, type AgeingRow, type SalesDoc } from "@dhagabook/shared";
import { Db } from "./db/db.service";
import { HrService } from "./hr/hr.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body });
const g = (b14: string) => b14 + gstinCheckChar(b14);
let godown: string, v: string, ph = 9500000010;
const party = async (name: string, extra: object = {}, kinds = ["customer"]) => (await call("POST", "/parties", { name, kinds, phone: String(ph++), ...extra })).body.id as string;
const invoice = (partyId: string, lines: object[], extra: object = {}) => call<SalesDoc>("POST", "/sales/invoices", { partyId, godownId: godown, lines, ...extra });
const line = (qty: number, rate: number, taxPct = 5) => ({ variantId: v, qty, rate, taxPct });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("p1a");
  await call("PUT", "/company", { legalName: "Surat Textiles", gstin: g("24AABCU9603R1Z"), address: "1 Ring Road", city: "Surat", state: "Gujarat", pincode: "395003" });
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  v = (await call("POST", "/products", { designNo: "P1A-1", name: "Cloth", hsn: "5208", sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100000 }] });
});
afterAll(async () => { await api.app.close(); });

describe("P1 sales and GST fixes", () => {
  it("gst-021: a line with a rate that is not a GST slab (13%, 7.5%) is refused", async () => {
    const p = await party("Slab Buyer");
    for (const bad of [13, 7.5, 99]) expect((await invoice(p, [line(1, 100, bad)])).status).toBe(400);
    for (const ok of [0, 5, 12, 18, 28]) expect((await invoice(p, [line(1, 100, ok)])).status).toBe(201);
  });

  it("gst-037: an HSN of 2 or 5 digits is refused, 4, 6 and 8 are accepted", async () => {
    const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
    const make = (n: number, hsn: string) => call("POST", "/products", { designNo: `H-${n}`, name: `H ${n}`, hsn, sizeIds: [sizes[0]!.id] });
    expect((await make(1, "12")).status).toBe(400);
    expect((await make(2, "99999")).status).toBe(400);
    for (const [i, h] of ["5208", "520811", "52081110"].entries()) expect((await make(10 + i, h)).status).toBe(201);
  });

  it("gst-023: three part credit notes add up to the invoice total, so nothing is left outstanding", async () => {
    const p = await party("Return Buyer");
    const inv = (await invoice(p, [line(3, 72.33, 5)])).body; // total is rounded to a whole rupee
    expect(inv.total % 1).toBe(0);
    for (let i = 0; i < 3; i++) {
      const r = await call<SalesDoc>("POST", `/sales/docs/${inv.id}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: v, qty: 1 }] });
      expect(r.status).toBe(201);
    }
    const after = (await call<SalesDoc>("GET", `/sales/docs/${inv.id}`)).body;
    expect(after.outstanding).toBe(0);
    const notes = after.related.filter((x) => x.kind === "credit_note");
    expect(notes).toHaveLength(3);
    expect(Math.round(notes.reduce((a, n) => a + n.total, 0) * 100) / 100).toBe(inv.total);
  });

  it("gst-029: the same vendor bill number from the same vendor cannot be entered twice", async () => {
    const vendor = await party("Dup Vendor", { gstin: g("24AAACT1234A1Z") }, ["vendor"]);
    const bill = (no: string) => call("POST", "/purchase/bills", { partyId: vendor, godownId: godown, vendorBillNo: no, lines: [line(1, 100, 5)] });
    expect((await bill("AUD-DUP-1")).status).toBe(201);
    const again = await bill(" aud-dup-1 ");
    expect(again.status).toBe(409);
    expect(JSON.stringify(again.body)).toMatch(/already entered/);
    expect((await bill("AUD-DUP-2")).status).toBe(201);
  });

  it("gst-024: GSTR-1 shows a customer with no state as the seller's own state, not 'Not set'", async () => {
    const p = await party("No State");
    const d = (await invoice(p, [line(10, 100, 5)])).body;
    expect(d).toMatchObject({ cgst: 25, sgst: 25, igst: 0 });
    const month = new Date().toISOString().slice(0, 7);
    const g = (await call<{ b2c: { place: string }[]; invoices: { number: string; place: string }[] }>("GET", `/reports/gstr1?month=${month}`)).body;
    expect(g.invoices.find((x) => x.number === d.number)!.place).toBe("24-Gujarat");
    expect(g.b2c.some((r) => r.place === "Not set")).toBe(false);
  });

  it("gst-025: ageing as on an earlier date leaves out later invoices, payments and notes", async () => {
    const p = await party("Ageing Buyer");
    await invoice(p, [line(10, 100, 0)]); // dated today
    const on = async (d: string) => ((await call<AgeingRow[]>("GET", `/reports/ageing?type=receivable&book=gst&asOf=${d}`)).body.find((x) => x.partyId === p))?.total ?? 0;
    expect(await on("2020-01-01")).toBe(0);
    expect(await on("2099-01-01")).toBe(1000);
  });

  it("mna-002: Home reports the credit notes of the day next to the invoice count", async () => {
    const p = await party("Home Buyer");
    const inv = (await invoice(p, [line(10, 100, 0)])).body;
    await call("POST", `/sales/docs/${inv.id}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: v, qty: 2 }] });
    const d = (await call<{ returnsToday: { count: number; amount: number } }>("GET", "/reports/dashboard?book=gst")).body;
    expect(d.returnsToday.count).toBeGreaterThanOrEqual(1);
    expect(d.returnsToday.amount).toBeGreaterThanOrEqual(200);
    const so = (await call<SalesDoc>("POST", "/sales/docs", { kind: "order", partyId: p, lines: [line(1, 10, 0)] })).body;
    expect(so.status).toBe("confirmed");
    const t = (await call<{ todo: { ordersToPack: number; drafts: number; ewayPending: number } }>("GET", "/reports/dashboard?book=gst")).body.todo;
    expect(t.ordersToPack).toBeGreaterThanOrEqual(1);
    expect(t.drafts).toBeGreaterThanOrEqual(0); expect(t.ewayPending).toBeGreaterThanOrEqual(0);
  });

  it("gst-030: Home lists the newest invoices by when they were made, not by their document date", async () => {
    const p = await party("Future Buyer");
    const fut = (await invoice(p, [line(1, 100, 0)], { date: "2030-01-01" })).body;
    const now = (await invoice(p, [line(1, 101, 0)])).body;
    const d = (await call<{ recent: { id: string }[] }>("GET", "/reports/dashboard?book=gst")).body;
    expect(d.recent[0]!.id).toBe(now.id);
    expect(d.recent.map((r) => r.id)).toContain(fut.id);
  });
});

describe("P1 data fixes", () => {
  it("data-028: the same expense or account transfer posted twice at once is saved only once", async () => {
    await call("POST", "/accounts", { name: "Till", kind: "cash", book: "gst", openingAmount: 0 });
    await call("POST", "/accounts", { name: "Bank", kind: "bank", book: "gst", openingAmount: 0 });
    const accts = (await call("GET", "/accounts")).body as { id: string; book: string; kind: string }[];
    const acc = accts.find((a) => a.book === "gst")!;
    const body = { accountId: acc.id, category: "Tea", amount: 123, note: "double tap", mode: "cash", paidTo: "" };
    const [a, b] = await Promise.all([call("POST", "/expenses", body), call("POST", "/expenses", body)]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const tr = { fromAccountId: acc.id, toAccountId: accts.find((x) => x.id !== acc.id && x.book === "gst")?.id ?? acc.id, amount: 5, note: "dbl" };
    if (tr.toAccountId !== acc.id) { const [c, d] = await Promise.all([call("POST", "/account-transfers", tr), call("POST", "/account-transfers", tr)]); expect([c.status, d.status].sort()).toEqual([201, 409]); }
  });

  it("data-033: the health check says whether real email is set up", async () => {
    const h = await api.call<{ status: string; mail: string }>("GET", "/health");
    expect(h.body.status).toBe("ok");
    expect(["ready", "not-configured"]).toContain(h.body.mail);
  });

  it("data-039: punching drops selfies older than 60 days for that company and keeps the punch", async () => {
    const eid = (await call("POST", "/employees", { name: "Selfie Staff" })).body.id as string;
    const admin = new Client({ connectionString: process.env.TEST_ADMIN_URL }); await admin.connect();
    try {
      await admin.query("INSERT INTO attendance_events (team_id, employee_id, day, kind, source, photo, at) VALUES ($1,$2,current_date - 90,'in','link',$3, now() - interval '90 days'), ($1,$2,current_date - 1,'in','link',$3, now() - interval '1 day')", [o.teamId, eid, Buffer.from("fake")]);
      const hr = api.app.get(HrService), db = api.app.get(Db);
      const n = await db.tenant({ userId: o.userId, teamId: o.teamId, email: null }, () => hr.dropOldPhotos());
      expect(n).toBe(1);
      const rows = (await admin.query("SELECT photo IS NULL AS gone FROM attendance_events WHERE employee_id = $1 ORDER BY at", [eid])).rows;
      expect(rows.map((x) => x.gone)).toEqual([true, false]);
    } finally { await admin.end(); }
  });
});

describe("gst-016: service and charge items", () => {
  it("a freight charge is billed with no stock, and cancelling the invoice puts back only the goods", async () => {
    const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
    const svc = (await call("POST", "/products", { designNo: "FRT-1", name: "Freight charge", hsn: "9965", isService: true, sizeIds: [sizes[0]!.id] })).body;
    expect(svc.isService).toBe(true);
    const sv = svc.variants[0].id as string;
    const p = await party("Freight Buyer");
    const stockOf = async (id: string) => ((await call("GET", `/stock/levels?godownId=${godown}&limit=200`)).body.items.find((i: { variantId: string }) => i.variantId === id)?.qty ?? 0) as number;
    const goodsBefore = await stockOf(v);
    const inv = await invoice(p, [line(2, 100, 5), { variantId: sv, qty: 1, rate: 50, taxPct: 18 }]);
    expect(inv.status).toBe(201);
    expect(await stockOf(sv)).toBe(0);
    expect(await stockOf(v)).toBe(goodsBefore - 2);
    const only = await invoice(p, [{ variantId: sv, qty: 1, rate: 50, taxPct: 18 }]);
    expect(only.status).toBe(201);
    expect((await call("POST", `/sales/docs/${inv.body.id}/cancel`, { reason: "test cancel" })).status).toBe(200);
    expect(await stockOf(sv)).toBe(0);
    expect(await stockOf(v)).toBe(goodsBefore);
    expect((await call("POST", `/sales/docs/${only.body.id}/cancel`, { reason: "test cancel" })).status).toBe(200);
    const ir = await call<{ variantId: string; service?: boolean }[]>("GET", "/sales/items?q=Freight"); const item = ir.body.find((x) => x.variantId === sv);
    expect(item?.service).toBe(true);
  });
});

describe("sales-043: the invoice lists the receipts that paid it", () => {
  it("shows each receipt with its amount, date and mode", async () => {
    await call("POST", "/accounts", { name: "Till 2", kind: "cash", book: "gst", openingAmount: 0 });
    const acc = ((await call("GET", "/accounts")).body as { id: string; book: string; kind: string }[]).find((a) => a.book === "gst" && a.kind === "cash")!;
    const p = await party("Receipt Buyer");
    const inv = (await invoice(p, [line(10, 100, 0)])).body;
    for (const amt of [300, 200]) {
      const r = await api.app.inject({ method: "POST", url: `/teams/${o.teamId}/payments`, headers: { authorization: `Bearer ${o.token}`, "idempotency-key": `p1a-${amt}-abcdefghijkl` }, payload: { kind: "receipt", mode: "upi", partyId: p, accountId: acc.id, book: "gst", amount: amt, againstId: inv.id } });
      expect(r.statusCode).toBe(201);
    }
    const d = (await call<SalesDoc>("GET", `/sales/docs/${inv.id}`)).body;
    expect(d.payments.map((x) => x.amount)).toEqual([300, 200]);
    expect(d.payments[0]).toMatchObject({ mode: "upi" });
    expect(d.payments[0]!.number).toMatch(/^RC/);
  });
});

describe("mna-052: a reason is optional for a quotation but still needed for an invoice", () => {
  it("cancels a quotation with no reason; an invoice without one is refused", async () => {
    const p = await party("Quote Buyer");
    const q = (await call<SalesDoc>("POST", "/sales/docs", { kind: "quotation", partyId: p, lines: [line(1, 100, 5)] })).body;
    const c = await call<SalesDoc>("POST", `/sales/docs/${q.id}/cancel`, {});
    expect(c.status).toBe(200);
    expect(c.body.status).toBe("cancelled");
    const inv = (await invoice(p, [line(1, 100, 5)])).body;
    expect((await call("POST", `/sales/docs/${inv.id}/cancel`, {})).status).toBe(400);
    expect((await call("POST", `/sales/docs/${inv.id}/cancel`, { reason: "ok" })).status).toBe(400);
    expect((await call("POST", `/sales/docs/${inv.id}/cancel`, { reason: "wrong party" })).status).toBe(200);
  });
});

describe("gst-032: sales and purchase registers", () => {
  it("lists each bill with its tax split and takes credit notes off the totals", async () => {
    const p = await party("Register Buyer", { gstin: g("27AABCU9603R1Z") });
    const inv = (await invoice(p, [line(10, 100, 12)])).body; // inter-state: IGST 120
    await call("POST", `/sales/docs/${inv.id}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: v, qty: 5 }] });
    const month = new Date().toISOString().slice(0, 7);
    const r = (await call<{ rows: { number: string; kind: string; igst: number; taxable: number; gstin: string }[]; totals: { igst: number } }>("GET", `/reports/register?side=sales&from=${month}-01&to=2099-12-31&book=gst`)).body;
    const mine = r.rows.filter((x) => x.gstin === g("27AABCU9603R1Z"));
    expect(mine.map((x) => x.kind)).toEqual(["invoice", "credit_note"]);
    expect(mine[0]).toMatchObject({ igst: 120, taxable: 1000 });
    expect(mine[1]).toMatchObject({ igst: -60, taxable: -500 });
    const pr = (await call<{ rows: { kind: string }[] }>("GET", `/reports/register?side=purchase&from=${month}-01&to=2099-12-31`)).body;
    expect(pr.rows.every((x) => x.kind === "bill" || x.kind === "debit_note")).toBe(true);
    expect((await call("GET", "/reports/register?side=other")).status).toBe(404);
  });
});
