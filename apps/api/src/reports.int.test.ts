import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgeingRow, DashboardData, SalesByRow, StockSummaryDesign } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const post = <R = any>(path: string, body: unknown) => api.call<R>("POST", `${T()}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let godown: string, vS: string, vM: string, red: string, blue: string;
const today = new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("rep");
  const named = async (k: string) => Object.fromEntries((await get<{ id: string; name: string }[]>(`/masters/${k}`)).body.map((x) => [x.name, x.id]));
  const sizes = await named("sizes"), colours = await named("colours");
  godown = (await named("godowns"))["Main godown"]!; red = colours.Red!; blue = colours.Blue!;
  const p = (await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes.S, sizes.M], colourIds: [red, blue] })).body;
  vS = p.variants.find((x: { sku: string }) => x.sku.includes("-S-RED"))!.id; vM = p.variants.find((x: { sku: string }) => x.sku.includes("-M-BLUE"))!.id;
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
    expect(byColour.map((r) => r.label).sort()).toEqual(["Blue", "Red"]);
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
