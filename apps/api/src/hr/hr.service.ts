import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { istToday } from "../today";
import { hashPassword, randomToken, verifyPassword } from "../auth/crypto";
import { PaymentsService } from "../payments/payments.service";
import type { Ctx } from "../sales/sales.service";
import type { AuthInfo } from "../auth/auth.guard";
import { nearestPlace, punchInProblem, type PunchAt, type PunchPlace, type PunchSpot, type WorkPlace, type WorkPlaceInput } from "@dhagabook/shared";
import { CompanyService } from "../settings/company.service";
import { slipPdf } from "./slip-pdf";
import type { AttendanceGrid, DayLog, DayStatus, EmployeeList, EmployeeLog, EmployeeRow, LeaveRow, MyDay, NoEmployee, PayrollDue, PayrollView, PublicPunchPage, PunchFound, PunchLinkInfo, PunchPhoto, TodayRow } from "@dhagabook/shared";
import type { PUNCH_KINDS } from "@dhagabook/shared";
import { WORKED } from "../common/step-time";
import { ArchiveService } from "../archive/archive.service";
import { Db } from "../db/db.service";
import { storedRole } from "../settings/roles.service";
import { insertRow, updateRow } from "../common/rows";

/** Daily ceilings on selfie punches through the shop link (a real day needs a handful per person). */
const LINK_PUNCHES_PER_PERSON_DAY = 20, LINK_PUNCHES_PER_LINK_DAY = 1000;
const daysBetween = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000) + 1;

@Injectable()
export class HrService {
  constructor(private readonly db: Db, private readonly archive: ArchiveService, private readonly payments: PaymentsService, private readonly company: CompanyService) {}

  /** Salary already paid for a month is final: marks, leave and advances for those days cannot change until the payment is undone. */
  private async assertOpen(employeeId: string, from: string, to: string) {
    const hit = await this.db.one<{ month: string }>("SELECT month FROM payroll_entries WHERE employee_id = $1 AND paid_on IS NOT NULL AND month BETWEEN $2 AND $3 ORDER BY month LIMIT 1", [employeeId, from.slice(0, 7), to.slice(0, 7)]);
    if (hit) throw new ConflictException(`Salary for ${hit.month} is already paid. Undo that payment under Payroll first.`);
  }

  async employees(today: string): Promise<EmployeeList> {
    const rows = await this.db.q<EmployeeRow>(`SELECT e.work_place_id AS "workPlaceId", e.punch_anywhere AS "punchAnywhere", e.work_center_id AS "workCenterId", coalesce((SELECT w.name FROM work_centers w WHERE w.id = e.work_center_id), '') AS "workCenter", (SELECT u.email FROM users u WHERE u.id = e.user_id) AS "loginEmail", e.user_id AS "userId", (SELECT coalesce(m.role_id::text, m.role) FROM team_members m WHERE m.team_id = e.team_id AND m.user_id = e.user_id) AS access, (SELECT r.name FROM team_members m JOIN team_roles r ON r.team_id = m.team_id AND r.id = m.role_id WHERE m.team_id = e.team_id AND m.user_id = e.user_id) AS "accessName", e.pin_hash IS NOT NULL AS "hasPin", e.id, e.name, e.role, e.place, e.phone, to_char(e.joined_on, 'YYYY-MM-DD') AS "joinedOn", e.basic::float8 AS basic, e.advance::float8 AS advance, e.break_min AS "breakMin", e.shift_hours::float8 AS "shiftHours", e.weekly_off AS "weeklyOff", e.active, to_char(e.left_on, 'YYYY-MM-DD') AS "leftOn", e.left_reason AS "leftReason", e.bank_name AS "bankName", e.bank_account_name AS "bankAccountName", e.bank_account_no AS "bankAccountNo", e.bank_ifsc AS "bankIfsc", e.upi_id AS "upiId",
        CASE WHEN NOT e.active THEN 'unmarked' WHEN EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'approved' AND $1::date BETWEEN l.from_date AND l.to_date) THEN 'leave'
          ELSE coalesce((SELECT CASE a.mark WHEN 'P' THEN 'present' WHEN 'L' THEN 'leave' WHEN 'W' THEN 'off' WHEN 'H' THEN 'present' ELSE 'absent' END FROM attendance a WHERE a.employee_id = e.id AND a.day = $1::date), CASE WHEN e.weekly_off = extract(dow FROM $1::date) THEN 'off' ELSE 'unmarked' END) END AS today
      FROM employees e ORDER BY e.active DESC, e.name LIMIT 1000`, [today]);
    const act = rows.filter((r) => r.active);
    return { rows, total: act.length, presentToday: act.filter((r) => r.today === "present").length, onLeaveToday: act.filter((r) => r.today === "leave").length };
  }
  /** The database would refuse an unknown place too, but not in words. */
  private async knownPlace(b: { workPlaceId?: string | null }) {
    if (b.workPlaceId && !(await this.db.one("SELECT 1 FROM work_places WHERE id = $1", [b.workPlaceId]))) throw new BadRequestException("That work location no longer exists. Choose another one.");
  }
  async createEmployee(teamId: string, userId: string, b: { workPlaceId?: string | null }) { await this.knownPlace(b); return insertRow(this.db, "employees", teamId, { ...b, createdBy: userId }); }
  async updateEmployee(id: string, b: { workPlaceId?: string | null }) { await this.knownPlace(b); return updateRow(this.db, "employees", id, b); }


