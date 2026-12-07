import { BadRequestException, ConflictException, Injectable } from "@nestjs/common";
import type { AttendanceGrid, EmployeeList, EmployeeRow, LeaveRow, PayrollView } from "@dhagabook/shared";
import { Db } from "../db/db.service";
import { insertRow, updateRow } from "../common/rows";

const WORKING_DAYS = 26;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

@Injectable()
export class HrService {
  constructor(private readonly db: Db) {}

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
  async decide(id: string, userId: string, teamId: string, status: "approved" | "rejected") {
    const l = (await this.db.one<{ employee_id: string; f: string; days: number; status: string }>("SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS f, days, status FROM leave_requests WHERE id = $1 FOR UPDATE", [id]))!;
    if (l.status !== "pending") throw new ConflictException("Already decided");
    await this.db.q("UPDATE leave_requests SET status = $2, decided_by = $3 WHERE id = $1", [id, status, userId]);
    if (status === "approved") await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) SELECT $1, $2, ($3::date + g), 'L' FROM generate_series(0, $4 - 1) g ON CONFLICT (team_id, employee_id, day) DO UPDATE SET mark = 'L'", [teamId, l.employee_id, l.f, l.days]);
  }

  /** Days paid = days marked present or weekly off; net pay is basic for the days paid out of 26 working days (capped at the full basic), less the advance. */
  async runPayroll(teamId: string, userId: string, month: string): Promise<PayrollView> {
    await this.db.q(`INSERT INTO payroll_entries (team_id, employee_id, month, basic, days_paid, advance, net_pay, created_by)
      SELECT $1, e.id, $2, e.basic, d.n, LEAST(e.advance, e.basic), GREATEST(round(e.basic * LEAST(d.n, ${WORKING_DAYS}) / ${WORKING_DAYS}.0, 2) - LEAST(e.advance, e.basic), 0), $3
      FROM employees e CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM attendance a WHERE a.employee_id = e.id AND a.mark IN ('P','W') AND to_char(a.day, 'YYYY-MM') = $2) d
      WHERE e.active AND e.basic > 0
      ON CONFLICT (team_id, employee_id, month) DO UPDATE SET basic = EXCLUDED.basic, days_paid = EXCLUDED.days_paid, advance = EXCLUDED.advance, net_pay = EXCLUDED.net_pay WHERE payroll_entries.paid_on IS NULL`, [teamId, month, userId]);
    return this.payroll(month);
  }
  async payroll(month: string): Promise<PayrollView> {
    const rows = await this.db.q<PayrollView["rows"][number]>(`SELECT p.id, p.employee_id AS "employeeId", e.name, p.basic::float8 AS basic, p.days_paid AS "daysPaid", p.advance::float8 AS advance, p.net_pay::float8 AS "netPay", to_char(p.paid_on, 'YYYY-MM-DD') AS "paidOn"
      FROM payroll_entries p JOIN employees e ON e.id = p.employee_id WHERE p.month = $1 ORDER BY e.name`, [month]);
    const r2 = (n: number) => Math.round(n * 100) / 100;
    return { month, rows, total: r2(rows.reduce((s, r) => s + r.basic, 0)), advance: r2(rows.reduce((s, r) => s + r.advance, 0)), toPay: r2(rows.reduce((s, r) => s + r.netPay, 0)) };
  }
}
