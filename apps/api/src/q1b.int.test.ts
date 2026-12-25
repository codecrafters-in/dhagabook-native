import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AttendanceGrid, PaymentItem, PayrollView } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any

beforeAll(async () => { api = await bootApi(); o = await api.newOwner("q1b"); });
afterAll(async () => { await api.app.close(); });

describe("weekly off and half days", () => {
  it("weekly-off weekday is a paid W in the grid and payroll; a half day counts half; a marked day wins", async () => {
    const id = (await call("POST", "/employees", { name: "Sunday Off", role: "Helper", basic: 30000, advance: 0, weeklyOff: 0, joinedOn: "2026-01-01" })).body.id as string;
    const m = "2026-09"; // 30 days, Sundays on 6, 13, 20, 27
    for (let d = 1; d <= 10; d++) if (d !== 6) await call("PUT", "/attendance", { employeeId: id, date: `${m}-${String(d).padStart(2, "0")}`, mark: d === 10 ? "H" : "P" });
    await call("PUT", "/attendance", { employeeId: id, date: `${m}-13`, mark: "A" }); // marked absent on his weekly off: the mark wins
    const g = (await call<AttendanceGrid>("GET", `/attendance?month=${m}`)).body.employees.find((e) => e.id === id)!;
    expect(g.marks["6"]).toBe("W"); expect(g.marks["13"]).toBe("A"); expect(g.marks["20"]).toBe("W"); expect(g.marks["10"]).toBe("H");
    const row = (await call<PayrollView>("GET", `/payroll?month=${m}`)).body.rows.find((r) => r.employeeId === id)!;
    // 8 present (1-5,7-9) + 0.5 half day + Sundays 6, 20, 27 = 11.5 days of 30
    expect(row.daysPaid).toBe(11.5);
    expect(row.netPay).toBe(11500);
  });
  it("rejects a weekly-off day outside 0 to 6", async () => {
    expect((await call("POST", "/employees", { name: "Bad", basic: 1, weeklyOff: 7 })).status).toBe(400);
  });
});

describe("payments list links the invoices it settled", () => {
  it("returns againstDocs with the invoice id", async () => {
    const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
    const godown = (await call("GET", "/masters/godowns")).body[0].id;
    const v = (await call("POST", "/products", { designNo: "Q-1", name: "Q item", sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100 }] });
    const party = (await call("POST", "/parties", { name: "Q Buyer", kinds: ["customer"], phone: "9100000077" })).body.id;
    const inv = (await call("POST", "/sales/invoices", { partyId: party, godownId: godown, lines: [{ variantId: v, qty: 2, rate: 100, taxPct: 5 }] })).body.id as string;
    await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
    const acct = (await call<{ id: string; name: string }[]>("GET", "/accounts")).body.find((a) => a.name === "Cash")!;
    const pay = await call("POST", "/payments", { kind: "receipt", mode: "cash", partyId: party, accountId: acct.id, amount: 50, book: "gst", againstId: inv, note: "" });
    expect(pay.status).toBeLessThan(300);
    const list = (await call<{ items: PaymentItem[] }>("GET", "/payments?kind=receipt")).body.items;
    expect(list[0]!.againstDocs).toEqual([{ id: inv, ref: expect.any(String) }]);
  });
});
