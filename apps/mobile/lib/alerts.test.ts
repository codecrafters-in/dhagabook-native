import { describe, expect, it } from "vitest";
import type { SalesDocItem } from "@dhagabook/shared";
import { alertsFrom, groupAlerts, mergeSeen, unreadCount } from "./alerts";

const doc = (o: Partial<SalesDocItem>) => ({ id: "d1", number: "FT/1", partyName: "Ravi", outstanding: 500, dueDate: "2026-12-01", vendorBillNo: "", ...o }) as SalesDocItem;
const base = { overdue: [], bills: [], lowCount: 0, einv: [] };

describe("alertsFrom", () => {
  it("builds one alert per overdue invoice", () => {
    const a = alertsFrom({ ...base, overdue: [doc({})] }, "2026-12-13");
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ id: "overdue:d1", href: "/invoice/d1" });
  });
  it("only alerts for bills due within 3 days", () => {
    const a = alertsFrom({ ...base, bills: [doc({ id: "b1", dueDate: "2026-12-15" }), doc({ id: "b2", dueDate: "2026-12-30" })] }, "2026-12-13");
    expect(a.map((x) => x.id)).toEqual(["bill:b1"]);
  });
  it("adds low stock and e-invoice summaries", () => {
    const a = alertsFrom({ ...base, lowCount: 3, einv: [doc({})] }, "2026-12-13");
    expect(a.map((x) => x.kind)).toEqual(["low", "einv"]);
  });
});
describe("groupAlerts and unread", () => {
  const alerts = alertsFrom({ ...base, overdue: [doc({}), doc({ id: "d2" })] }, "2026-12-13");
  it("splits today from earlier", () => {
    const g = groupAlerts(alerts, { "overdue:d1": "2026-12-10" }, "2026-12-13");
    expect(g.earlier.map((a) => a.id)).toEqual(["overdue:d1"]);
    expect(g.today.map((a) => a.id)).toEqual(["overdue:d2"]);
  });
  it("counts unread", () => expect(unreadCount(alerts, ["overdue:d1"])).toBe(1));
  it("keeps first-seen day and drops gone alerts", () => {
    expect(mergeSeen({ "overdue:d1": "2026-12-10", gone: "2026-12-01" }, alerts, "2026-12-13")).toEqual({ "overdue:d1": "2026-12-10", "overdue:d2": "2026-12-13" });
  });
});
