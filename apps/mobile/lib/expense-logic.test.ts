import { describe, expect, it } from "vitest";
import type { ExpenseRow } from "@dhagabook/shared";
import { kindHelp, kindsToOffer, savedId } from "./expense-logic";

const row = (id: string, x: Partial<ExpenseRow> = {}): ExpenseRow => ({ id, accountId: "a", book: "gst", date: "2026-12-29", category: "Rent", paidTo: "", mode: "cash", note: "", amount: 500, accountName: "Cash", ...x });

describe("expense form", () => {
  it("offers its own kind first, no kind twice, and Other last", () => {
    expect(kindsToOffer("Diesel", ["Rent", "Diesel", "Other"])).toEqual(["Diesel", "Rent", "Salary", "Transport", "Electricity", "Food and tea", "Repairs", "Other"]);
    expect(kindsToOffer("", []).at(-1)).toBe("Other");
  });
  it("explains the usual kinds only", () => {
    expect(kindHelp("Rent")).toContain("Rent of the shop");
    expect(kindHelp("Diesel")).toBe("");
  });
  it("finds the expense just saved, and never guesses between two", () => {
    const sent = row("");
    expect(savedId([row("1")], [row("1"), row("2")], sent)).toBe("2");
    expect(savedId([], [row("1", { amount: 600 })], sent)).toBeNull();
    expect(savedId([], [row("1"), row("2")], sent)).toBeNull();
  });
});