  // ---------- employee login, punches and breaks ----------
  /**
   * Give an employee a login with a role in the team (Employee, only their own attendance, when none is named), or reset the one they have.
   * The login is a normal team member, so it shows under Users too. Once someone has more than the Employee role, only the owner may change
   * their password, email or role: otherwise a manager could take over another manager's account.
   */
  async setLogin(a: AuthInfo, id: string, x: { email: string; password: string; role?: string }) {
    const teamId = a.teamId!, { email, role } = x, to = await storedRole(this.db, role ?? "employee");
    const e = (await this.db.one<{ name: string; user_id: string | null; role: string | null }>("SELECT e.name, e.user_id, (SELECT coalesce(m.role_id::text, m.role) FROM team_members m WHERE m.team_id = e.team_id AND m.user_id = e.user_id) AS role FROM employees e WHERE e.id = $1 FOR UPDATE", [id]))!;
    if (e.user_id && e.role) {
      if (e.role === "owner" || (a.role !== "owner" && (e.role !== "employee" || (role && role !== e.role)))) throw new ForbiddenException("Only the owner can change this person's login or access");
      if (await this.db.one("SELECT 1 FROM users WHERE lower(email) = $1 AND id <> $2", [email, e.user_id])) throw new ConflictException("That email already has an account");
      await this.db.q("UPDATE users SET email = $2, password_hash = $3, failed_logins = 0, locked_until = NULL WHERE id = $1", [e.user_id, email, await hashPassword(x.password)]);
      await this.db.q("UPDATE refresh_sessions SET revoked_at = now() WHERE user_id = $1 AND revoked_at IS NULL", [e.user_id]);
      if (role) await this.db.q("UPDATE team_members SET role = $3, role_id = $4 WHERE team_id = $1 AND user_id = $2", [teamId, e.user_id, to.role, to.roleId]);
      return;
    }
    if (await this.db.one("SELECT 1 FROM users WHERE lower(email) = $1", [email])) throw new ConflictException("That email already has an account. Use a different email for this employee.");
    const u = (await this.db.one<{ id: string }>("INSERT INTO users (email, name, password_hash, email_verified_at) VALUES ($1, $2, $3, now()) RETURNING id", [email, e.name, await hashPassword(x.password)]))!;
    await this.db.q("INSERT INTO team_members (team_id, user_id, role, role_id) VALUES ($1, $2, $3, $4)", [teamId, u.id, to.role, to.roleId]);
    await this.db.q("UPDATE employees SET user_id = $2 WHERE id = $1", [id, u.id]);
  }
  /** Take the login away, whatever its role: they can no longer sign in to this team. Their attendance history stays. */
  async removeLogin(id: string) {
    await this.db.q("DELETE FROM team_members m USING employees e WHERE e.id = $1 AND m.team_id = e.team_id AND m.user_id = e.user_id AND m.role <> 'owner'", [id]);
    await this.db.q("UPDATE employees SET user_id = NULL WHERE id = $1", [id]);
  }

