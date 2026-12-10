import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import { istToday } from "../today";
import { PaymentsService } from "../payments/payments.service";
import type { Ctx } from "../sales/sales.service";
import type { AttendanceGrid, EmployeeList, EmployeeRow, LeaveRow, PayrollView } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";

const WORKING_DAYS = 26;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

@Injectable()
export class HrService {
  constructor(private readonly db: Db, private readonly payments: PaymentsService) {}

  /** Salary already paid for a month is final: marks, leave and advances for those days cannot change until the payment is undone. */
  private async assertOpen(employeeId: string, from: string, to: string) {
    const hit = await this.db.one<{ month: string }>("SELECT month FROM payroll_entries WHERE employee_id = $1 AND paid_on IS NOT NULL AND month BETWEEN $2 AND $3 ORDER BY month LIMIT 1", [employeeId, from.slice(0, 7), to.slice(0, 7)]);
    if (hit) throw new ConflictException(`Salary for ${hit.month} is already paid. Undo that payment under Payroll first.`);
  }

  async employees(today: string): Promise<EmployeeList> {
    const rows = await this.db.q<EmployeeRow>(`SELECT e.id, e.name, e.role, e.place, e.phone, to_char(e.joined_on, 'YYYY-MM-DD') AS "joinedOn", e.basic::float8 AS basic, e.advance::float8 AS advance, e.active,
        CASE WHEN NOT e.active THEN 'unmarked' WHEN EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'approved' AND $1::date BETWEEN l.from_date AND l.to_date) THEN 'leave'
          ELSE coalesce((SELECT CASE a.mark WHEN 'P' THEN 'present' WHEN 'L' THEN 'leave' WHEN 'W' THEN 'off' ELSE 'absent' END FROM attendance a WHERE a.employee_id = e.id AND a.day = $1::date), 'unmarked') END AS today
      FROM employees e ORDER BY e.active DESC, e.name LIMIT 1000`, [today]);
    const act = rows.filter((r) => r.active);
    return { rows, total: act.length, presentToday: act.filter((r) => r.today === "present").length, onLeaveToday: act.filter((r) => r.today === "leave").length };
  }
  createEmployee(teamId: string, userId: string, b: object) { return insertRow(this.db, "employees", teamId, { ...b, createdBy: userId }); }
  updateEmployee(id: string, b: object) { return updateRow(this.db, "employees", id, b); }

  /** Removing someone also removes their attendance and leave; a person who was ever paid salary stays in the books (mark them as left). */
  async deleteEmployee(id: string) {
    if (await this.db.one("SELECT 1 FROM payroll_entries WHERE employee_id = $1 AND paid_on IS NOT NULL", [id])) throw new ConflictException("Salary has been paid to this person, so they stay in your books. Mark them as left instead.");
    await this.db.q("DELETE FROM payroll_entries WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM attendance WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM leave_requests WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM employees WHERE id = $1", [id]);
  }

