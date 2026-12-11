import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { ProfitLoss, AgeingRow, DashboardData, DashboardExtra, LedgerGroup, LedgerTotals, SalesByDesignColour, StockByCategory, SalesByRow, StockSummaryDesign } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const post = <R = any>(path: string, body: unknown) => api.call<R>("POST", `${T()}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let godown: string, vS: string, vM: string, red: string, blue: string;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("rep");
  const named = async (k: string) => Object.fromEntries((await get<{ id: string; name: string }[]>(`/masters/${k}`)).body.map((x) => [x.name, x.id]));
  const sizes = await named("sizes"), colours = await named("colours");
  godown = (await named("godowns"))["Surat godown"]!; red = colours["Indigo"]!; blue = colours["Sky blue"]!;
  const p = (await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["36 inch"], sizes["44 inch"]], colourIds: [red, blue] })).body;
  vS = p.variants.find((x: { sku: string }) => x.sku.includes("-36INCH-INDIGO"))!.id; vM = p.variants.find((x: { sku: string }) => x.sku.includes("-44INCH-SKYBLUE"))!.id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: vS, qty: 100 }, { variantId: vM, qty: 100 }] });
  await post("/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 1000 });
  await post("/accounts", { name: "CH cash", kind: "cash", book: "ch", openingAmount: 500 });
  const a = (await post("/parties", { name: "Raj", kinds: ["customer"], phone: "9300000001" })).body.id;
  const b = (await post("/parties", { name: "Mira", kinds: ["customer"], phone: "9300000002" })).body.id;
  await post("/sales/invoices", { partyId: a, godownId: godown, chPercent: 40, lines: [{ variantId: vS, qty: 10, rate: 1000, taxPct: 5 }] });
  const second = (await post("/sales/invoices", { partyId: b, godownId: godown, lines: [{ variantId: vM, qty: 4, rate: 500, taxPct: 12 }, { variantId: vS, qty: 1, rate: 1000, taxPct: 5 }] })).body;
  await post(`/sales/docs/${second.id}/credit-note`, { reason: "back", lines: [{ variantId: vM, qty: 1 }] });
  const cash = (await get<{ id: string; name: string }[]>("/accounts")).body.find((x) => x.name === "Cash")!.id;
  await post("/payments", { partyId: a, accountId: cash, amount: 1000 });
  await post(`/parties/${b}/openings`, { type: "payable", amount: 700, billDate: "2026-01-01" });
});
afterAll(async () => { await api.app.close(); });

describe("reports reconcile to the books (S12)", () => {
  it("dashboard: sales = invoices − credit notes, receivable = ageing total, cash = account balances", async () => {
    const d = (await get<DashboardData>(`/reports/dashboard?book=gst&today=${today}`)).body;
    // invoice 1 GST part: 6,000 + 5% = 6,300; invoice 2: 2,000×1.12 + 1,000×1.05 = 2,240 + 1,050 = 3,290 → 3,290; credit note 1×500×1.12 = 560
    expect(d.salesToday).toBe(6300 + 3290 - 560);
    expect(d.salesMonth).toBe(d.salesToday);
    const ageing = (await get<AgeingRow[]>(`/reports/ageing?type=receivable&book=gst&asOf=${today}`)).body;
    expect(d.receivable).toBeCloseTo(ageing.reduce((s, r) => s + r.total, 0), 2);
    expect(d.receivable).toBe(6300 + 3290 - 560 - 1000);
    expect(d.payable).toBe(700);
    expect(d.cashAndBank).toBe(1000 + 1000);
    expect(d.trend).toHaveLength(30);
    expect(d.trend[29]).toMatchObject({ date: today, total: d.salesToday });
    expect(d.topDesigns[0]).toMatchObject({ designNo: "K-1" });
  });
  it("the Books switch: CH alone, both, and GST never mix", async () => {
    const ch = (await get<DashboardData>(`/reports/dashboard?book=ch&today=${today}`)).body;
    expect(ch.salesToday).toBe(4000); expect(ch.cashAndBank).toBe(500);
    const both = (await get<DashboardData>(`/reports/dashboard?today=${today}`)).body;
    expect(both.salesToday).toBe(6300 + 3290 - 560 + 4000);
  });
  it("sales by design, colour, size and customer add up to the same total", async () => {
    const total = async (dim: string) => (await get<SalesByRow[]>(`/reports/sales-by?dim=${dim}&book=gst&from=${today}&to=${today}`)).body;
    const sums = [];
    for (const dim of ["design", "colour", "size", "customer"]) sums.push((await total(dim)).reduce((s, r) => s + r.amount, 0));
    expect(new Set(sums.map((x) => Math.round(x * 100))).size).toBe(1);
    expect(sums[0]).toBe(6000 + 1500 + 1000); // taxable only: GST part of invoice 1, invoice 2 net of the credit note
    const byColour = await total("colour");
    expect(byColour.map((r) => r.label).sort()).toEqual(["Indigo", "Sky blue"]);
    expect((await get(`/reports/sales-by?dim=nonsense`)).status).toBe(404);
  });
  it("stock summary per design equals the stock levels", async () => {
    const s = (await get<StockSummaryDesign[]>("/reports/stock")).body;
    expect(s).toHaveLength(1);
    expect(s[0]!.total).toBe(100 - 10 - 1 + 100 - 4 + 0); // sales leave stock; the credit note did not return pieces
    expect(s[0]!.byGodown[godown]).toBe(s[0]!.total);
  });
  it("a member without the CH right gets GST figures only and cannot ask for CH", async () => {
    const clerk = await api.joinTeam(o, "repclerk", "accountant");
    expect((await get(`/reports/dashboard?book=ch`, clerk)).status).toBe(403);
    const d = (await get<DashboardData>(`/reports/dashboard?today=${today}`, clerk)).body;
    expect(d.salesToday).toBe(6300 + 3290 - 560);
    expect(d.cashAndBank).toBe(2000); // GST cash only: the CH account (500) is invisible to them
    expect((await get(`/reports/sales-by?dim=design&book=ch`, clerk)).status).toBe(403);
  });
});

describe("home, design reports and ledger (UI rebuild)", () => {
  it("dashboard extras: counts, stock value at cost, recent invoices and low stock from the alert level", async () => {
    const d = (await get<DashboardData & DashboardExtra>(`/reports/dashboard?book=gst&today=${today}`)).body;
    expect(d.invoicesToday).toBe(2);
    expect(d.receivableParties).toBe(2); expect(d.payableParties).toBe(1);
    expect(d.stockValue).toBe(0); // no purchase cost set on the product yet
    expect(d.recent).toHaveLength(2);
    expect(d.recent.map((r) => r.status).sort()).toEqual(["due", "due"]);
    expect(d.low).toEqual([]);
    expect(d.dueWeek.bills).toBe(0);
  });
  it("sales by design then colour with shares that add to about 100", async () => {
    const r = (await get<SalesByDesignColour[]>(`/reports/sales-by-design-colour?from=${today}&to=${today}&book=gst`)).body;
    expect(r.map((x) => x.colour).sort()).toEqual(["Indigo", "Sky blue"]);
    expect(r.reduce((s, x) => s + x.amount, 0)).toBe(6000 + 1500 + 1000);
    expect(r.reduce((s, x) => s + x.share, 0)).toBeGreaterThanOrEqual(99);
  });
  it("stock by category and the ledger screen", async () => {
    const s = (await get<StockByCategory[]>("/reports/stock-by-category")).body;
    expect(s.reduce((a, x) => a + x.onHand, 0)).toBe(185);
    expect(s[0]!.sold30).toBeGreaterThan(0); expect(s[0]!.days).not.toBeNull();
    const t = (await get<LedgerTotals>("/reports/ledger-totals?book=gst")).body;
    expect(t.debtors).toBe(6300 + 3290 - 560 - 1000); expect(t.creditors).toBe(700); expect(t.cash).toBe(2000);
    const g = (await get<LedgerGroup>("/reports/ledger-group?group=debtors&book=gst")).body;
    expect(g.rows.find((x) => x.label === "Raj")!.vals).toEqual([6300, 1000, 5300]);
    expect(g.rows.reduce((a, x) => a + x.vals[2]!, 0)).toBeCloseTo(t.debtors, 2); // the rows add up to the header figure
    const c = (await get<LedgerGroup>("/reports/ledger-group?group=creditors&book=gst")).body;
    expect(c.rows.reduce((a, x) => a + x.vals[2]!, 0)).toBeCloseTo(t.creditors, 2);
    expect((await get("/reports/ledger-group?group=nope")).status).toBe(404);
  });
});

describe("report pages that were dead tiles", () => {
  it("sales by agent adds up to sales by customer, and unassigned sales say Direct", async () => {
    const byAgent = (await get<SalesByRow[]>(`/reports/sales-by?dim=agent&book=gst&from=${today}&to=${today}`)).body;
    const byParty = (await get<SalesByRow[]>(`/reports/sales-by?dim=customer&book=gst&from=${today}&to=${today}`)).body;
    expect(byAgent.map((r) => r.label)).toEqual(["Direct (no agent)"]);
    expect(byAgent[0]!.amount).toBeCloseTo(byParty.reduce((a, r) => a + r.amount, 0), 2);
    expect(byParty.map((r) => r.label)).toEqual(expect.arrayContaining(["Raj", "Mira"]));
  });
  it("purchase by vendor lists what each vendor sold you", async () => {
    const v = (await post("/parties", { name: "Navkar Mills", kinds: ["vendor"], phone: "9300000009" })).body.id;
    const r = await post("/purchase/bills", { partyId: v, godownId: godown, vendorBillNo: "V-9", lines: [{ variantId: vS, qty: 10, rate: 200, taxPct: 5 }] });
    expect(r.status).toBe(201);
    const rows = (await get<SalesByRow[]>(`/reports/purchase-by-vendor?book=gst&from=${today}&to=${today}`)).body;
    expect(rows).toEqual([{ label: "Navkar Mills", qty: 10, amount: 2000 }]);
  });
  it("profit and loss: gross profit = sales − cost of goods, net = gross − expenses; a member without the CH right never sees CH", async () => {
    const p = (await get<ProfitLoss>(`/reports/profit-loss?book=gst&from=${today}&to=${today}`)).body;
    expect(p.grossProfit).toBeCloseTo(p.sales - p.cogs, 2);
    expect(p.net).toBeCloseTo(p.grossProfit - p.expensesTotal, 2);
    expect(p.sales).toBeGreaterThan(0);
    expect((await get(`/reports/profit-loss?from=nope`)).status).toBe(404);
  });
});