  private summarize(ev: { kind: string; at: Date }[], now: Date, fixedBreakMin = 0) {
    let inAt: Date | null = null, outAt: Date | null = null, brk = 0, bs: Date | null = null;
    for (const e of ev) {
      if (e.kind === "in") inAt ??= e.at;
      else if (fixedBreakMin > 0 && (e.kind === "break_start" || e.kind === "break_end")) continue; // a fixed break ignores break punches
      else if (e.kind === "break_start") bs = e.at;
      else if (e.kind === "break_end" && bs) { brk += e.at.getTime() - bs.getTime(); bs = null; }
      else if (e.kind === "out") outAt = e.at;
    }
    const end = outAt ?? now;
    if (bs && !outAt) brk += end.getTime() - bs.getTime();
    if (fixedBreakMin > 0) brk = inAt ? Math.min(fixedBreakMin * 60000, Math.max(end.getTime() - inAt.getTime(), 0)) : 0;
    const worked = inAt ? Math.max(end.getTime() - inAt.getTime() - brk, 0) : 0;
    const last = ev.at(-1);
    const status: DayStatus = !inAt ? "not_in" : outAt ? "out" : bs ? "on_break" : "working";
    return { inAt, outAt, breakMin: Math.round(brk / 60000), workedMin: Math.round(worked / 60000), status, since: last ? last.at.toISOString() : null };
  }
  /** The fixed break and daily hours set on the employee (0 = not set). */
  private async shift(id: string): Promise<{ breakMin: number; shiftMin: number }> {
    const r = await this.db.one<{ b: number; s: number }>("SELECT break_min AS b, round(shift_hours * 60)::int AS s FROM employees WHERE id = $1", [id]);
    return { breakMin: r?.b ?? 0, shiftMin: r?.s ?? 0 };
  }
  private static hm(d: Date | null) { return d ? d.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" }) : null; }

  /** Every punch of a month grouped by day, with the attendance mark beside it. */
  async dayLog(employeeId: string, month: string): Promise<{ daysPresent: number; workedMin: number; rows: DayLog[] }> {
    const ev = await this.db.q<{ day: string; kind: string; at: Date }>("SELECT to_char(day,'YYYY-MM-DD') AS day, kind, at FROM attendance_events WHERE employee_id = $1 AND to_char(day,'YYYY-MM') = $2 ORDER BY at", [employeeId, month]);
    const marks = await this.db.q<{ day: string; mark: string }>("SELECT to_char(day,'YYYY-MM-DD') AS day, mark FROM attendance WHERE employee_id = $1 AND to_char(day,'YYYY-MM') = $2", [employeeId, month]);
    const byDay = new Map<string, { kind: string; at: Date }[]>();
    for (const e of ev) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
    const days = new Set([...byDay.keys(), ...marks.map((m) => m.day)]);
    const spots = await this.spots("employee_id = $1 AND to_char(day,'YYYY-MM') = $2", [employeeId, month]), at = (day: string, kind: string) => spots.find((s) => s.day === day && s.kind === kind)?.spot ?? null;
    const now = new Date(), fx = (await this.shift(employeeId)).breakMin;
    const rows = [...days].sort().reverse().map((date) => {
      const x = this.summarize(byDay.get(date) ?? [], now, fx);
      return { inSpot: at(date, "in"), outSpot: at(date, "out"), date, mark: marks.find((m) => m.day === date)?.mark ?? "", inAt: HrService.hm(x.inAt), outAt: HrService.hm(x.outAt), breakMin: x.breakMin, workedMin: x.workedMin };
    });
    return { daysPresent: marks.filter((m) => m.mark === "P").length, workedMin: rows.reduce((t, r) => t + r.workedMin, 0), rows };
  }
  async employeeLog(id: string, month: string): Promise<EmployeeLog> {
    const e = (await this.db.one<{ id: string; name: string; email: string | null; pin: boolean; advance: number }>("SELECT e.id, e.name, e.advance::float8 AS advance, e.pin_hash IS NOT NULL AS pin, (SELECT u.email FROM users u WHERE u.id = e.user_id) AS email FROM employees e WHERE e.id = $1", [id]))!;
    return { employee: { id: e.id, name: e.name, loginEmail: e.email, hasPin: e.pin, advance: e.advance }, month, ...(await this.dayLog(id, month)) };
  }

  /** The owner's board: who is in, on a break or gone home right now. */
  async todayBoard(): Promise<TodayRow[]> {
    const day = istToday();
    const emps = await this.db.q<{ id: string; name: string; has_login: boolean; mark: string | null; leave: boolean; fb: number; sm: number }>(
      `SELECT e.id, e.name, e.break_min AS fb, round(e.shift_hours * 60)::int AS sm, e.user_id IS NOT NULL AS has_login, (SELECT a.mark FROM attendance a WHERE a.employee_id = e.id AND a.day = $1::date) AS mark,
              EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'approved' AND $1::date BETWEEN l.from_date AND l.to_date) AS leave
       FROM employees e WHERE e.active ORDER BY e.name`, [day]);
    const ev = await this.db.q<{ employee_id: string; kind: string; at: Date }>("SELECT employee_id, kind, at FROM attendance_events WHERE day = $1::date ORDER BY at", [day]);
    const ph = await this.db.q<{ id: string; employee_id: string; kind: string }>("SELECT id, employee_id, kind FROM attendance_events WHERE day = $1::date AND kind IN ('in','out') AND photo IS NOT NULL ORDER BY at", [day]);
    const face = (id: string, kind: string) => ph.filter((v) => v.employee_id === id && v.kind === kind).at(-1)?.id ?? null;
    const spots = await this.spots("day = $1::date", [day]), at = (id: string, kind: string) => spots.find((s) => s.employeeId === id && s.kind === kind)?.spot ?? null;
    const now = new Date();
    return emps.map((e) => {
      const x = this.summarize(ev.filter((v) => v.employee_id === e.id), now, e.fb);
      return { inSpot: at(e.id, "in"), outSpot: at(e.id, "out"), id: e.id, name: e.name, mark: e.mark ?? "", status: e.leave || e.mark === "L" ? "leave" : x.status, inAt: HrService.hm(x.inAt), outAt: HrService.hm(x.outAt), breakMin: x.breakMin, workedMin: x.workedMin, hasLogin: e.has_login, shiftMin: e.sm, fixedBreakMin: e.fb, inPhotoId: face(e.id, "in"), outPhotoId: face(e.id, "out") };
    });
  }

  private async myEmployee(userId: string) {
    const e = await this.db.one<{ id: string; name: string }>("SELECT id, name FROM employees WHERE user_id = $1 AND active", [userId]);
    if (!e) throw new NotFoundException("No employee profile is linked to this login");
    return e;
  }
  /** A login with no employee record (the owner) gets a plain "not linked" answer, not a 404. */
  async myDay(userId: string, month?: string): Promise<MyDay | NoEmployee> {
    const e = await this.db.one<{ id: string; name: string }>("SELECT id, name FROM employees WHERE user_id = $1 AND active", [userId]);
    return e ? this.dayFor(e, month) : { linked: false };
  }
  async dayFor(e: { id: string; name: string }, month?: string): Promise<MyDay> {
    const day = istToday();
    const ev = await this.db.q<{ kind: string; at: Date }>("SELECT kind, at FROM attendance_events WHERE employee_id = $1 AND day = $2::date ORDER BY at", [e.id, day]);
    const sh = await this.shift(e.id), x = this.summarize(ev, new Date(), sh.breakMin);
    const onLeave = !!(await this.db.one("SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status = 'approved' AND $2::date BETWEEN from_date AND to_date", [e.id, day]));
    const punchPlaces: PunchPlace[] = (await this.placesFor(e.id)).map((p) => ({ name: p.name, radiusM: p.radiusM }));
    return { punchPlaces, breakTaken: ev.some((v) => v.kind === "break_end"), employee: e, date: day, status: onLeave && x.status === "not_in" ? "leave" : x.status, since: x.since, events: ev.map((v) => ({ kind: v.kind, t: HrService.hm(v.at)! })), inAt: HrService.hm(x.inAt), outAt: HrService.hm(x.outAt), breakMin: x.breakMin, workedMin: x.workedMin, shiftMin: sh.shiftMin, fixedBreakMin: sh.breakMin, month: await this.dayLog(e.id, month ?? day.slice(0, 7)) };
  }
  /** Punch in, start or end a break, punch out. Only in the right order; punching in marks the day present. */
  async punch(userId: string, teamId: string, kind: (typeof PUNCH_KINDS)[number], at?: PunchAt): Promise<MyDay> {
    return this.punchAs(await this.myEmployee(userId), teamId, kind, "login", null, { at });
  }
  async punchAs(e: { id: string; name: string }, teamId: string, kind: (typeof PUNCH_KINDS)[number], source: "login" | "link", photo: Buffer | null, origin: { ip?: string; device?: string; at?: PunchAt } = {}): Promise<MyDay> {
    const day = istToday();
    await this.dropOldPhotos();
    await this.db.q("SELECT 1 FROM employees WHERE id = $1 FOR UPDATE", [e.id]); // two taps at once cannot both pass the checks
    const today = await this.dayFor(e), cur = today.status;
    const ok: Record<string, string[]> = { not_in: ["in"], working: ["break_start", "out"], on_break: ["break_end"], out: [], leave: [] };
    if (cur === "leave") throw new ConflictException("You are on approved leave today");
    if (!ok[cur]!.includes(kind)) throw new ConflictException(cur === "out" ? "You have already punched out for today" : cur === "on_break" ? "End your break first" : cur === "not_in" ? "Punch in first" : kind === "in" ? "You are already punched in" : "That is not possible right now");
    const fixed = (await this.shift(e.id)).breakMin;
    if (fixed > 0 && (kind === "break_start" || kind === "break_end")) throw new ConflictException(`Your break is fixed at ${fixed} minutes and is taken off automatically. Just punch out when you finish.`);
    if (kind === "break_start" && today.breakTaken) throw new ConflictException(`You have already taken your break today (${today.breakMin} min). Just punch out when you finish.`);
    await this.assertOpen(e.id, day, day);
    // Only punching in needs the right place. Breaks and going home are never refused, only noted: someone who has left must still be able to punch out.
    const must = await this.placesFor(e.id), at = origin.at, problem = kind === "in" ? punchInProblem(at, must) : null;
    if (problem) throw new BadRequestException(problem);
    const near = at && (nearestPlace(at, must) ?? nearestPlace(at, await this.places()));
    if (source === "link") {
      // A leaked link must not be able to fill the database: a cap per person and one for the whole link, per day.
      const n = await this.db.one<{ p: number; t: number }>("SELECT count(*) FILTER (WHERE employee_id = $1)::int AS p, count(*)::int AS t FROM attendance_events WHERE day = $2::date AND source = 'link'", [e.id, day]);
      if ((n?.p ?? 0) >= LINK_PUNCHES_PER_PERSON_DAY || (n?.t ?? 0) >= LINK_PUNCHES_PER_LINK_DAY) throw new ConflictException("Too many punches today. Ask your manager.");
    }
    await this.db.q("INSERT INTO attendance_events (team_id, employee_id, day, kind, source, photo, ip, device, lat, lng, accuracy_m, place, distance_m, inside) VALUES ($1, $2, $3::date, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)", [teamId, e.id, day, kind, source, photo, origin.ip?.slice(0, 64) ?? null, origin.device?.slice(0, 200) ?? null,
      at?.lat ?? null, at?.lng ?? null, at ? Math.round(at.accuracyM) : null, near?.place.name ?? null, near?.distanceM ?? null, near?.inside ?? null]);
    // Gone home: the clock of a step still running under this name stops, so the night is not counted.
    if (kind === "out") await this.db.q(`WITH x AS (UPDATE work_orders SET worked_sec = ${WORKED}, running_since = NULL WHERE employee_id = $2 AND status = 'in_progress' AND running_since IS NOT NULL RETURNING name, plan_id)
      INSERT INTO audit_log (team_id, book, action, entity, entity_id, detail) SELECT $1, 'gst', 'Paused', 'shop floor', x.plan_id, $3 || ': ' || x.name || ', ' || p.number || ' (punched out)' FROM x JOIN production_plans p ON p.id = x.plan_id`, [teamId, e.id, e.name]);
    if (kind === "in") await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) VALUES ($1, $2, $3::date, 'P') ON CONFLICT (team_id, employee_id, day) DO UPDATE SET mark = 'P' WHERE attendance.mark = 'A'", [teamId, e.id, day]);
    return this.dayFor(e);
  }