  async attendance(month: string): Promise<AttendanceGrid> {
    const [y, m] = month.split("-").map(Number) as [number, number];
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const emps = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM employees WHERE active ORDER BY name LIMIT 1000");
    const marks = await this.db.q<{ employee_id: string; d: number; mark: string }>(
      "SELECT employee_id, extract(day FROM day)::int AS d, mark FROM attendance WHERE day >= ($1 || '-01')::date AND day < (($1 || '-01')::date + interval '1 month')", [month]);
    const by = new Map<string, Record<string, string>>();
    for (const x of marks) { const o = by.get(x.employee_id) ?? {}; o[String(x.d)] = x.mark; by.set(x.employee_id, o); }
    return { month, days, employees: emps.map((e) => { const mk = by.get(e.id) ?? {}; return { id: e.id, name: e.name, marks: mk, total: Object.values(mk).filter((v) => v === "P" || v === "W").length }; }) };
  }
  async mark(employeeId: string, teamId: string, date: string, mark: string | null) {
    if (!(await this.db.one("SELECT 1 FROM employees WHERE id = $1", [employeeId]))) throw new BadRequestException("Unknown employee");
    if (date > istToday()) throw new BadRequestException("Attendance cannot be marked for a day that has not come yet");
    await this.assertOpen(employeeId, date, date);
    if (mark === null) await this.db.q("DELETE FROM attendance WHERE employee_id = $1 AND day = $2", [employeeId, date]);
    else await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) VALUES ($1,$2,$3,$4) ON CONFLICT (team_id, employee_id, day) DO UPDATE SET mark = EXCLUDED.mark", [teamId, employeeId, date, mark]);
  }
  /** Everyone active who has no mark for the day is marked present. */
  async markToday(teamId: string, date: string): Promise<number> {
    const r = await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) SELECT $1, e.id, $2::date, 'P' FROM employees e WHERE e.active ON CONFLICT (team_id, employee_id, day) DO NOTHING RETURNING id", [teamId, date]);
    return r.length;
  }

  leaves(): Promise<LeaveRow[]> {
    return this.db.q<LeaveRow>(`SELECT l.id, l.employee_id AS "employeeId", e.name, l.type, to_char(l.from_date, 'YYYY-MM-DD') AS "fromDate", to_char(l.to_date, 'YYYY-MM-DD') AS "toDate", l.days, l.reason, l.status
      FROM leave_requests l JOIN employees e ON e.id = l.employee_id ORDER BY l.from_date DESC, l.id DESC LIMIT 1000`);
  }
  async createLeave(teamId: string, userId: string, b: { employeeId: string; fromDate: string; toDate: string; type: string; reason: string }) {
    if (!(await this.db.one("SELECT 1 FROM employees WHERE id = $1", [b.employeeId]))) throw new BadRequestException("Unknown employee");
    return insertRow(this.db, "leave_requests", teamId, { ...b, days: daysBetween(b.fromDate, b.toDate), createdBy: userId });
  }
  async updateLeave(id: string, b: { fromDate?: string; toDate?: string; type?: string; reason?: string }) {
    const cur = (await this.db.one<{ f: string; t: string; status: string }>("SELECT to_char(from_date,'YYYY-MM-DD') AS f, to_char(to_date,'YYYY-MM-DD') AS t, status FROM leave_requests WHERE id = $1", [id]))!;
    if (cur.status !== "pending") throw new ConflictException("Only a pending request can be edited");
    const f = b.fromDate ?? cur.f, t = b.toDate ?? cur.t;
    if (t < f) throw new BadRequestException("End date is before the start date");
    await updateRow(this.db, "leave_requests", id, { type: b.type, reason: b.reason, fromDate: f, toDate: t, days: daysBetween(f, t) });
  }
  /**
   * Approve writes L on every day of the leave (a weekly off stays off); reject ends a pending request; cancel takes an approved leave back
   * and clears those L marks. Months whose salary is already paid cannot be touched.
   */
  async decide(id: string, userId: string, teamId: string, status: "approved" | "rejected" | "cancelled") {
    const l = (await this.db.one<{ employee_id: string; f: string; t: string; days: number; status: string }>("SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS f, to_char(to_date,'YYYY-MM-DD') AS t, days, status FROM leave_requests WHERE id = $1 FOR UPDATE", [id]))!;
    if (status === "cancelled") {
      if (l.status !== "approved") throw new ConflictException("Only an approved leave can be cancelled");
      await this.assertOpen(l.employee_id, l.f, l.t);
      await this.db.q("DELETE FROM attendance WHERE employee_id = $1 AND mark = 'L' AND day BETWEEN $2::date AND $3::date", [l.employee_id, l.f, l.t]);
      await this.db.q("UPDATE leave_requests SET status = 'cancelled', decided_by = $2 WHERE id = $1", [id, userId]);
      return;
    }
    if (l.status !== "pending") throw new ConflictException("Already decided");
    if (status === "approved") {
      await this.assertOpen(l.employee_id, l.f, l.t);
      const clash = await this.db.one<{ n: number }>("SELECT count(*)::int AS n FROM leave_requests o WHERE o.employee_id = $1 AND o.status = 'approved' AND o.id <> $2 AND o.from_date <= $4::date AND o.to_date >= $3::date", [l.employee_id, id, l.f, l.t]);
      if (clash && clash.n > 0) throw new ConflictException("This employee already has an approved leave on some of these days");
    }
    await this.db.q("UPDATE leave_requests SET status = $2, decided_by = $3 WHERE id = $1", [id, status, userId]);
    if (status === "approved") await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) SELECT $1, $2, ($3::date + g), 'L' FROM generate_series(0, $4 - 1) g ON CONFLICT (team_id, employee_id, day) DO UPDATE SET mark = 'L' WHERE attendance.mark <> 'W'", [teamId, l.employee_id, l.f, l.days]);
  }

  private static readonly LIVE = `SELECT e.id AS "employeeId", e.name, e.id AS emp_id,
      coalesce(p.basic, e.basic) AS basic, coalesce(p.days_paid, d.n) AS "daysPaid", coalesce(p.advance, LEAST(e.advance, e.basic)) AS advance,
      coalesce(p.net_pay, GREATEST(round(e.basic * LEAST(d.n, ${WORKING_DAYS}) / ${WORKING_DAYS}.0, 2) - LEAST(e.advance, e.basic), 0)) AS net_pay,
      to_char(p.paid_on, 'YYYY-MM-DD') AS "paidOn", ac.name AS "accountName", p.id AS entry_id
    FROM employees e
    LEFT JOIN payroll_entries p ON p.employee_id = e.id AND p.month = $1 AND p.paid_on IS NOT NULL
    LEFT JOIN accounts ac ON ac.id = p.account_id
    CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM attendance a WHERE a.employee_id = e.id AND a.mark IN ('P','W') AND to_char(a.day, 'YYYY-MM') = $1) d
    WHERE (e.active AND e.basic > 0) OR p.id IS NOT NULL`;

  /**
   * The month's payroll is always worked out from the attendance as it is now: mark a day or approve a leave and it changes by itself.
   * Once a salary is paid its figures are saved and stay as they were. Days paid = days present or weekly off; net pay is basic for those days out of 26, less the advance.
   */
  async payroll(month: string): Promise<PayrollView> {
    const rows = await this.db.q<PayrollView["rows"][number] & { entry_id: string | null; net_pay: number }>(`SELECT * FROM (${HrService.LIVE}) t ORDER BY name`, [month]);
    const out = rows.map(({ entry_id, net_pay, emp_id, ...r }: any) => ({ ...r, id: entry_id ?? emp_id, basic: Number(r.basic), advance: Number(r.advance), netPay: Number(net_pay) })); // eslint-disable-line @typescript-eslint/no-explicit-any
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return { month, rows: out, total: r2(out.reduce((s, r) => s + r.basic, 0)), advance: r2(out.reduce((s, r) => s + r.advance, 0)), toPay: r2(out.filter((r) => !r.paidOn).reduce((s, r) => s + r.netPay, 0)) };
  }
  /** Kept for old callers: the payroll no longer needs running, it is always current. */
  runPayroll(_teamId: string, _userId: string, month: string): Promise<PayrollView> { return this.payroll(month); }

  /** Pay salaries: each becomes an expense in the chosen account, the advance recovered is taken off the employee, and the month is locked for them. */
  async pay(ctx: Ctx, month: string, accountId: string, date: string | undefined, only?: string[]): Promise<PayrollView> {
    const acc = await this.db.one<{ kind: string }>("SELECT kind FROM accounts WHERE id = $1 AND NOT archived", [accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    const when = date ?? istToday();
    if (when < `${month}-01`) throw new BadRequestException("Salary cannot be paid before the month starts");
    const todo = (await this.payroll(month)).rows.filter((r) => !r.paidOn && (!only || only.includes(r.employeeId)));
    if (todo.length === 0) throw new ConflictException("Nobody is left to pay for this month");
    for (const r of todo) {
      let expenseId: string | null = null;
      if (r.netPay > 0) {
        await this.payments.addExpense(ctx, { accountId, category: "Salary", amount: r.netPay, date: when, note: `Salary ${month} for ${r.name}`, mode: acc.kind === "bank" ? "bank" : "cash", paidTo: r.name });
        expenseId = (await this.db.one<{ id: string }>("SELECT id FROM expenses WHERE account_id = $1 AND category = 'Salary' AND paid_to = $2 AND note = $3 ORDER BY created_at DESC LIMIT 1", [accountId, r.name, `Salary ${month} for ${r.name}`]))?.id ?? null;
      }
      await this.db.q(`INSERT INTO payroll_entries (team_id, employee_id, month, basic, days_paid, advance, net_pay, paid_on, account_id, expense_id, created_by)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT (team_id, employee_id, month) DO UPDATE SET basic = EXCLUDED.basic, days_paid = EXCLUDED.days_paid, advance = EXCLUDED.advance, net_pay = EXCLUDED.net_pay, paid_on = EXCLUDED.paid_on, account_id = EXCLUDED.account_id, expense_id = EXCLUDED.expense_id`,
        [ctx.teamId, r.employeeId, month, r.basic, r.daysPaid, r.advance, r.netPay, when, accountId, expenseId, ctx.userId]);
      if (r.advance > 0) await this.db.q("UPDATE employees SET advance = GREATEST(advance - $2, 0) WHERE id = $1", [r.employeeId, r.advance]);
    }
    return this.payroll(month);
  }

  /** Take a salary payment back: the expense goes, the advance is owed again, and the month is open for that person. */
  async undoPay(ctx: Ctx, month: string, employeeId: string): Promise<PayrollView> {
    const e = await this.db.one<{ id: string; expense_id: string | null; advance: number }>("SELECT id, expense_id, advance::float8 AS advance FROM payroll_entries WHERE employee_id = $1 AND month = $2 AND paid_on IS NOT NULL FOR UPDATE", [employeeId, month]);
    if (!e) throw new BadRequestException("That salary is not marked paid");
    if (e.expense_id) await this.payments.deleteExpense(ctx, e.expense_id);
    if (e.advance > 0) await this.db.q("UPDATE employees SET advance = advance + $2 WHERE id = $1", [employeeId, e.advance]);
    await this.db.q("DELETE FROM payroll_entries WHERE id = $1", [e.id]);
    return this.payroll(month);
  }
}
