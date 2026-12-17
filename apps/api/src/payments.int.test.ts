import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AccountBalance, AgeingRow, DayEntries, LedgerRow, OpenBill, PaymentInfo } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = (t = o) => `/teams/${t.teamId}`;
type Named = { id: string; name: string };
let godown: string, vS: string, cash: string, chCash: string, bank: string;
let ph = 8_000_000_000;
const post = <R = any>(path: string, body: unknown, t: { token: string; teamId?: string } = o, headers?: Record<string, string>) => api.app.inject({ method: "POST", url: `${T()}${path}`, headers: { authorization: `Bearer ${t.token}`, ...headers }, payload: (body ?? {}) as object }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R })); // eslint-disable-line @typescript-eslint/no-explicit-any
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
let n = 0;
const key = () => `pay-${Date.now()}-${n++}-abcdefgh`;
const newParty = async (name = "P") => (await post("/parties", { name: `${name} ${++ph}`, kinds: ["customer", "vendor"], phone: String(ph) })).body.id as string;
const opening = (partyId: string, amount: number, billDate: string, book = "gst", type = "receivable") => post(`/parties/${partyId}/openings`, { book, type, amount, billDate, ref: `B-${amount}` });
const receive = (partyId: string, amount: number, extra: object = {}) => post<PaymentInfo>("/payments", { partyId, accountId: cash, amount, ...extra }, o, { "idempotency-key": key() });
const bills = async (partyId: string, book = "gst") => (await get<OpenBill[]>(`/parties/${partyId}/open-bills?book=${book}`)).body;
const ledger = async (partyId: string, book = "gst") => (await get<{ rows: LedgerRow[]; closing: number }>(`/parties/${partyId}/ledger?book=${book}`)).body;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("pay");
  const sizes = Object.fromEntries((await get<Named[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<Named[]>("/masters/godowns")).body[0]!.id;
  const p = await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["36 inch"]] });
  vS = p.body.variants[0].id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: vS, qty: 1000 }] });
  const accs = (name: string, kind: string, book: string, openingAmount = 0) => post("/accounts", { name, kind, book, openingAmount });
  await accs("Cash", "cash", "gst", 1000); await accs("CH cash", "cash", "ch", 500); await accs("Bank", "bank", "gst", 0);
  const list = (await get<{ id: string; name: string }[]>("/accounts")).body;
  cash = list.find((a) => a.name === "Cash")!.id; chCash = list.find((a) => a.name === "CH cash")!.id; bank = list.find((a) => a.name === "Bank")!.id;
});
afterAll(async () => { await api.app.close(); });

describe("receive payment, oldest first (S7-AT-01, S7-TC-01, BC1)", () => {
  it("₹5,000 against three bills clears the oldest fully, the next fully, and part of the third", async () => {
    const p = await newParty("Oldest");
    await opening(p, 2000, "2026-01-01"); await opening(p, 1500, "2026-02-01"); await opening(p, 3000, "2026-03-01");
    const r = await receive(p, 5000);
    expect(r.status).toBe(201);
    expect(r.body.allocations.map((a) => a.amount)).toEqual([2000, 1500, 1500]);
    expect(r.body.advanceLeft).toBe(0);
    expect((await bills(p)).map((b) => b.outstanding)).toEqual([1500]);
    expect(r.body.number).toMatch(/^RC-\d{4}$/);
  });

  it("an invoice and an opening bill are cleared together in date order", async () => {
    const p = await newParty("Mixed");
    await opening(p, 1000, "2020-01-01");
    const inv = (await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 2, rate: 1000, taxPct: 0 }] })).body;
    expect(inv.total).toBe(2000);
    const r = await receive(p, 1500);
    expect(r.body.allocations.map((a) => [a.target, a.amount])).toEqual([["opening", 1000], ["invoice", 500]]);
    expect((await bills(p))[0]).toMatchObject({ target: "invoice", outstanding: 1500 });
  });

  it("paying from an invoice settles that invoice first, even when an older opening balance exists", async () => {
    const p = await newParty("FromInvoice");
    await opening(p, 5000, "2020-01-01");
    const inv = (await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 1000, taxPct: 0 }] })).body;
    const r = await receive(p, 291, { againstId: inv.id });
    expect(r.body.allocations.map((a) => [a.target, a.amount])).toEqual([["invoice", 291]]);
    const r2 = await receive(p, 1000, { againstId: inv.id }); // money beyond the chosen invoice stays an advance unless the user asks for the older dues
    expect(r2.body.allocations.map((a) => [a.target, a.amount])).toEqual([["invoice", 709]]);
    expect(r2.body.advanceLeft).toBe(291);
    const r3 = await receive(p, 1000, { againstId: inv.id, rest: "oldest" });
    expect(r3.body.allocations.map((a) => [a.target, a.amount])).toEqual([["opening", 1000]]);
  });
  it("the same Idempotency-Key sent five times at once makes one payment", async () => {
    const p = await newParty("Idem"); await opening(p, 900, "2026-01-01");
    const k = key();
    const rs = await Promise.all(Array.from({ length: 5 }, () => post<PaymentInfo>("/payments", { partyId: p, accountId: cash, amount: 100 }, o, { "idempotency-key": k })));
    expect(new Set(rs.map((r) => r.body.id)).size).toBe(1);
    expect((await bills(p))[0]!.outstanding).toBe(800);
  });
});

