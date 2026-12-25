import { describe, expect, it } from "vitest";
import { toCsv } from "./csv";
import { trialBalance } from "./report-logic";
describe("report files and sums", () => {
  it("quotes commas and quotes, and leaves empty cells empty", () => expect(toCsv([["A, B", 'say "hi"', null, 5]])).toContain('"A, B","say ""hi""",,5'));
  it("both sides of the balance sheet and the trial balance come to the same total", () => {
    const b = trialBalance({ debtors: 500, creditors: 200, cash: 100, bank: 300, sales: 900, purchases: 400, expenses: 50, gst: 40, stock: 250 } as never);
    const add = (r: [string, number][]) => r.reduce((a, x) => a + x[1], 0);
    expect(add(b.owed) + b.funds).toBe(b.totalAssets); expect(add(b.credit) + b.balancing).toBe(b.totalDebit);
  });
});
