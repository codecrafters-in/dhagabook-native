import { BLANK_BANK, bankOf, checkBank, type EmployeeBank, type EmployeeRow, type LeaveRow, type PayrollRow } from "@dhagabook/shared";

export const MARK_NAME: Record<string, string> = { P: "Present", H: "Half day", L: "Leave", W: "Weekly off", A: "Absent", "": "Not marked" };
export const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** "2026-12" -> "December 2026". */
export const monthName = (m: string): string => `${MONTHS[Number(m.slice(5, 7)) - 1] ?? m} ${m.slice(0, 4)}`;
/** Move a yyyy-mm month by n months. */
export function addMonths(m: string, n: number): string {
  const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5, 7)) - 1 + n, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
/** Minutes as "7h 30m" (or "0m"). */
export function hrs(min: number): string {
  const m = Math.max(0, Math.round(min));
  return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ""}` : `${m}m`;
}
/** Salary can be paid once the month is over (the API refuses earlier). */
export function monthEnded(month: string, today: string): boolean {
  const last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  return today > `${month}-${String(last).padStart(2, "0")}`;
}

/** Employees list: search by name or phone, and hide people who left unless asked. */
export function filterEmployees(rows: EmployeeRow[], q: string, show: "working" | "left" | "all"): EmployeeRow[] {
  const w = q.trim().toLowerCase();
  return rows.filter((r) => (show === "all" || (show === "working") === r.active) && (!w || `${r.name} ${r.phone}`.toLowerCase().includes(w)));
}

export type LeaveTab = "pending" | "approved" | "rejected";
export function leaveTab(rows: LeaveRow[], tab: LeaveTab, q = ""): LeaveRow[] {
  const w = q.trim().toLowerCase();
  return rows.filter((r) => (tab === "rejected" ? r.status === "rejected" || r.status === "cancelled" : r.status === tab) && (!w || r.name.toLowerCase().includes(w)));
}

export interface EmployeeForm extends EmployeeBank { name: string; role: string; place: string; phone: string; joinedOn: string; basic: string; advance: string; weeklyOff: string; shiftHours: string; breakMin: string; pin: string; /** The section they work in ("" = none). */ workCenterId: string; /** Where they may punch in: "" = as their role says, "any", or a work location. */ punchFrom: string }
export const blankEmployee: EmployeeForm = { name: "", role: "", place: "", phone: "", joinedOn: "", basic: "", advance: "0", weeklyOff: "", shiftHours: "", breakMin: "", pin: "", workCenterId: "", punchFrom: "", ...BLANK_BANK };
export const formFromEmployee = (r: EmployeeRow): EmployeeForm => ({ name: r.name, role: r.role, place: r.place, phone: r.phone, joinedOn: r.joinedOn ?? "", basic: String(r.basic || ""), advance: String(r.advance), weeklyOff: r.weeklyOff == null ? "" : String(r.weeklyOff), shiftHours: r.shiftHours ? String(r.shiftHours) : "", breakMin: r.breakMin ? String(r.breakMin) : "", pin: "", workCenterId: r.workCenterId ?? "", punchFrom: r.punchAnywhere ? "any" : r.workPlaceId ?? "", ...bankOf(r) });

/** Check the form and build the body web sends. Returns an error in plain words, or the body. */
export function employeeBody(f: EmployeeForm, isNew: boolean): { error: string } | { body: Record<string, unknown> } {
  if (!f.name.trim()) return { error: "Enter the employee's name." };
  if (f.phone.trim() && !/^[0-9+\- ()]{6,20}$/.test(f.phone.trim())) return { error: "Enter a phone number with digits only." };
  if (isNew && f.pin && !/^\d{4,6}$/.test(f.pin)) return { error: "The PIN is 4 to 6 digits." };
  const shift = Number(f.shiftHours) || 0;
  if (shift < 0 || shift > 24) return { error: "Daily hours must be between 0 and 24." };
  const brk = Math.floor(Number(f.breakMin) || 0);
  if (brk < 0 || brk > 480) return { error: "Break is at most 480 minutes." };
  const pay = checkBank(f);
  if ("error" in pay) return pay;
  return { body: { ...pay.bank, name: f.name.trim(), role: f.role.trim(), place: f.place.trim(), phone: f.phone.trim(), joinedOn: f.joinedOn || null, weeklyOff: f.weeklyOff === "" ? null : Number(f.weeklyOff), basic: Number(f.basic) || 0, advance: Number(f.advance) || 0, shiftHours: shift, breakMin: brk, workCenterId: f.workCenterId || null, punchAnywhere: f.punchFrom === "any", workPlaceId: f.punchFrom && f.punchFrom !== "any" ? f.punchFrom : null } };
}

/** Rows still to pay (a row with nothing left after the advance is not "payable"). */
export const payable = (rows: PayrollRow[]): PayrollRow[] => rows.filter((r) => !r.paidOn && r.netPay > 0);

/** Check a leave request the way web does. */
export function leaveProblem(f: { employeeId: string; fromDate: string; toDate: string }): string | null {
  if (!f.employeeId) return "Choose a person.";
  if (!f.fromDate) return "Pick the first day of the leave.";
  if (!f.toDate) return "Pick the last day of the leave.";
  if (f.toDate < f.fromDate) return "The last day cannot be before the first day.";
  return null;
}