describe("deductions and advances (S7-TC-02, BC2, BC3)", () => {
  it("a ₹50 kasar clears the bill, posts on its own ledger line, and does not touch the cash account", async () => {
    const p = await newParty("Kasar"); await opening(p, 1000, "2026-01-01");
    const before = (await get<AccountBalance[]>("/accounts/balances")).body.find((a) => a.id === cash)!.balance;
    const r = await receive(p, 950, { deduction: 50, deductionKind: "kasar" });
    expect(r.status).toBe(201);
    expect(await bills(p)).toEqual([]);
    const l = await ledger(p);
    expect(l.rows.map((x) => [x.kind, x.debit, x.credit])).toEqual([["opening", 1000, 0], ["receipt", 0, 950], ["kasar", 0, 50]]);
    expect(l.closing).toBe(0);
    expect((await get<AccountBalance[]>("/accounts/balances")).body.find((a) => a.id === cash)!.balance).toBe(before + 950);
    expect((await receive(p, 10, { deduction: 5 })).status).toBe(400); // says what the deduction is
  });

  it("money received before any bill stays as an advance and is used later", async () => {
    const p = await newParty("Advance");
    const adv = await receive(p, 3000);
    expect(adv.body).toMatchObject({ advanceLeft: 3000, allocations: [] });
    expect((await ledger(p)).closing).toBe(-3000);
    await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 2, rate: 1000, taxPct: 0 }] });
    expect((await post(`/parties/${p}/apply-advance?book=gst`, {})).body).toEqual({ applied: 2000 });
    expect(await bills(p)).toEqual([]);
    expect((await get<PaymentInfo>(`/payments/${adv.body.id}`)).body).toMatchObject({ advanceLeft: 1000 });
    expect((await ledger(p)).closing).toBe(-1000);
  });
});

describe("books stay apart (S7-AT-02, S7-TC-05)", () => {
  it("CH payments clear only CH bills; GST ageing never includes CH dues; the account must match the book", async () => {
    const p = await newParty("Books");
    await opening(p, 1000, "2026-01-01", "gst"); await opening(p, 4000, "2026-01-01", "ch");
    expect((await receive(p, 500, { book: "ch" })).status).toBe(400); // GST cash account on a CH payment
    const r = await post<PaymentInfo>("/payments", { partyId: p, accountId: chCash, book: "ch", amount: 1000 }, o, { "idempotency-key": key() });
    expect(r.status).toBe(201);
    expect((await bills(p, "gst"))[0]!.outstanding).toBe(1000);
    expect((await bills(p, "ch"))[0]!.outstanding).toBe(3000);
    const gst = (await get<AgeingRow[]>("/reports/ageing?type=receivable&book=gst&asOf=2099-01-01")).body.find((x) => x.partyId === p)!;
    expect(gst.total).toBe(1000);
    const ch = (await get<AgeingRow[]>("/reports/ageing?type=receivable&book=ch&asOf=2099-01-01")).body.find((x) => x.partyId === p)!;
    expect(ch.total).toBe(3000);
  });

  it("a member without the CH right cannot see or make CH payments or ledgers", async () => {
    const p = await newParty("NoCh"); await opening(p, 700, "2026-01-01", "ch");
    const clerk = await api.joinTeam(o, "payclerk", "salesperson");
    expect((await post("/payments", { partyId: p, accountId: chCash, book: "ch", amount: 100 }, clerk)).status).toBe(403);
    expect((await api.call("GET", `${T()}/parties/${p}/ledger?book=ch`, { token: clerk.token })).status).toBe(403);
    expect((await api.call("GET", `${T()}/parties/${p}/open-bills?book=ch`, { token: clerk.token })).status).toBe(403);
    expect((await get<{ id: string }[]>("/accounts/balances", clerk)).body.some((a) => a.id === chCash)).toBe(false);
    expect((await post("/payments", { partyId: p, accountId: cash, amount: 100 }, clerk)).status).toBe(201); // GST is fine (advance)
  });
});

