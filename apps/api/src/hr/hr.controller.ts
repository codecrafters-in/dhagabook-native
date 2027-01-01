import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { z } from "zod";
import { AttendanceMarkSchema, MapLinkSchema, LinkPunchSchema, PunchFindSchema, PunchLinkSchema, EmployeeCreateSchema, EmployeeLoginSchema, EmployeeUpdateSchema, LeaveSchema, MyLeaveSchema, MonthSchema, PayrollPaySchema, PinSchema, PayrollRunSchema, PayrollUndoSchema, PunchSchema, WorkPlaceSchema, can, PLAN_ENDED } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { HrService } from "./hr.service";
import { openMapLink } from "./map-link";
import { istToday } from "../today";
import type { Ctx } from "../sales/sales.service";

const uuid = new ParseUUIDPipe();
const today = () => istToday();
const AdvanceSchema = z.object({ amount: z.number().positive().max(10_000_000), accountId: z.string().uuid(), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), note: z.string().trim().max(150).default("") });
const Decision = z.object({ status: z.enum(["approved", "rejected", "cancelled", "pending"]) });
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });
const LeaveEdit = z.object({ type: z.enum(["casual", "sick", "earned", "unpaid"]).optional(), fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reason: z.string().max(200).optional() });
const monthOf = (m?: string) => parse(MonthSchema, m ?? today().slice(0, 7));

@Controller("teams/:tid")
@TeamScoped()
export class HrController {
  constructor(private readonly s: HrService, private readonly db: Db) {}

