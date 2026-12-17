import { describe, expect, it } from "vitest";
import { allocate, billDiscPct, taxByRate, daysBetween, docCalc, effDisc, isIntra, lineTaxPct, plusDays, termsFromDue } from "./sales-calc";

const L = (qty: number, rate: number, extra: object = {}) => ({ qty, rate, discPct: 0, taxPct: 5, ...extra });

describe("document totals", () => {
  it("splits GST in half within a state and shows it per rate", () => {
    const c = docCalc([L(120, 165), L(60, 399, { taxPct: 12 })], { intra: true });
    expect(c.subtotal).toBe(43740);
    expect(c.cgst).toBe(c.sgst);
    expect(c.igst).toBe(0);
    expect(c.rows.map((r) => r.rate)).toEqual([5, 12]);
    expect(c.rows[0]).toMatchObject({ taxable: 19800, tax: 990 });
    expect(c.total).toBe(Math.round(c.subtotal + c.tax));
  });
  it("uses IGST for another state", () => {
    const c = docCalc([L(10, 100)], { intra: false });
    expect(c.igst).toBe(50);
    expect(c.cgst + c.sgst).toBe(0);
  });
  it("line discount lowers the taxable value", () => {
    const c = docCalc([L(10, 100, { discPct: 10 })], { intra: true });
    expect(c.subtotal).toBe(900);
    expect(c.tax).toBe(45);
    expect(c.lineAmounts).toEqual([900]);
    expect(c.gross).toBe(1000);
  });
  it("bill discount in percent and in rupees give the same result", () => {
    const lines = [L(10, 100), L(5, 200)];
    const pct = billDiscPct(lines, "pct", 10);
    const amt = billDiscPct(lines, "amt", 200);
    expect(pct).toBe(10);
    expect(amt).toBe(10);
    expect(docCalc(lines, { intra: true, billDisc: pct }).subtotal).toBe(1800);
  });
  it("bill discount stacks with the line discount", () => {
    expect(effDisc(10, 10)).toBe(19);
    expect(effDisc(0, 0)).toBe(0);
    expect(docCalc([L(10, 100, { discPct: 10 })], { intra: true, billDisc: 10 }).subtotal).toBe(810);
  });
  it("a price slab switches the rate above the limit", () => {
    const slab = { slabLimit: 1000, slabPct: 12 };
    expect(lineTaxPct(L(1, 900, slab))).toBe(5);
    expect(lineTaxPct(L(1, 1200, slab))).toBe(12);
    expect(lineTaxPct(L(1, 1200, { ...slab, discPct: 20 }))).toBe(5);
  });
  it("a charge such as freight is taxed like a service", () => {
    const c = docCalc([L(1, 1000)], { intra: true, charges: [{ amount: 100, taxPct: 18 }] });
    expect(c.subtotal).toBe(1100);
    expect(c.rows.map((r) => r.rate)).toEqual([5, 18]);
  });
  it("place of supply decides intra or inter state", () => {
    expect(isIntra("24", "24")).toBe(true);
    expect(isIntra("27", "24")).toBe(false);
    expect(isIntra(null, "24")).toBe(true);
  });
});

describe("dates", () => {
  it("due date from credit days and back", () => {
    expect(plusDays("2026-12-14", 30)).toBe("2027-01-13");
    expect(daysBetween("2026-12-14", "2027-01-13")).toBe(30);
    expect(termsFromDue("2026-12-14", "2026-12-01")).toBe(0);
    expect(termsFromDue("2026-12-14", "2027-01-13")).toBe(30);
  });
});

describe("payment allocation", () => {
  const open = [{ id: "a", target: "invoice" as const, outstanding: 1000 }, { id: "b", target: "invoice" as const, outstanding: 500 }, { id: "o", target: "opening" as const, outstanding: 200 }];
  it("settles oldest first and keeps the rest as an advance", () => {
    expect(allocate(open, 1600)).toEqual({ rows: [{ id: "a", target: "invoice", amount: 1000 }, { id: "b", target: "invoice", amount: 500 }, { id: "o", target: "opening", amount: 100 }], advance: 0 });
    expect(allocate(open, 2000).advance).toBe(300);
  });
  it("settles the chosen bill first and the surplus becomes an advance", () => {
    const r = allocate(open, 700, { againstId: "b" });
    expect(r.rows).toEqual([{ id: "b", target: "invoice", amount: 500 }]);
    expect(r.advance).toBe(200);
  });
  it("the surplus can go to the oldest bills instead", () => {
    const r = allocate(open, 700, { againstId: "b", rest: "oldest" });
    expect(r.rows).toEqual([{ id: "b", target: "invoice", amount: 500 }, { id: "a", target: "invoice", amount: 200 }]);
    expect(r.advance).toBe(0);
  });
  it("a write-off settles the rest of a bill", () => {
    const r = allocate(open, 950, { againstId: "a", deduction: 50 });
    expect(r.rows).toEqual([{ id: "a", target: "invoice", amount: 1000 }]);
    expect(r.advance).toBe(0);
  });
});

describe("saved document tax table", () => {
  it("groups lines by rate", () => {
    expect(taxByRate([{ taxPct: 12, taxable: 100, tax: 12 }, { taxPct: 5, taxable: 200, tax: 10 }, { taxPct: 12, taxable: 50, tax: 6 }])).toEqual([{ rate: 5, taxable: 200, tax: 10 }, { rate: 12, taxable: 150, tax: 18 }]);
  });
});
