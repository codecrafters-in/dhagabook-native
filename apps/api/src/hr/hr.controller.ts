import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { z } from "zod";
import { AttendanceMarkSchema, EmployeeLoginSchema, EmployeeSchema, EmployeeUpdateSchema, LeaveSchema, MonthSchema, PayrollPaySchema, PayrollRunSchema, PayrollUndoSchema, PunchSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { HrService } from "./hr.service";
import { istToday } from "../today";
import type { Ctx } from "../sales/sales.service";

const uuid = new ParseUUIDPipe();
const today = () => istToday();
const Decision = z.object({ status: z.enum(["approved", "rejected", "cancelled"]) });
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });
const LeaveEdit = z.object({ type: z.enum(["casual", "sick", "earned", "unpaid"]).optional(), fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), reason: z.string().max(200).optional() });
const monthOf = (m?: string) => parse(MonthSchema, m ?? today().slice(0, 7));

@Controller("teams/:tid")
@TeamScoped()
export class HrController {
  constructor(private readonly s: HrService, private readonly db: Db) {}

  @TenantResource() @Can("hr", "view") @Get("employees") employees(@Query("today") t?: string) { return this.s.employees(t && /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : today()); }
  @TenantResource() @Can("hr", "create") @Post("employees") async addEmp(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createEmployee(r.auth.teamId!, r.auth.userId, parse(EmployeeSchema, b)) }; }
  @TenantResource() @Can("hr", "edit") @Patch("employees/:empId") async setEmp(@Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); await this.s.updateEmployee(id, parse(EmployeeUpdateSchema, b)); return { id }; }

  @TenantResource() @Can("hr", "delete") @Delete("employees/:empId") @HttpCode(204) async delEmp(@Param("empId", uuid) id: string) { await must(this.db, "employees", id); await this.s.deleteEmployee(id); }

  @TenantResource() @Can("team", "create") @Put("employees/:empId/login") @HttpCode(204) async setLogin(@Req() r: AuthedRequest, @Param("empId", uuid) id: string, @Body() b: unknown) { await must(this.db, "employees", id); const x = parse(EmployeeLoginSchema, b); await this.s.setLogin(r.auth.teamId!, id, x.email, x.password); }
  @TenantResource() @Can("team", "create") @Delete("employees/:empId/login") @HttpCode(204) async removeLogin(@Param("empId", uuid) id: string) { await must(this.db, "employees", id); await this.s.removeLogin(id); }
  @TenantResource() @Can("hr", "view") @Get("employees/:empId/attendance-log") async empLog(@Param("empId", uuid) id: string, @Query("month") m?: string) { await must(this.db, "employees", id); return this.s.employeeLog(id, monthOf(m)); }
  @TenantResource() @Can("hr", "view") @Get("attendance/today") board() { return this.s.todayBoard(); }
  /** Self-service for a member linked to an employee: no module right needed, only their own record is reachable. */
  @TenantResource() @Get("me/attendance") myDay(@Req() r: AuthedRequest) { return this.s.myDay(r.auth.userId); }
  @TenantResource() @Post("me/attendance/punch") @HttpCode(200) punch(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.punch(r.auth.userId, r.auth.teamId!, parse(PunchSchema, b).kind); }

  @TenantResource() @Can("hr", "view") @Get("attendance") attendance(@Query("month") m?: string) { return this.s.attendance(monthOf(m)); }
  @TenantResource() @Can("hr", "edit") @Put("attendance") @HttpCode(204) async mark(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(AttendanceMarkSchema, b); await this.s.mark(x.employeeId, r.auth.teamId!, x.date, x.mark); }
  @TenantResource() @Can("hr", "edit") @Post("attendance/mark-today") @HttpCode(200) async markToday(@Req() r: AuthedRequest) { return { marked: await this.s.markToday(r.auth.teamId!, today()) }; }

  @TenantResource() @Can("hr", "view") @Get("leave-requests") leaves() { return this.s.leaves(); }
  @TenantResource() @Can("hr", "create") @Post("leave-requests") async addLeave(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createLeave(r.auth.teamId!, r.auth.userId, parse(LeaveSchema, b)) }; }
  @TenantResource() @Can("hr", "edit") @Patch("leave-requests/:leaveId") async setLeave(@Param("leaveId", uuid) id: string, @Body() b: unknown) { await must(this.db, "leave_requests", id); await this.s.updateLeave(id, parse(LeaveEdit, b)); return { id }; }
  @TenantResource() @Can("hr", "edit") @Post("leave-requests/:leaveId/decision") @HttpCode(200) async decide(@Req() r: AuthedRequest, @Param("leaveId", uuid) id: string, @Body() b: unknown) { await must(this.db, "leave_requests", id); await this.s.decide(id, r.auth.userId, r.auth.teamId!, parse(Decision, b).status); return { id }; }

  @TenantResource() @Can("hr", "view") @Get("payroll") payroll(@Query("month") m?: string) { return this.s.payroll(monthOf(m)); }
  @TenantResource() @Can("hr", "create") @Post("payroll/run") @HttpCode(200) run(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.runPayroll(r.auth.teamId!, r.auth.userId, parse(PayrollRunSchema, b).month); }
  @TenantResource() @Can("hr", "edit") @Post("payroll/pay") @HttpCode(200) pay(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(PayrollPaySchema, b); return this.s.pay(ctx(r), x.month, x.accountId, x.date, x.employeeIds); }
  @TenantResource() @Can("hr", "edit") @Post("payroll/unpay") @HttpCode(200) unpay(@Req() r: AuthedRequest, @Body() b: unknown) { const x = parse(PayrollUndoSchema, b); return this.s.undoPay(ctx(r), x.month, x.employeeId); }
}