  /** Punch selfies and the exact point are personal data: kept 60 days, then dropped (the time, place name and distance stay). Runs on every punch, for this company only. */
  async dropOldPhotos(): Promise<number> {
    return (await this.db.q<{ n: number }>("WITH d AS (UPDATE attendance_events SET photo = NULL, lat = NULL, lng = NULL WHERE (photo IS NOT NULL OR lat IS NOT NULL) AND at < now() - interval '60 days' RETURNING 1) SELECT count(*)::int AS n FROM d"))[0]?.n ?? 0;
  }

  // ---------- work locations: where people may punch in ----------
  places(): Promise<WorkPlace[]> {
    return this.db.q<WorkPlace>(`SELECT p.id, p.name, p.lat, p.lng, p.radius_m AS "radiusM", p.roles, (SELECT count(*)::int FROM employees e WHERE e.work_place_id = p.id AND e.active AND NOT e.punch_anywhere) AS people FROM work_places p ORDER BY lower(p.name)`);
  }
  /** Where this person must be to punch in (empty = anywhere): what is set on them by name comes before what their role says. No login counts as the Employee role. */
  private placesFor(employeeId: string): Promise<{ name: string; lat: number; lng: number; radiusM: number }[]> {
    return this.db.q(`SELECT p.name, p.lat, p.lng, p.radius_m AS "radiusM" FROM employees e JOIN work_places p ON p.team_id = e.team_id
        AND CASE WHEN e.work_place_id IS NOT NULL THEN p.id = e.work_place_id
          ELSE coalesce((SELECT coalesce(m.role_id::text, m.role) FROM team_members m WHERE m.team_id = e.team_id AND m.user_id = e.user_id), 'employee') = ANY (p.roles) END
      WHERE e.id = $1 AND NOT e.punch_anywhere ORDER BY lower(p.name)`, [employeeId]);
  }
  /** Where the in and out punches of some days were made. `where` is a constant of this file, never input. */
  private async spots(where: string, args: unknown[]): Promise<{ employeeId: string; day: string; kind: string; spot: PunchSpot }[]> {
    const r = await this.db.q<PunchSpot & { employeeId: string; day: string; kind: string }>(`SELECT employee_id AS "employeeId", to_char(day,'YYYY-MM-DD') AS day, kind, place, distance_m AS "distanceM", coalesce(inside, false) AS inside, lat, lng, accuracy_m AS "accuracyM"
      FROM attendance_events WHERE ${where} AND kind IN ('in','out') AND accuracy_m IS NOT NULL ORDER BY at`, args);
    return r.map(({ employeeId, day, kind, ...spot }) => ({ employeeId, day, kind, spot }));
  }
  /** Adds a place, or changes the one with this id. */
  async savePlace(teamId: string, b: WorkPlaceInput, id: string | null = null): Promise<{ id: string }> {
    const roles = [...new Set(b.roles)];
    for (const r of roles) await storedRole(this.db, r);
    if (await this.db.one("SELECT 1 FROM work_places WHERE lower(name) = lower($1) AND id IS DISTINCT FROM $2::uuid", [b.name, id])) throw new ConflictException(`You already have a location called "${b.name}".`);
    const v = [b.name, b.lat, b.lng, b.radiusM, roles];
    return (await (id ? this.db.one<{ id: string }>("UPDATE work_places SET name = $1, lat = $2, lng = $3, radius_m = $4, roles = $5 WHERE id = $6 RETURNING id", [...v, id])
      : this.db.one<{ id: string }>("INSERT INTO work_places (name, lat, lng, radius_m, roles, team_id) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id", [...v, teamId])))!;
  }
  /** People set to it go back to what their role says. Past punches keep its name. */
  async deletePlace(id: string) { await this.db.q("DELETE FROM work_places WHERE id = $1", [id]); }

