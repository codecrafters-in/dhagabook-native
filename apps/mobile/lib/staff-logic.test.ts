import { describe, expect, it } from "vitest";
import type { EmployeeRow, LeaveRow } from "@dhagabook/shared";
import { addMonths, blankEmployee, employeeBody, filterEmployees, hrs, leaveProblem, leaveTab, monthEnded, monthName } from "./staff-logic";

const emp = (o: Partial<EmployeeRow>): EmployeeRow => ({ workCenterId: null, workCenter: "", loginEmail: null, userId: null, access: null, accessName: null, hasPin: false, id: "1", name: "Ravi", role: "", place: "", phone: "98", joinedOn: null, leftOn: null, leftReason: "", basic: 0, advance: 0, breakMin: 0, shiftHours: 0, active: true, today: "unmarked", ...o });
describe("months", () => {
  it("names and moves months", () => { expect(monthName("2026-12")).toBe("December 2026"); expect(addMonths("2026-12", 1)).toBe("2027-01"); expect(addMonths("2026-01", -1)).toBe("2025-12"); });
  it("pays only after the month is over", () => { expect(monthEnded("2026-11", "2026-12-01")).toBe(true); expect(monthEnded("2026-12", "2026-12-31")).toBe(false); });
  it("formats hours", () => { expect(hrs(450)).toBe("7h 30m"); expect(hrs(120)).toBe("2h"); expect(hrs(20)).toBe("20m"); });
});
describe("lists", () => {
  it("filters employees", () => {
    const rows = [emp({ name: "Ravi" }), emp({ id: "2", name: "Meena", active: false })];
    expect(filterEmployees(rows, "", "working").map((r) => r.name)).toEqual(["Ravi"]);
    expect(filterEmployees(rows, "mee", "all").map((r) => r.name)).toEqual(["Meena"]);
  });
  it("groups leave by tab", () => {
    const l = (status: LeaveRow["status"]): LeaveRow => ({ id: status, employeeId: "1", name: "Ravi", type: "casual", fromDate: "", toDate: "", days: 1, reason: "", status });
    expect(leaveTab([l("pending"), l("cancelled"), l("rejected"), l("approved")], "rejected")).toHaveLength(2);
  });
});
describe("forms", () => {
  it("needs a name and a valid pin", () => {
    expect(employeeBody(blankEmployee, true)).toEqual({ error: "Enter the employee's name." });
    expect(employeeBody({ ...blankEmployee, name: "A", pin: "12" }, true)).toEqual({ error: "The PIN is 4 to 6 digits." });
  });
  it("checks the bank details", () => {
    expect(employeeBody({ ...blankEmployee, name: "A", bankAccountNo: "00123456789" }, true)).toEqual({ error: "Enter the IFSC of the bank too." });
    expect(employeeBody({ ...blankEmployee, name: "A", bankAccountNo: "0012 3456 789", bankIfsc: "sbin0001234" }, true)).toMatchObject({ body: { bankAccountNo: "00123456789", bankIfsc: "SBIN0001234" } });
  });
  it("builds the web body", () => { expect(employeeBody({ ...blankEmployee, name: " Asha ", basic: "12000", weeklyOff: "0" }, true)).toMatchObject({ body: { name: "Asha", basic: 12000, weeklyOff: 0, joinedOn: null } }); });
  it("checks leave dates", () => { expect(leaveProblem({ employeeId: "x", fromDate: "2026-12-05", toDate: "2026-12-04" })).toMatch(/before/); expect(leaveProblem({ employeeId: "x", fromDate: "2026-12-05", toDate: "2026-12-05" })).toBeNull(); });
});