describe("edit receipt details", () => {
  it("fixes date, mode, reference and note without moving the amount or the bills", async () => {
    const p = await newParty("Edit"); await opening(p, 500, "2026-01-01");
    const r = (await receive(p, 500)).body;
    const put = (body: unknown) => api.app.inject({ method: "PUT", url: `${T()}/payments/${r.id}`, headers: { authorization: `Bearer ${o.token}` }, payload: body as object }).then((x) => ({ status: x.statusCode, body: x.body ? JSON.parse(x.body) : undefined }));
    const res = await put({ date: "2026-01-05", mode: "upi", reference: "UTR123", note: "fixed", accountId: cash });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ date: "2026-01-05", mode: "upi", reference: "UTR123", note: "fixed", amount: 500 });
    expect(await bills(p)).toEqual([]);
    expect((await put({ date: "2026-01-05", mode: "cheque", reference: "", note: "", accountId: cash })).status).toBe(400);
    await post(`/payments/${r.id}/cancel`, { reason: "entered twice" });
    expect((await put({ date: "2026-01-05", mode: "cash", reference: "", note: "", accountId: cash })).status).toBe(409);
  });
});

describe("cancel (S7-TC-03)", () => {
  it("cancelling a payment restores the bills; a clerk cannot cancel; the reason is required", async () => {
    const p = await newParty("Cancel"); await opening(p, 1000, "2026-01-01");
    const r = (await receive(p, 1000)).body;
    expect(await bills(p)).toEqual([]);
    const clerk = await api.joinTeam(o, "cclerk", "salesperson");
    expect((await post(`/payments/${r.id}/cancel`, { reason: "mistake" }, clerk)).status).toBe(403);
    expect((await post(`/payments/${r.id}/cancel`, { reason: "" })).status).toBe(400);
    expect((await post(`/payments/${r.id}/cancel`, { reason: "entered twice" })).body).toMatchObject({ status: "cancelled" });
    expect((await bills(p))[0]!.outstanding).toBe(1000);
    expect((await post(`/payments/${r.id}/cancel`, { reason: "again again" })).status).toBe(409);
    expect((await ledger(p)).closing).toBe(1000);
  });
});

describe("ledger invariants (S7-AT-03, S7-TC-04)", () => {
  it("for random scenarios, closing = bills − payments − deductions, and open bills add up to a positive closing", async () => {
    for (let i = 0; i < 12; i++) {
      const p = await newParty("Rand");
      let expected = 0;
      for (let k = 0; k < 1 + (i % 4); k++) { const a = 100 + Math.floor(Math.random() * 900); await opening(p, a, `2026-0${1 + k}-15`); expected += a; }
      if (i % 3 === 0) { const inv = (await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 321.5, taxPct: 0 }] })).body; expected += inv.total; }
      for (let k = 0; k < i % 3; k++) { const a = 50 + Math.floor(Math.random() * 400), d = k === 1 ? 7 : 0; await receive(p, a, d ? { deduction: d, deductionKind: "vatav" } : {}); expected -= a + d; }
      const l = await ledger(p);
      expect(l.closing).toBeCloseTo(expected, 2);
      const open = (await bills(p)).reduce((s, b) => s + b.outstanding, 0);
      if (expected > 0) expect(open).toBeCloseTo(expected, 2); else expect(open).toBe(0);
    }
  });
});