  // ---------- the shop attendance link (PIN + selfie, no account) ----------
  async getLink(): Promise<PunchLinkInfo> {
    const r = await this.db.one<{ key: string; expiresAt: string | null }>("SELECT key, to_char(expires_at AT TIME ZONE 'Asia/Kolkata', 'YYYY-MM-DD') AS \"expiresAt\" FROM punch_links");
    return { key: r?.key ?? null, expiresAt: r?.expiresAt ?? null };
  }
  /** Create the link, or replace it: the old link stops working at once. `days` makes it end that many days from now (null = never). */
  async newLink(teamId: string, days: number | null = null): Promise<{ key: string }> {
    const key = randomToken(24);
    await this.db.q("INSERT INTO punch_links (team_id, key, expires_at) VALUES ($1, $2, CASE WHEN $3::int IS NULL THEN NULL ELSE now() + make_interval(days => $3::int) END) ON CONFLICT (team_id) DO UPDATE SET key = EXCLUDED.key, created_at = now(), expires_at = EXCLUDED.expires_at", [teamId, key, days]);
    return { key };
  }
  async stopLink() { await this.db.q("DELETE FROM punch_links"); }
  async setPin(id: string, pin: string) { await this.db.q("UPDATE employees SET pin_hash = $2, pin_failed = 0, pin_locked_until = NULL WHERE id = $1", [id, await hashPassword(pin)]); }
  /** The page people open from the link: only the shop's name. The staff list is not shown to anyone who has the link. */
  async publicPage(): Promise<PublicPunchPage> {
    const t = await this.db.one<{ name: string }>("SELECT name FROM teams WHERE id = app_tid()");
    return { team: t?.name ?? "" };
  }
  /** Find the person by their phone number (the only thing the page asks before the PIN). Exactly one active person must have it. */
  async findByPhone(phone: string): Promise<PunchFound | { error: string }> {
    const digits = phone.replace(/\D/g, "");
    if (digits.length < 6) return { error: "Enter the phone number you gave the shop" };
    const rows = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM employees WHERE active AND right(regexp_replace(phone, '\\D', '', 'g'), 10) = right($1, 10) AND regexp_replace(phone, '\\D', '', 'g') <> ''", [digits]);
    if (rows.length === 0) return { error: "No one has that phone number. Check it, or ask your manager." };
    if (rows.length > 1) return { error: "More than one person has that number. Ask your manager." };
    return rows[0]!;
  }
  /** Check the PIN (five wrong tries lock that person for 15 minutes). Returns the reason instead of throwing, so the failed-try count is committed. */
  async checkPin(employeeId: string, pin: string | undefined): Promise<{ id: string; name: string } | { error: string }> {
    const e = await this.db.one<{ id: string; name: string; pin_hash: string | null; locked: boolean }>("SELECT id, name, pin_hash, coalesce(pin_locked_until > now(), false) AS locked FROM employees WHERE id = $1 AND active FOR UPDATE", [employeeId]);
    if (!e) return { error: "Choose your name" };
    if (!e.pin_hash) return { error: "No PIN is set for you yet. Ask your manager to set one, then punch in with it." }; // a name and a selfie alone are too easy to borrow
    if (e.locked) return { error: "Too many wrong PINs. Try again in 15 minutes or ask your manager." };
    if (!pin || !(await verifyPassword(e.pin_hash, pin))) {
      await this.db.q("UPDATE employees SET pin_locked_until = CASE WHEN pin_failed + 1 >= 5 THEN now() + interval '15 minutes' ELSE pin_locked_until END, pin_failed = CASE WHEN pin_failed + 1 >= 5 THEN 0 ELSE pin_failed + 1 END WHERE id = $1", [e.id]);
      return { error: "Wrong name or PIN" };
    }
    await this.db.q("UPDATE employees SET pin_failed = 0 WHERE id = $1", [e.id]);
    return { id: e.id, name: e.name };
  }
  /** Selfies taken at a day's punches, for the owner to look at. */
  async photos(employeeId: string, day: string): Promise<PunchPhoto[]> {
    const r = await this.db.q<{ id: string; kind: string; at: Date; has: boolean }>("SELECT id, kind, at, photo IS NOT NULL AS has FROM attendance_events WHERE employee_id = $1 AND day = $2::date ORDER BY at", [employeeId, day]);
    return r.map((x) => ({ kind: x.kind, t: HrService.hm(x.at)!, photoId: x.has ? x.id : null }));
  }
  /** The selfie bytes for one punch (served as a JPEG to people who can view HR). */
  async punchPhoto(eventId: string): Promise<Buffer> {
    const r = await this.db.one<{ photo: Buffer | null }>("SELECT photo FROM attendance_events WHERE id = $1", [eventId]);
    if (!r?.photo) throw new NotFoundException("No photo for this punch");
    return r.photo;
  }

