import { describe, expect, it } from "vitest";
import { planAddMonths, PlanChangeSchema, planExtend, planLines, planState, type PlanRules } from "./plan";

const r: PlanRules = { paidFrom: "2027-07-01", freeDays: 30, graceDays: 7, noticeDays: 15 };
const old = { createdOn: "2027-01-01", paidUntil: null };
const stage = (today: string, c: { createdOn: string; paidUntil: string | null } = old, rules = r) => planState(rules, c, today).stage;

describe("free and paid use", () => {
  it("with no date set, everyone is free for ever", () => {
    expect(planState({ ...r, paidFrom: null }, old, "2099-01-01")).toEqual({ stage: "ok", lastDay: null, daysLeft: null, free: true });
  });
  it("is free before the date, warns 15 days ahead, allows 7 days more, then locks", () => {
    expect(stage("2027-06-14")).toBe("ok"); expect(stage("2027-06-15")).toBe("ending"); expect(stage("2027-06-30")).toBe("ending");
    expect(planState(r, old, "2027-07-01")).toEqual({ stage: "grace", lastDay: "2027-06-30", daysLeft: -1, free: true, graceEnds: "2027-07-07" });
    expect(stage("2027-07-07")).toBe("grace"); expect(stage("2027-07-08")).toBe("locked");
  });
  it("a new company gets its own free days", () => {
    const c = { createdOn: "2027-08-01", paidUntil: null };
    expect(planState(r, c, "2027-08-01").lastDay).toBe("2027-08-30");
    expect(stage("2027-08-31", c)).toBe("grace"); expect(stage("2027-09-07", c)).toBe("locked");
  });
  it("paying opens it again, and paying early loses nothing", () => {
    expect(planExtend(r, old, "2027-06-01", 1)).toBe("2027-07-30");
    expect(planExtend(r, old, "2027-08-10", 12)).toBe("2028-08-09");
    expect(planExtend(r, { ...old, paidUntil: "2027-09-15" }, "2027-08-10", 1)).toBe("2027-10-15");
    expect(stage("2027-08-10", { ...old, paidUntil: "2028-08-09" })).toBe("ok");
  });
  it("months keep to the calendar", () => { expect(planAddMonths("2027-01-31", 1)).toBe("2027-02-28"); expect(planAddMonths("2027-12-15", 1)).toBe("2028-01-15"); });
  it("tells the owner early and everyone once it is locked", () => {
    const at = (today: string, role: string, c: { createdOn: string; paidUntil: string | null } = old) => planLines({ role, plan: planState(r, c, today) })?.title;
    expect(at("2027-06-20", "owner")).toBe("Your free time ends on 30 Jun 2027"); expect(at("2027-06-20", "staff")).toBeUndefined(); expect(at("2027-05-01", "owner")).toBeUndefined();
    expect(at("2027-08-01", "staff")).toBe("This company's plan has ended"); expect(at("2028-02-01", "owner", { ...old, paidUntil: "2028-01-01" })).toBe("Your plan has ended");
  });
  it("refuses a date that does not exist", () => { expect(PlanChangeSchema.safeParse({ until: "2027-02-30" }).success).toBe(false); expect(PlanChangeSchema.safeParse({ until: null }).success).toBe(true); });
});