  @TenantResource() @Can("hr", "view") @Get("employees") employees(@Query("today") t?: string) { return this.s.employees(t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : today()); }
  @TenantResource() @Can("hr", "create") @Post("employees") async addEmp(@Req() r: AuthedRequest, @Body() b: unknown) {
    const { login, ...e } = parse(EmployeeCreateSchema, b);
    if (login && !can(r.auth.may, "team", "create")) throw new ForbiddenException("Only the owner or a manager can give a login");
    const id = await this.s.createEmployee(r.auth.teamId!, r.auth.userId, e);
    if (login) await this.s.setLogin(r.auth, id, login);
    return { id };
  }
  @TenantResource() @Can("hr", "edit") @Patch("employees/:empId") async setEmp(@Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); await this.s.updateEmployee(id, parse(EmployeeUpdateSchema, b)); return { id }; }

  @TenantResource() @Can("hr", "delete") @Delete("employees/:empId") @HttpCode(204) async delEmp(@Param("empId", uuid) id: string) { await must(this.db, "employees", id); await this.s.deleteEmployee(id); }

  @TenantResource() @Can("team", "create") @Put("employees/:empId/login") @HttpCode(204) async setLogin(@Req() r: AuthedRequest, @Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); await this.s.setLogin(r.auth, id, parse(EmployeeLoginSchema, b)); }
  @TenantResource() @Can("team", "create") @Delete("employees/:empId/login") @HttpCode(204) async removeLogin(@Param("empId", uuid) id: string) { await must(this.db, "employees", id); await this.s.removeLogin(id); }
  @TenantResource() @Can("hr", "view") @Get("employees/:empId/advances") async advances(@Param("empId", uuid) id: string) { await must(this.db, "employees", id); return this.s.advances(id); }
  @TenantResource() @Can("hr", "edit") @Post("employees/:empId/advances") @HttpCode(200) async giveAdvance(@Req() r: AuthedRequest, @Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); await this.s.giveAdvance(ctx(r), id, parse(AdvanceSchema, b)); return this.s.advances(id); }
  @TenantResource() @Can("hr", "edit") @Delete("advances/:advId") async undoAdvance(@Req() r: AuthedRequest, @Param("advId", uuid) id: string) { await this.s.undoAdvance(ctx(r), id); return { ok: true }; }
  @TenantResource() @Can("hr", "view") @Get("employees/:empId/attendance-log") async empLog(@Param("empId", uuid) id: string, @Query("month") m?: string) { await must(this.db, "employees", id); return this.s.employeeLog(id, monthOf(m)); }
  @TenantResource() @Can("team", "create") @Put("employees/:empId/pin") @HttpCode(204) async setPin(@Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); await this.s.setPin(id, parse(PinSchema, b).pin); }
  @TenantResource() @Can("team", "create") @Get("punch-link") link() { return this.s.getLink(); }
  @TenantResource() @Can("team", "create") @Post("punch-link") @HttpCode(200) newLink(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.newLink(r.auth.teamId!, parse(PunchLinkSchema, b ?? {}).days); }
  @TenantResource() @Can("team", "create") @Delete("punch-link") @HttpCode(204) async stopLink() { await this.s.stopLink(); }
  @TenantResource() @Can("hr", "view") @Get("employees/:empId/punch-photos") async photos(@Param("empId", uuid) id: string, @Query("day") d?: string) { await must(this.db, "employees", id); return this.s.photos(id, parse(z.string().regex(/^\d{4}-\d{2}-\d{2}$/), d)); }
  @TenantResource() @Can("hr", "view") @Get("attendance/today") board() { return this.s.todayBoard(); }
  @TenantResource() @Can("hr", "view") @Get("attendance/punch/:id/photo") async punchPhoto(@Param("id", uuid) id: string) { return new StreamableFile(await this.s.punchPhoto(id), { type: "image/jpeg" }); }
  /** Self-service for a member linked to an employee: no module right needed, only their own record is reachable. */
  @TenantResource() @Get("me/attendance") myDay(@Req() r: AuthedRequest, @Query("month") m?: string) { return this.s.myDay(r.auth.userId, monthOf(m)); }
  @TenantResource() @Post("me/attendance/punch") @HttpCode(200) punch(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(PunchSchema, b); return this.s.punch(r.auth.userId, r.auth.teamId!, x.kind, x.at); }

  @TenantResource() @Can("hr", "view") @Get("work-places") places() { return this.s.places(); }
  @TenantResource() @Can("hr", "edit") @Post("work-places/find") @HttpCode(200) findPlace(@Body() b: unknown) { return openMapLink(parse(MapLinkSchema, b).link); }
  @TenantResource() @Can("hr", "edit") @Post("work-places") addPlace(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.savePlace(r.auth.teamId!, parse(WorkPlaceSchema, b)); }
  @TenantResource() @Can("hr", "edit") @Put("work-places/:placeId") async setPlace(@Req() r: AuthedRequest, @Param("placeId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_places", id); return this.s.savePlace(r.auth.teamId!, parse(WorkPlaceSchema, b), id); }
  @TenantResource() @Can("hr", "edit") @Delete("work-places/:placeId") @HttpCode(204) async delPlace(@Param("placeId", uuid) id: string) { await must(this.db, "work_places", id); await this.s.deletePlace(id); }

  @TenantResource() @Get("me/leave-requests") myLeaves(@Req() r: AuthedRequest) { return this.s.myLeaves(r.auth.userId); }
  @TenantResource() @Post("me/leave-requests") async applyLeave(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.applyLeave(r.auth.teamId!, r.auth.userId, parse(MyLeaveSchema, b)) }; }

  @TenantResource() @Can("hr", "view") @Get("attendance") attendance(@Query("month") m?: string) { return this.s.attendance(monthOf(m)); }
  @TenantResource() @Can("hr", "edit") @Put("attendance") @HttpCode(204) async mark(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(AttendanceMarkSchema, b); await this.s.mark(x.employeeId, r.auth.teamId!, x.date, x.mark); }
  @TenantResource() @Can("hr", "edit") @Post("attendance/mark-today") @HttpCode(200) async markToday(@Req() r: AuthedRequest) { return { marked: await this.s.markToday(r.auth.teamId!, today()) }; }

  @TenantResource() @Can("hr", "view") @Get("leave-requests") leaves() { return this.s.leaves(); }
  @TenantResource() @Can("hr", "create") @Post("leave-requests") async addLeave(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createLeave(r.auth.teamId!, r.auth.userId, parse(LeaveSchema, b)) }; }
  @TenantResource() @Can("hr", "edit") @Patch("leave-requests/:leaveId") async setLeave(@Param("leaveId", uuid) id: string, @Body() b: unknown) { await must(this.db, "leave_requests", id); await this.s.updateLeave(id, parse(LeaveEdit, b)); return { id }; }
  @TenantResource() @Can("hr", "edit") @Post("leave-requests/:leaveId/decision") @HttpCode(200) async decide(@Req() r: AuthedRequest, @Param("leaveId", uuid) id: string, @Body() b: unknown) { await must(this.db, "leave_requests", id); await this.s.decide(id, r.auth.userId, r.auth.teamId!, parse(Decision, b).status); return { id }; }

  @TenantResource() @Can("hr", "view") @Get("payroll") payroll(@Query("month") m?: string) { return this.s.payrollSheet(m ? monthOf(m) : undefined); }
  @TenantResource() @Can("hr", "view") @Get("payroll/slip/:empId") async slip(@Param("empId", uuid) id: string, @Query("month") m?: string) { const f = await this.s.slip(monthOf(m), id); return new StreamableFile(f.bytes, { type: "application/pdf", disposition: `attachment; filename="${f.name}"` }); }
  @TenantResource() @Can("hr", "create") @Post("payroll/run") @HttpCode(200) run(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.runPayroll(r.auth.teamId!, r.auth.userId, parse(PayrollRunSchema, b).month); }
  @TenantResource() @Can("hr", "edit") @Post("payroll/pay") @HttpCode(200) pay(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(PayrollPaySchema, b); return this.s.pay(ctx(r), x.month, x.accountId, x.date, x.employeeIds); }
  @TenantResource() @Can("hr", "edit") @Post("payroll/unpay") @HttpCode(200) unpay(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(PayrollUndoSchema, b); return this.s.undoPay(ctx(r), x.month, x.employeeId); }
}