  /** Removing someone also removes their attendance and leave; a person who was ever paid salary stays in the books (mark them as left). */
  async deleteEmployee(id: string) {
    if (await this.db.one("SELECT 1 FROM payroll_entries WHERE employee_id = $1 AND paid_on IS NOT NULL", [id])) throw new ConflictException("Salary has been paid to this person, so they stay in your books. Mark them as left instead.");
    await this.removeLogin(id);
    const e = await this.db.one<{ name: string; phone: string }>("SELECT name, coalesce(phone, '') AS phone FROM employees WHERE id = $1", [id]);
    await this.archive.keep("employee", "employees", id, "hr", e?.name ?? "", e?.phone ?? "", ["payroll_entries", "attendance", "leave_requests"]);
    await this.db.q("DELETE FROM payroll_entries WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM attendance WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM leave_requests WHERE employee_id = $1", [id]);
    await this.db.q("DELETE FROM employees WHERE id = $1", [id]);
  }

  async attendance(month: string): Promise<AttendanceGrid> {
    const [y, m] = month.split("-").map(Number) as [number, number];
    const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const emps = await this.db.q<{ id: string; name: string; weekly_off: number | null }>("SELECT id, name, weekly_off FROM employees WHERE active ORDER BY name LIMIT 1000");
    const marks = await this.db.q<{ employee_id: string; d: number; mark: string }>(
      "SELECT employee_id, extract(day FROM day)::int AS d, mark FROM attendance WHERE day >= ($1 || '-01')::date AND day < (($1 || '-01')::date + interval '1 month')", [month]);
    const by = new Map<string, Record<string, string>>();
    for (const x of marks) { const o = by.get(x.employee_id) ?? {}; o[String(x.d)] = x.mark; by.set(x.employee_id, o); }
    return { month, days, employees: emps.map((e) => {
      const mk = { ...(by.get(e.id) ?? {}) };
      // The weekly-off weekday is a paid day off unless someone marked that day.
      if (e.weekly_off !== null) for (let d = 1; d <= days; d++) if (!(String(d) in mk) && new Date(Date.UTC(y, m - 1, d)).getUTCDay() === e.weekly_off && `${month}-${String(d).padStart(2, "0")}` <= istToday()) mk[String(d)] = "W";
      return { id: e.id, name: e.name, marks: mk, total: Object.values(mk).reduce((t, v) => t + (v === "P" || v === "W" ? 1 : v === "H" ? 0.5 : 0), 0) };
    }) };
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
    // Same rule as marking one person: a month whose salary is already paid stays as it is.
    const r = await this.db.q("INSERT INTO attendance (team_id, employee_id, day, mark) SELECT $1, e.id, $2::date, 'P' FROM employees e WHERE e.active AND NOT EXISTS (SELECT 1 FROM payroll_entries p WHERE p.employee_id = e.id AND p.paid_on IS NOT NULL AND p.month = left($2::date::text, 7)) ON CONFLICT (team_id, employee_id, day) DO NOTHING RETURNING id", [teamId, date]);
    return r.length;
  }

