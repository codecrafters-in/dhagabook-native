import { describe, expect, it } from "vitest";
import type { DayEntry, LedgerRow } from "@dhagabook/shared";
import { dayView, statementText, statementWindow } from "./ledger-logic";

const L = (date: string, debit: number, credit: number, balance: number): LedgerRow => ({ date, kind: "invoice", ref: "R", id: null, debit, credit, balance });
const all = [L("2026-11-01", 100, 0, 100), L("2026-12-01", 50, 0, 150), L("2026-12-10", 0, 70, 80)];
describe("statementWindow", () => {
  it("opens with the balance before the range", () => { const s = statementWindow(all, "2026-12-01", "2026-12-31"); expect(s).toMatchObject({ opening: 100, debit: 50, credit: 70, closing: 80 }); });
  it("derives opening when nothing is before", () => expect(statementWindow(all, "", "").opening).toBe(0));
  it("empty range keeps the opening as closing", () => expect(statementWindow(all, "2027-01-01", "2027-02-01")).toMatchObject({ opening: 80, closing: 80, rows: [] }));
  it("text includes the closing", () => expect(statementText("Raj", "", "", statementWindow(all, "", ""), String)).toContain("Closing 80"));
});
describe("dayView", () => {
  const e = (type: string, inAmt: number, outAmt: number, party = "A"): DayEntry => ({ date: "d", time: "t", ref: "X", party, type, account: "", inAmt, outAmt, docId: null }) as unknown as DayEntry;
  it("skips transfers in totals and filters by type", () => {
    const v = dayView([e("Receipt", 10, 0), e("Transfer", 5, 5), e("Expense", 0, 3)], "", "");
    expect(v).toMatchObject({ totalIn: 10, totalOut: 3, net: 7 });
    expect(dayView([e("Receipt", 10, 0), e("Expense", 0, 3)], "Expense", "").shown.length).toBe(1);
  });
});
