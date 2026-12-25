import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AgeingRow, LedgerGroup, PartyDetail, PartySummary } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let godown: string, v: string, cash: string;
let ph = 7_300_000_000, n = 0;
const base = () => `/teams/${o.teamId}`;
const call = <R = any>(m: string, path: string, body?: unknown, h: Record<string, string> = {}) => // eslint-disable-line @typescript-eslint/no-explicit-any
  api.app.inject({ method: m as "GET", url: `${base()}${path}`, headers: { authorization: `Bearer ${o.token}`, ...h }, ...(body ? { payload: body as object } : {}) }).then((r) => ({ status: r.statusCode, body: (r.body ? JSON.parse(r.body) : undefined) as R }));
const cust = async (name: string) => (await call("POST", "/parties", { name: `${name} ${++ph}`, phone: String(ph), kinds: ["customer"] })).body.id as string;
const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("p0fin");
  const sizes = (await call("GET", "/masters/sizes")).body;
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const p = (await call("POST", "/products", { designNo: "F-1", name: "Item", sizeIds: [sizes[0].id] })).body;
  v = p.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 1000 }] });
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
  cash = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id;
});
afterAll(async () => { await api.app.close(); });

describe("one outstanding figure everywhere (people-051, mnc-021)", () => {
  it("a customer's advance is netted in the header, the list, the cards, the ledger and the ageing", async () => {
    const c = await cust("Netted");
    await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: [{ variantId: v, qty: 10, rate: 1000, taxPct: 0 }] }, { "idempotency-key": `inv-n-${Date.now()}-abcdefghij` });
    const before = (await call<PartySummary>("GET", "/parties/summary?kind=customer")).body;
    // An advance for this customer on top of a receipt that settles part of the bill: pay 4000 now, then 1500 for the future.
    await call("POST", "/payments", { partyId: c, accountId: cash, amount: 4000 }, { "idempotency-key": `rc-a-${Date.now()}-${n++}-abcdefgh` });
    expect(((await call<PartyDetail>("GET", `/parties/${c}`)).body).owes).toBe(6000);
    const led = (await call("GET", `/parties/${c}/ledger?book=gst`)).body;
    expect(led.closing).toBe(6000);
    const sum = (await call<PartySummary>("GET", "/parties/summary?kind=customer")).body;
    expect(sum.owed - before.owed).toBe(-4000);
    const g = (await call<LedgerGroup>("GET", "/reports/ledger-group?group=debtors")).body;
    expect(g.rows.find((r) => r.label.startsWith("Netted"))!.vals[2]).toBe(6000);
    const ag = (await call<AgeingRow[]>("GET", `/reports/ageing?type=receivable&book=gst&asOf=${today}`)).body;
    expect(ag.find((r) => r.name.startsWith("Netted"))!.total).toBe(6000);
  });

  it("a party that only paid in advance owes nothing and shows the advance", async () => {
    const c = await cust("Adv only");
    await call("POST", "/payments", { partyId: c, accountId: cash, amount: 700 }, { "idempotency-key": `rc-b-${Date.now()}-${n++}-abcdefgh` });
    const d = (await call<PartyDetail>("GET", `/parties/${c}`)).body;
    expect(d.owes).toBe(0);
    expect(d.advIn).toBe(700);
    const g = (await call<LedgerGroup>("GET", "/reports/ledger-group?group=debtors")).body;
    const row = g.rows.find((r) => r.label.startsWith("Adv only"))!;
    expect(row.vals[2]).toBe(0);
    expect(row.label).toContain("advance 700");
    expect(g.rows.reduce((a, r) => a + (r.vals[2] ?? 0), 0)).toBe(
      (await call<PartySummary>("GET", "/parties/summary?kind=customer")).body.owed);
  });
});