  leaves(): Promise<LeaveRow[]> {
    return this.db.q<LeaveRow>(`SELECT l.id, l.employee_id AS "employeeId", e.name, l.type, to_char(l.from_date, 'YYYY-MM-DD') AS "fromDate", to_char(l.to_date, 'YYYY-MM-DD') AS "toDate", l.days, l.reason, l.status
      FROM leave_requests l JOIN employees e ON e.id = l.employee_id ORDER BY l.from_date DESC, l.id DESC LIMIT 1000`);
  }
  /** Self-service: an employee asks for leave for themselves; the owner approves it as usual. */
  async myLeaves(userId: string): Promise<LeaveRow[]> {
    const e = await this.db.one<{ id: string }>("SELECT id FROM employees WHERE user_id = $1 AND active", [userId]);
    if (!e) return [];
    return (await this.leaves()).filter((l) => l.employeeId === e.id);
  }
  async applyLeave(teamId: string, userId: string, b: { fromDate: string; toDate: string; type: string; reason: string }) {
    const e = await this.myEmployee(userId);
    if (await this.db.one("SELECT 1 FROM leave_requests WHERE employee_id = $1 AND status IN ('pending','approved') AND from_date <= $3::date AND to_date >= $2::date", [e.id, b.fromDate, b.toDate])) throw new ConflictException("You already have a leave request on some of these days");
    return insertRow(this.db, "leave_requests", teamId, { ...b, employeeId: e.id, days: daysBetween(b.fromDate, b.toDate), createdBy: userId });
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
  async decide(id: string, userId: string, teamId: string, status: "approved" | "rejected" | "cancelled" | "pending") {
    const l = (await this.db.one<{ employee_id: string; f: string; t: string; days: number; status: string }>("SELECT employee_id, to_char(from_date,'YYYY-MM-DD') AS f, to_char(to_date,'YYYY-MM-DD') AS t, days, status FROM leave_requests WHERE id = $1 FOR UPDATE", [id]))!;
    if (status === "pending") { // reconsider a rejection
      if (l.status !== "rejected") throw new ConflictException("Only a rejected request can be reconsidered");
      await this.db.q("UPDATE leave_requests SET status = 'pending', decided_by = NULL WHERE id = $1", [id]);
      return;
    }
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

  /** Days paid = present, weekly off, and leave days of an approved paid type (casual, sick, earned). Unpaid leave and plain L marks with no approved paid leave earn nothing. */
  private static readonly LIVE = `SELECT e.id AS "employeeId", e.name, e.id AS emp_id,
      coalesce(p.basic, e.basic) AS basic, coalesce(p.days_paid, d.n)::float8 AS "daysPaid", m.dim AS "daysInMonth", ab.n AS "absentDays", coalesce(p.net_pay + p.advance, x.earned) AS earned, coalesce(p.advance, LEAST(e.advance, x.earned)) AS advance,
      coalesce(p.net_pay, x.earned - LEAST(e.advance, x.earned)) AS net_pay,
      to_char(p.paid_on, 'YYYY-MM-DD') AS "paidOn", ac.name AS "accountName", to_char(e.left_on, 'YYYY-MM-DD') AS "leftOn", e.left_reason AS "leftReason", e.phone, e.bank_name AS "bankName", e.bank_account_name AS "bankAccountName", e.bank_account_no AS "bankAccountNo", e.bank_ifsc AS "bankIfsc", e.upi_id AS "upiId", p.id AS entry_id
    FROM employees e
    LEFT JOIN payroll_entries p ON p.employee_id = e.id AND p.month = $1 AND p.paid_on IS NOT NULL
    LEFT JOIN accounts ac ON ac.id = p.account_id
    CROSS JOIN LATERAL (SELECT extract(day FROM (date_trunc('month', ($1 || '-01')::date) + interval '1 month - 1 day'))::int AS dim) m
    CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE a.mark IN ('P','W') OR (a.mark = 'L' AND EXISTS (SELECT 1 FROM leave_requests l WHERE l.employee_id = e.id AND l.status = 'approved' AND l.type <> 'unpaid' AND a.day BETWEEN l.from_date AND l.to_date))) + 0.5 * count(*) FILTER (WHERE a.mark = 'H'))::numeric
      + (SELECT count(*) FROM generate_series(($1 || '-01')::date, LEAST($2::date, e.left_on, (date_trunc('month', ($1 || '-01')::date) + interval '1 month - 1 day')::date), interval '1 day') g
         WHERE e.weekly_off IS NOT NULL AND extract(dow FROM g) = e.weekly_off AND NOT EXISTS (SELECT 1 FROM attendance a2 WHERE a2.employee_id = e.id AND a2.day = g::date)) AS n
      FROM attendance a WHERE a.employee_id = e.id AND to_char(a.day, 'YYYY-MM') = $1 AND a.day <= $2::date AND (e.left_on IS NULL OR a.day <= e.left_on)) d
    CROSS JOIN LATERAL (SELECT count(*)::int AS n FROM attendance a WHERE a.employee_id = e.id AND to_char(a.day, 'YYYY-MM') = $1 AND a.day <= $2::date AND (e.left_on IS NULL OR a.day <= e.left_on) AND a.mark = 'A') ab
    CROSS JOIN LATERAL (SELECT round(e.basic * LEAST(d.n, m.dim) / m.dim::numeric, 2) AS earned) x
    WHERE (e.active AND e.basic > 0) OR (e.basic > 0 AND e.left_on >= (($1 || '-01')::date)) OR p.id IS NOT NULL`; // someone who left this month is still paid for the days they worked

  /**
   * The month's payroll is always worked out from the attendance as it is now: mark a day or approve a leave and it changes by itself.
   * Once a salary is paid its figures are saved and stay as they were. Days paid = present, weekly off and approved paid leave; earned is basic x days paid / days in that calendar month (so absences are always deducted, and days not yet reached count for nothing), and the advance is recovered only up to what was earned (the rest stays owed).
   */
  async payroll(month: string): Promise<PayrollView> {
    const rows = await this.db.q<PayrollView["rows"][number] & { entry_id: string | null; net_pay: number }>(`SELECT * FROM (${HrService.LIVE}) t ORDER BY name`, [month, istToday()]);
    const out = rows.map(({ entry_id, net_pay, emp_id, ...r }: any) => ({ ...r, id: entry_id ?? emp_id, basic: Number(r.basic), earned: Number(r.earned), advance: Number(r.advance), netPay: Number(net_pay) })); // eslint-disable-line @typescript-eslint/no-explicit-any
    const r2 = (n: number) => Math.round(n * 100) / 100;
    const noSalary = await this.db.q<{ id: string; name: string }>("SELECT id, name FROM employees WHERE active AND coalesce(basic, 0) <= 0 ORDER BY name");
    return { month, noSalary, rows: out, total: r2(out.reduce((s, r) => s + r.earned, 0)), basic: r2(out.reduce((s, r) => s + r.basic, 0)), advance: r2(out.reduce((s, r) => s + r.advance, 0)), toPay: r2(out.filter((r) => !r.paidOn).reduce((s, r) => s + r.netPay, 0)) };
  }
  /** The payroll page. Without a month it opens on last month while that is still to be paid (salary is paid once a month is over), else on this month. */
  async payrollSheet(month?: string): Promise<PayrollView> {
    const now = istToday().slice(0, 7), back = (n: number) => new Date(Date.UTC(+now.slice(0, 4), +now.slice(5, 7) - 1 - n, 1)).toISOString().slice(0, 7);
    const due: PayrollDue[] = [];
    for (const m of [back(1), back(2), back(3)]) {
      // Only people with attendance that month: a weekly off alone does not mean somebody worked.
      const here = new Set((await this.db.q<{ id: string }>("SELECT DISTINCT employee_id AS id FROM attendance WHERE day >= ($1 || '-01')::date AND day < ($1 || '-01')::date + interval '1 month'", [m])).map((r) => r.id));
      const open = here.size ? (await this.payroll(m)).rows.filter((r) => !r.paidOn && r.netPay > 0 && here.has(r.employeeId)) : [];
      if (open.length) due.push({ month: m, people: open.length, toPay: Math.round(open.reduce((s, r) => s + r.netPay, 0) * 100) / 100 });
    }
    return { ...(await this.payroll(month ?? (due[0]?.month === back(1) ? back(1) : now))), due };
  }
  /** Kept for old callers: the payroll no longer needs running, it is always current. */
  runPayroll(_teamId: string, _userId: string, month: string): Promise<PayrollView> { return this.payroll(month); }

  /** Money given to an employee ahead of salary: leaves the account as an expense, raises what payroll will cut, and is listed on the employee page. */
  async giveAdvance(ctx: Ctx, empId: string, b: { amount: number; accountId: string; date?: string; note: string }): Promise<void> {
    const e = await this.db.one<{ name: string }>("SELECT name FROM employees WHERE id = $1 FOR UPDATE", [empId]);
    if (!e) throw new NotFoundException();
    const acc = await this.db.one<{ kind: string }>("SELECT kind FROM accounts WHERE id = $1 AND NOT archived", [b.accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    const when = b.date ?? istToday();
    const mode = acc.kind === "bank" ? "bank" : "cash";
    const note = `Advance for ${e.name}${b.note ? `: ${b.note}` : ""}`.slice(0, 300);
    await this.payments.addExpense(ctx, { accountId: b.accountId, category: "Salary advance", amount: b.amount, date: when, note, mode, paidTo: e.name });
    const exp = await this.db.one<{ id: string }>("SELECT id FROM expenses WHERE account_id = $1 AND category = 'Salary advance' AND paid_to = $2 AND note = $3 ORDER BY created_at DESC LIMIT 1", [b.accountId, e.name, note]);
    await this.db.q("INSERT INTO employee_advances (team_id, employee_id, adv_date, amount, mode, account_id, expense_id, note, created_by) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)", [ctx.teamId, empId, when, b.amount, mode, b.accountId, exp?.id ?? null, b.note, ctx.userId]);
    await this.db.q("UPDATE employees SET advance = advance + $2 WHERE id = $1", [empId, b.amount]);
  }
  advances(empId: string) {
    return this.db.q<{ id: string; date: string; amount: number; mode: string; note: string }>("SELECT id, to_char(adv_date, 'YYYY-MM-DD') AS date, amount::float8 AS amount, mode, note FROM employee_advances WHERE employee_id = $1 ORDER BY adv_date DESC, created_at DESC LIMIT 100", [empId]);
  }
  async undoAdvance(ctx: Ctx, id: string): Promise<void> {
    const a = await this.db.one<{ employee_id: string; amount: number; expense_id: string | null; date: string }>("SELECT employee_id, amount::float8 AS amount, expense_id, to_char(adv_date, 'DD/MM/YYYY') AS date FROM employee_advances WHERE id = $1 FOR UPDATE", [id]);
    if (!a) throw new NotFoundException();
    const emp = await this.db.one<{ advance: number; name: string }>("SELECT advance::float8 AS advance, name FROM employees WHERE id = $1 FOR UPDATE", [a.employee_id]);
    if (!emp || emp.advance < a.amount) throw new ConflictException("Part of this advance has already been cut from salary, so it cannot be undone");
    await this.archive.keep("advance", "employee_advances", id, "hr", `Rs ${a.amount.toLocaleString("en-IN")} to ${emp.name}`, a.date, [], "gst", { table: "expenses", id: a.expense_id });
    await this.db.q("UPDATE employees SET advance = advance - $2 WHERE id = $1", [a.employee_id, a.amount]);
    if (a.expense_id) await this.db.q("DELETE FROM expenses WHERE id = $1", [a.expense_id]);
    await this.db.q("DELETE FROM employee_advances WHERE id = $1", [id]);
  }

  /** Pay salaries: each becomes an expense in the chosen account, the advance recovered is taken off the employee, and the month is locked for them. */
  async pay(ctx: Ctx, month: string, accountId: string, date: string | undefined, only?: string[]): Promise<PayrollView> {
    const acc = await this.db.one<{ kind: string }>("SELECT kind FROM accounts WHERE id = $1 AND NOT archived", [accountId]);
    if (!acc) throw new BadRequestException("Unknown or archived account");
    const when = date ?? istToday();
    if (when < `${month}-01`) throw new BadRequestException("Salary cannot be paid before the month starts");
    const [y = 0, mo = 0] = month.split("-").map(Number);
    const lastDay = `${month}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
    if (istToday() < lastDay) throw new ConflictException(`Salary for ${month} can be paid only once the month is over (on ${lastDay} or later), so every day is counted. To give money now, record an advance on the employee instead.`);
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

  /** One person's salary slip as a PDF, to download or send. */
  async slip(month: string, employeeId: string): Promise<{ bytes: Buffer; name: string }> {
    const r = (await this.payroll(month)).rows.find((x) => x.employeeId === employeeId);
    if (!r) throw new NotFoundException();
    return { bytes: slipPdf(r, month, await this.company.forPrint()), name: `salary-${month}-${r.name.replace(/[^\w]+/g, "-")}.pdf` };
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
