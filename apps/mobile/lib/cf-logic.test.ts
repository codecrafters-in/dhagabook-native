import { describe, expect, it } from "vitest";
import type { AccountBalance, AgeingRow } from "@dhagabook/shared";
import { dueToIso, inTaskTab, isoToLocal, levelOf, mergeAgeing, needsConfirm, oldestLabel, passbook, transferProblem } from "./cf-logic";

const now = new Date(2026, 11, 14, 12, 0);
const at = (d: number, h: number) => new Date(2026, 11, d, h, 0).toISOString();
describe("inTaskTab", () => {
  it("puts each open task in one tab", () => {
    expect(inTaskTab({ dueAt: at(14, 9), done: false }, "overdue", now)).toBe(true);
    expect(inTaskTab({ dueAt: at(14, 9), done: false }, "today", now)).toBe(false);
    expect(inTaskTab({ dueAt: at(14, 17), done: false }, "today", now)).toBe(true);
    expect(inTaskTab({ dueAt: at(18, 9), done: false }, "week", now)).toBe(true);
    expect(inTaskTab({ dueAt: at(25, 9), done: false }, "week", now)).toBe(false);
  });
  it("done only in Done", () => { expect(inTaskTab({ dueAt: at(14, 17), done: true }, "today", now)).toBe(false); expect(inTaskTab({ dueAt: at(1, 1), done: true }, "done", now)).toBe(true); });
});
const row = (o: Partial<AgeingRow>): AgeingRow => ({ partyId: "p", name: "A", notDue: 0, d1_30: 0, d31_60: 0, d61_90: 0, d90: 0, total: 0, ...o });
describe("ageing", () => {
  it("level and oldest by lateness", () => { expect(levelOf(row({ d1_30: 5 }))).toBe(1); expect(levelOf(row({ d31_60: 5 }))).toBe(2); expect(levelOf(row({ d90: 5 }))).toBe(3); expect(oldestLabel(row({ d61_90: 1 }))).toBe("61 to 90 days"); });
  it("merges GST and CH rows of one customer", () => { const m = mergeAgeing([row({ d1_30: 5, total: 5 }), row({ d1_30: 7, total: 7 }), row({ partyId: "q", total: 1 })]); expect(m[0]?.d1_30).toBe(12); expect(m).toHaveLength(2); });
});
describe("dates", () => {
  it("round trips", () => { const iso = dueToIso("2026-12-14T10:30"); expect(iso).not.toBeNull(); expect(isoToLocal(iso!)).toBe("2026-12-14T10:30"); });
  it("rejects junk", () => expect(dueToIso("tomorrow")).toBeNull());
  it("defaults to an hour ahead", () => expect(isoToLocal(undefined, now)).toBe("2026-12-14T13:00"));
});
const acc = (o: Partial<AccountBalance>): AccountBalance => ({ id: "a", name: "A", kind: "bank", book: "gst", balance: 100, last4: "", note: "", lastMatchedAt: null, ...o });
describe("transfers", () => {
  it("checks accounts and amount", () => { expect(transferProblem(acc({}), acc({}), 5)).toMatch(/different/); expect(transferProblem(acc({}), acc({ id: "b" }), 0)).toMatch(/amount/); expect(transferProblem(acc({}), acc({ id: "b" }), 5)).toBeNull(); });
  it("cash cannot overdraw, bank asks", () => { expect(transferProblem(acc({ kind: "cash" }), acc({ id: "b" }), 500)).toMatch(/below zero/); expect(needsConfirm(acc({}), acc({ id: "b" }), 500)).toBe("overdraw"); expect(needsConfirm(acc({}), acc({ id: "b", book: "ch" }), 5)).toBe("books"); });
});
describe("passbook", () => {
  it("shows transfers in and out, newest first", () => {
    const l = passbook("a", [], [{ id: "1", date: "2026-12-01", fromAccountId: "a", toAccountId: "b", fromName: "A", toName: "B", amount: 50, note: "" }, { id: "2", date: "2026-12-05", fromAccountId: "b", toAccountId: "a", fromName: "B", toName: "A", amount: 20, note: "x" }, { id: "3", date: "2026-12-06", fromAccountId: "b", toAccountId: "c", fromName: "B", toName: "C", amount: 9, note: "" }]);
    expect(l.map((x) => x.amount)).toEqual([20, -50]);
  });
});