/** Public attendance link: no account. Safe by an unguessable key in the URL, a PIN per person, a lock after wrong PINs and the strict per-IP rate limit. */
@Controller("public/punch/:key")
export class PublicPunchController {
  constructor(private readonly s: HrService, private readonly db: Db) {}

  private async inTeam<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const link = await this.db.scoped({ "app.punch_key": key }, () => this.db.one<{ team_id: string }>("SELECT team_id FROM punch_links WHERE key = $1 AND (expires_at IS NULL OR expires_at > now())", [key]));
    if (!link) throw new NotFoundException("This attendance link is not active");
    return this.db.scoped({ "app.team_id": link.team_id }, fn);
  }
  @Get() page(@Param("key") key: string) { return this.inTeam(key, () => this.s.publicPage()); }

  /** Step one on the page: the phone number. Returns the one person it belongs to (name only), who then types their PIN. */
  @Post("find") @HttpCode(200) async find(@Param("key") key: string, @Body() b: unknown) {
    const x = parse(PunchFindSchema, b);
    const out = await this.inTeam(key, () => this.s.findByPhone(x.phone));
    if ("error" in out) throw new BadRequestException(out.error);
    return out;
  }

  /** With no `kind` this only checks the PIN and returns today's state; with one it punches and keeps the selfie. */
  @Post() @HttpCode(200) async punch(@Param("key") key: string, @Body() b: unknown, @Req() r: { ip: string; headers: Record<string, unknown> }) {
    const x = parse(LinkPunchSchema, b);
    const out = await this.inTeam(key, async () => {
      const who = await this.s.checkPin(x.employeeId, x.pin);
      if ("error" in who) return who;
      const teamId = (await this.db.one<{ t: string }>("SELECT app_tid()::text AS t"))!.t;
      if (!x.kind) return { day: await this.s.dayFor(who) };
      if (await this.db.planLocked()) throw new HttpException(PLAN_ENDED, HttpStatus.PAYMENT_REQUIRED);
      if (!x.photo) throw new BadRequestException("Take a selfie first");
      return { day: await this.s.punchAs(who, teamId, x.kind, "link", Buffer.from(x.photo.split(",")[1]!, "base64"), { ip: r.ip, device: String(r.headers["user-agent"] ?? ""), at: x.at }) };
    });
    if ("error" in out) throw new BadRequestException(out.error);
    return out.day;
  }
}
