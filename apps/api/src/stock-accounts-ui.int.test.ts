import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { BankEntry, CountDetail, ExpenseReport, PaymentItem, RollRow, StockOverview, TransferRow } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

// Stock overview, in-transit transfers, count sessions, rolls; payment modes and cheques, expense report, day book, bank matching.
let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
type Named = { id: string; name: string };
const url = (p: string) => `/teams/${o.teamId}${p}`;
const get = <R = any>(p: string) => api.call<R>("GET", url(p), { token: o.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const send = <R = any>(m: string, p: string, body?: unknown) => api.call<R>(m, url(p), { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let main: string, shop: string, v: string, cash: string, bank: string, party: string;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("ui");
  const sizes = Object.fromEntries((await get<Named[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  main = (await get<Named[]>("/masters/godowns")).body[0]!.id;
  shop = (await send("POST", "/masters/godowns", { name: "Shop", kind: "shop" })).body.id;
  v = (await send("POST", "/products", { designNo: "K-1", name: "Kurta", cost: 10, sizeIds: [Object.values(sizes)[0]] })).body.variants[0].id;
  await send("POST", "/stock/adjust", { godownId: main, reason: "Opening stock", lines: [{ variantId: v, qty: 100 }] });
  await send("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
  await send("POST", "/accounts", { name: "Bank", kind: "bank", book: "gst", openingAmount: 0 });
  const accs = (await get<Named[]>("/accounts")).body;
  cash = accs.find((a) => a.name === "Cash")!.id; bank = accs.find((a) => a.name === "Bank")!.id;
  party = (await send("POST", "/parties", { name: "Mehta", kinds: ["customer", "vendor"], phone: "9000000001" })).body.id;
});
afterAll(async () => { await api.app.close(); });

describe("stock screens", () => {
  it("overview shows value, alerts and low status", async () => {
    expect((await send("PUT", `/stock/alerts/${v}`, { below: 150 })).status).toBe(200);
    const r = (await get<StockOverview>("/stock/overview")).body;
    expect(r.kpis).toMatchObject({ stockValue: 1000, totalOnHand: 100, designs: 1, belowAlert: 1 });
    expect(r.items[0]).toMatchObject({ onHand: 100, promised: 0, free: 100, alertBelow: 150, low: true });
    expect(r.items[0]!.byGodown).toEqual([{ godown: expect.any(String), qty: 100 }]);
    expect((await get<StockOverview>("/stock/overview?below=1")).body.items).toHaveLength(1);
  });
  it("a transfer on the way leaves the source at once and arrives when received", async () => {
    const t = await send("POST", "/stock/transfer", { fromGodownId: main, toGodownId: shop, inTransit: true, lines: [{ variantId: v, qty: 30 }] });
    expect(t.status).toBe(201);
    const list = (await get<TransferRow[]>("/stock/transfers?status=transit")).body;
    expect(list[0]).toMatchObject({ number: "TR-0001", items: 1, qty: 30, status: "transit" });
    expect((await get<StockOverview>(`/stock/overview?godownId=${shop}`)).body.kpis.totalOnHand).toBe(0);
    expect((await get<StockOverview>("/stock/overview")).body.kpis.inTransit).toEqual([expect.objectContaining({ qty: 30 })]); // shown as "on the way", not lost
    expect((await send("POST", `/stock/transfers/${list[0]!.docId}/receive`)).status).toBe(200);
    expect((await get<StockOverview>("/stock/overview")).body.kpis.inTransit).toEqual([]);
    expect((await get<StockOverview>(`/stock/overview?godownId=${shop}`)).body.kpis.totalOnHand).toBe(30);
    expect((await send("POST", `/stock/transfers/${list[0]!.docId}/receive`)).status).toBe(400);
  });
  it("a count session posts only the differences", async () => {
    const c = (await send<CountDetail>("POST", "/stock/counts", { godownId: main })).body;
    expect(c.lines[0]).toMatchObject({ system: 70, counted: null });
    expect((await send("POST", "/stock/counts", { godownId: main })).status).toBe(400);
    await send("PUT", `/stock/counts/${c.id}/line`, { variantId: v, counted: 64 });
    expect((await send<CountDetail>("POST", `/stock/counts/${c.id}/post`)).body.status).toBe("posted");
    expect((await get<StockOverview>(`/stock/overview?godownId=${main}`)).body.kpis.totalOnHand).toBe(64);
  });
  it("rolls get a number, can add to stock, and change status", async () => {
    const r = (await send<RollRow>("POST", "/rolls", { variantId: v, godownId: shop, length: 90 })).body;
    expect(r).toMatchObject({ number: "R-10001", length: 90, status: "free" });
    expect((await send<RollRow>("PATCH", `/rolls/${r.id}`, { status: "promised", promisedTo: "SO-0211" })).body.promisedTo).toBe("SO-0211");
    expect((await get<RollRow[]>("/rolls?free=1")).body).toHaveLength(0);
  });
});

describe("accounts screens", () => {
  it("a cheque is pending until cleared; a bounced one cancels the payment", async () => {
    await send("POST", `/parties/${party}/openings`, { book: "gst", type: "receivable", amount: 5000, billDate: "2026-01-01", ref: "B-1" });
    const mk = async (amount: number) => (await send("POST", "/payments", { partyId: party, accountId: bank, amount, mode: "cheque", reference: "000123" })).body.id as string;
    const a = await mk(1000), b = await mk(500);
    const sum = (await get<{ chequesPending: number; chequesPendingCount: number }>(`/payments-summary?from=${today}&to=${today}`)).body;
    expect(sum).toMatchObject({ chequesPending: 1500, chequesPendingCount: 2 });
    expect((await send("POST", `/payments/${a}/cheque`, { status: "cleared" })).body.chequeStatus).toBe("cleared");
    expect((await send("POST", `/payments/${b}/cheque`, { status: "bounced" })).body.status).toBe("cancelled");
    expect((await send("POST", `/payments/${a}/cheque`, { status: "bounced" })).status).toBe(409);
    const list = (await get<{ items: PaymentItem[] }>("/payments?cheques=1")).body.items;
    expect(list.find((p) => p.id === a)).toMatchObject({ mode: "cheque", against: "B-1", chequeStatus: "cleared" });
  });
  it("expenses report totals and biggest type; day book shows time-ordered entries", async () => {
    await send("POST", "/expenses", { accountId: cash, category: "Wages", amount: 4800, mode: "cash", paidTo: "Staff" });
    await send("POST", "/expenses", { accountId: cash, category: "Rent", amount: 200 });
    const r = (await get<ExpenseReport>(`/expenses-report?from=${today}&to=${today}`)).body;
    expect(r).toMatchObject({ total: 5000, count: 2, biggest: { category: "Wages", amount: 4800 } });
    const d = (await get<{ rows: { type: string; time: string }[] }>(`/reports/day-book?from=${today}&to=${today}`)).body;
    expect(d.rows.some((x) => x.type === "Expense")).toBe(true);
    expect(d.rows[0]!.time).toMatch(/^\d\d:\d\d$/);
  });
  it("bank statement lines are imported once, suggest a payment, and match", async () => {
    const rows = [{ date: today, text: "UPI/Mehta", amount: 1000 }, { date: today, text: "DGVCL", amount: -9860 }];
    expect((await send<BankEntry[]>("POST", "/bank-entries/import", { accountId: bank, rows })).body).toHaveLength(2);
    expect((await send<BankEntry[]>("POST", "/bank-entries/import", { accountId: bank, rows })).body).toHaveLength(2);
    const e = (await get<BankEntry[]>("/bank-entries")).body.find((x) => x.amount === 1000)!;
    expect(e.candidates).toHaveLength(1);
    const left = (await send<BankEntry[]>("POST", `/bank-entries/${e.id}/match`, { to: "payment", id: e.candidates[0]!.id })).body;
    expect(left).toHaveLength(1);
    expect((await send("POST", `/bank-entries/${left[0]!.id}/match`, { to: "expense", category: "Electricity" })).status).toBe(200);
    expect((await get<{ id: string; lastMatchedAt: string | null }[]>("/accounts/balances")).body.find((a) => a.id === bank)!.lastMatchedAt).toBeTruthy();
  });
});