describe("cash, bank, expenses, transfers, day book (S7.2, BC4)", () => {
  it("the day book movements tie to the account balances", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const before = (await get<AccountBalance[]>("/accounts/balances")).body;
    const p = await newParty("DayBook"); await opening(p, 400, "2026-01-01");
    await receive(p, 400);
    expect((await post("/expenses", { accountId: cash, category: "Tea", amount: 60 })).status).toBe(201);
    expect((await post("/account-transfers", { fromAccountId: cash, toAccountId: bank, amount: 100 })).status).toBe(201);
    expect((await post("/account-transfers", { fromAccountId: cash, toAccountId: cash, amount: 1 })).status).toBe(400);
    const db = (await get<DayEntries>(`/reports/day-book?from=${today}&to=${today}&book=gst`)).body;
    const after = (await get<AccountBalance[]>("/accounts/balances")).body;
    for (const id of [cash, bank]) {
      const net = db.rows.filter((r) => r.accountId === id).reduce((s, r) => s + r.inAmt - r.outAmt, 0);
      const delta = after.find((a) => a.id === id)!.balance - before.find((a) => a.id === id)!.balance;
      expect(net).toBeGreaterThanOrEqual(delta - 0.001); // the day book of today also holds earlier tests' entries
    }
    expect(db.rows.some((r) => r.kind === "expense" && r.outAmt === 60)).toBe(true);
    expect(db.rows.every((r) => ["receipt", "payment", "expense", "transfer"].includes(r.kind))).toBe(true); // no invoices or bills
    const transferRows = db.rows.filter((r) => r.kind === "transfer");
    expect(transferRows.reduce((s, r) => s + r.inAmt - r.outAmt, 0)).toBe(0); // a transfer moves money, it does not create it
  });
  it("a transfer between books needs the CH right", async () => {
    const clerk = await api.joinTeam(o, "trclerk", "accountant");
    expect([400, 403]).toContain((await post("/account-transfers", { fromAccountId: cash, toAccountId: chCash, amount: 10 }, clerk)).status); // the CH account is not even visible to them
    expect((await post("/account-transfers", { fromAccountId: cash, toAccountId: chCash, amount: 10 })).status).toBe(201);
  });
});
describe("payment safety, net balance and refunds", () => {
  it("refuses a cash payment that would take the cash account below zero, an absurd amount and a far-future date", async () => {
    const v = await newParty("Safe");
    const pay = (extra: object) => post("/payments", { kind: "payment", partyId: v, accountId: cash, ...extra }, o, { "idempotency-key": key() });
    const before = (await get<AccountBalance[]>("/accounts/balances")).body.find((a) => a.id === cash)!.balance;
    const over = await pay({ amount: before + 1 });
    expect(over.status).toBe(400); expect(JSON.stringify(over.body)).toMatch(/has only/);
    expect((await pay({ amount: 2_000_000_000 })).status).toBe(400);
    const far = await receive(v, 100, { date: "2099-01-01" });
    expect(far.status).toBe(400); expect(JSON.stringify(far.body)).toMatch(/future/);
    expect((await receive(v, 100, { date: "2099-01-01", mode: "cheque", accountId: bank })).status).toBe(400);
    expect((await pay({ amount: 10 })).status).toBe(201);
    expect((await post("/payments", { kind: "payment", partyId: v, accountId: bank, amount: 999_999 }, o, { "idempotency-key": key() })).status).toBe(201); // a bank account may run an overdraft
  });

  it("the invoice-form balance nets advances and credit notes (same as the ledger), and a refund after a credit note on a paid invoice zeroes it", async () => {
    const p = await newParty("Refund");
    const inv = (await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 2, rate: 1000, taxPct: 0 }] })).body;
    await receive(p, 2000, { againstId: inv.id });
    await receive(p, 500); // an advance
    const ctxOf = async () => (await get<{ outstanding: number; refundable: number }>(`/sales/party-context?partyId=${p}`)).body;
    expect(await ctxOf()).toMatchObject({ outstanding: -500, refundable: 0 });
    expect((await ledger(p)).closing).toBe(-500);
    const cn = await post<{ id: string; total: number }>(`/sales/docs/${inv.id}/credit-note`, { reason: "Return", godownId: godown, lines: [{ variantId: vS, qty: 1 }] }, o, { "idempotency-key": key() });
    expect(cn.status).toBe(201);
    expect(await ctxOf()).toMatchObject({ outstanding: -1500, refundable: 1000 });
    expect((await ledger(p)).closing).toBe(-1500);
    const refund = (amount: number) => post<PaymentInfo>("/payments", { kind: "payment", refund: true, partyId: p, accountId: cash, amount, note: "Refund" }, o, { "idempotency-key": key() });
    expect((await refund(1001)).status).toBe(400);
    const r = await refund(1000);
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ allocations: [], advanceLeft: 0 });
    expect(await ctxOf()).toMatchObject({ outstanding: -500, refundable: 0 });
    expect((await ledger(p)).closing).toBe(-500);
    expect((await refund(1)).status).toBe(400);
    expect((await get<PaymentInfo>(`/payments/${r.body.id}`)).body.number).toMatch(/^PV-/);
  });
});
