import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req, Res } from "@nestjs/common";
import { BomSchema, BomUpdateSchema, JobWorkReceiveSchema, JobWorkSchema, ProductionCancelSchema, JobWorkUpdateSchema, WorkCenterSchema, WorkCenterUpdateSchema, PlanCreateSchema, PlanUpdateSchema, StepDoneSchema, StepPinSchema, StepDetailUpdateSchema, StepSendSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { ProductionService } from "./production.service";

const uuid = new ParseUUIDPipe();
const reasonOf = (q?: string) => parse(ProductionCancelSchema, { reason: q }).reason;
type Reply = { status: (code: number) => unknown };
const who = (r: AuthedRequest) => [r.auth.teamId!, r.auth.userId] as const;

@Controller("teams/:tid")
@TeamScoped()
export class ProductionController {
  constructor(private readonly s: ProductionService, private readonly db: Db) {}

  @TenantResource() @Can("production", "view") @Get("job-works") jobWorks() { return this.s.jobWorks(); }
  @TenantResource() @Can("production", "view") @Get("job-works/itc04") itc04(@Query("from") from?: string, @Query("to") to?: string) { const ok = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined); return this.s.itc04(ok(from) ?? "2000-01-01", ok(to) ?? "2100-01-01"); }
  @TenantResource() @Can("production", "create") @Post("job-works") async addJw(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createJobWork(...who(r), parse(JobWorkSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("job-works/:jwId") async setJw(@Param("jwId", uuid) id: string, @Body() b: unknown) { await must(this.db, "job_works", id); await this.s.updateJobWork(id, parse(JobWorkUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("production", "edit") @Post("job-works/:jwId/receive") @HttpCode(200) async receiveJw(@Req() r: AuthedRequest, @Param("jwId", uuid) id: string, @Body() b: unknown) { await must(this.db, "job_works", id); await this.s.receiveJobWork(...who(r), id, parse(JobWorkReceiveSchema, b)); return { id }; }
  @TenantResource() @Can("production", "edit") @Post("job-works/:jwId/cancel") @HttpCode(200) async cancelJw(@Req() r: AuthedRequest, @Param("jwId", uuid) id: string, @Body() b: unknown) { await must(this.db, "job_works", id); await this.s.cancelJobWork(...who(r), id, parse(ProductionCancelSchema, b).reason); return { id }; }
  @TenantResource() @Can("production", "delete") @Delete("job-works/:jwId") @HttpCode(204) async delJw(@Req() r: AuthedRequest, @Param("jwId", uuid) id: string, @Query("reason") q?: string) { await must(this.db, "job_works", id); await this.s.deleteJobWork(...who(r), id, reasonOf(q)); }

  @TenantResource() @Can("production", "view") @Get("boms") boms() { return this.s.boms(); }
  @TenantResource() @Can("production", "create") @Post("boms") async addBom(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createBom(...who(r), parse(BomSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("boms/:bomId") async setBom(@Param("bomId", uuid) id: string, @Body() b: unknown) { await must(this.db, "boms", id); await this.s.updateBom(id, parse(BomUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("production", "delete") @Delete("boms/:bomId") @HttpCode(204) async delBom(@Req() r: AuthedRequest, @Param("bomId", uuid) id: string, @Query("reason") q?: string) { await must(this.db, "boms", id); await this.s.deleteBom(...who(r), id, reasonOf(q)); }

  /** Runs a step action once the PIN is right. A wrong one is answered, not thrown: throwing would undo the count of failed tries. */
  private async withPin(r: AuthedRequest, res: Reply, id: string, x: { employeeId: string; pin: string }, what: "start" | "pause" | "done", fn: (employeeId: string) => Promise<void>) {
    const w = await this.s.stepWorker(r.auth.userId, id, x, what);
    if ("error" in w) { res.status(400); return { statusCode: 400, message: w.error }; }
    await fn(w.id);
    return { ok: true };
  }
  @TenantResource() @Can("production", "view") @Get("production-suggestions") suggestions() { return this.s.suggestions(); }
  @TenantResource() @Can("production", "view") @Get("work-centers") workCenters() { return this.s.workCenters(); }
  @TenantResource() @Can("production", "create") @Post("work-centers") async addCenter(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createWorkCenter(...who(r), parse(WorkCenterSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("work-centers/:centerId") async setCenter(@Param("centerId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_centers", id); await this.s.updateWorkCenter(id, parse(WorkCenterUpdateSchema, b)); return { ok: true }; }
  @TenantResource() @Can("production", "view") @Get("shop-floor") shopFloor(@Req() r: AuthedRequest) { return this.s.shopFloor(r.auth.userId); }
  @TenantResource() @Can("production", "view") @Get("shop-floor/people") shopPeople() { return this.s.shopPeople(); }
  /** The workers' own page (see FloorController): only an owner or manager makes or stops its link. */
  @TenantResource() @Can("team", "create") @Get("floor-link") floorLink() { return this.s.floorLink(); }
  @TenantResource() @Can("team", "create") @Post("floor-link") @HttpCode(200) newFloorLink(@Req() r: AuthedRequest) { return this.s.newFloorLink(...who(r)); }
  @TenantResource() @Can("team", "create") @Delete("floor-link") @HttpCode(204) async stopFloorLink() { await this.s.stopFloorLink(); }
  @TenantResource() @Can("production", "edit") @Patch("work-orders/:workId") async setStep(@Param("workId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_orders", id); await this.s.setStep(id, parse(StepDetailUpdateSchema, b)); return { ok: true }; }
  @TenantResource() @Can("production", "view") @Get("work-orders/:workId/people") async stepPeople(@Req() r: AuthedRequest, @Param("workId", uuid) id: string) { await must(this.db, "work_orders", id); return this.s.stepPeople(r.auth.userId, id); }
  @TenantResource() @Can("production", "view") @Post("work-orders/:workId/start") @HttpCode(200) async startWork(@Req() r: AuthedRequest, @Res({ passthrough: true }) res: Reply, @Param("workId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_orders", id); return this.withPin(r, res, id, parse(StepPinSchema, b), "start", (e) => this.s.startWork(...who(r), id, e)); }
  @TenantResource() @Can("production", "view") @Post("work-orders/:workId/pause") @HttpCode(200) async pauseWork(@Req() r: AuthedRequest, @Res({ passthrough: true }) res: Reply, @Param("workId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_orders", id); return this.withPin(r, res, id, parse(StepPinSchema, b), "pause", (e) => this.s.pauseWork(...who(r), id, e)); }
  @TenantResource() @Can("production", "view") @Post("work-orders/:workId/done") @HttpCode(200) async doneWork(@Req() r: AuthedRequest, @Res({ passthrough: true }) res: Reply, @Param("workId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_orders", id); const x = parse(StepDoneSchema, b); return this.withPin(r, res, id, x, "done", (e) => this.s.doneWork(...who(r), id, e, x)); }
  /** A manager puts a step back (pressed by mistake); it does no work, so it needs no PIN. */
  @TenantResource() @Can("production", "edit") @Post("work-orders/:workId/undo") @HttpCode(200) async undoWork(@Req() r: AuthedRequest, @Param("workId", uuid) id: string) { await must(this.db, "work_orders", id); await this.s.undoWork(...who(r), id); return { ok: true }; }
  /** A step done by an outside party is sent with a job work challan; what comes back is entered on that job work. */
  @TenantResource() @Can("production", "edit") @Post("work-orders/:workId/send") async sendWork(@Req() r: AuthedRequest, @Param("workId", uuid) id: string, @Body() b: unknown) { await must(this.db, "work_orders", id); return { id: await this.s.sendStep(...who(r), id, parse(StepSendSchema, b)) }; }
  @TenantResource() @Can("production", "view") @Get("production-plans") plans() { return this.s.plans(); }
  @TenantResource() @Can("production", "view") @Get("production-plans/for-order/:orderId") orderStock(@Param("orderId", uuid) id: string) { return this.s.orderStock(id); }
  @TenantResource() @Can("production", "create") @Post("production-plans/for-order/:orderId") @HttpCode(200) async makeForOrder(@Req() r: AuthedRequest, @Param("orderId", uuid) id: string) { return this.s.makeForOrder(...who(r), id); }
  @TenantResource() @Can("production", "view") @Get("production-plans/:planId") async plan(@Param("planId", uuid) id: string) { await must(this.db, "production_plans", id); return this.s.planDetail(id); }
  @TenantResource() @Can("production", "create") @Post("production-plans") async addPlan(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createPlan(...who(r), parse(PlanCreateSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("production-plans/:planId") async setPlan(@Req() r: AuthedRequest, @Param("planId", uuid) id: string, @Body() b: unknown) { await must(this.db, "production_plans", id); await this.s.updatePlan(...who(r), id, parse(PlanUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("production", "create") @Post("production-plans/:planId/buy") @HttpCode(200) async buyPlan(@Req() r: AuthedRequest, @Param("planId", uuid) id: string) { await must(this.db, "production_plans", id); return this.s.buyForPlan(...who(r), id); }
  @TenantResource() @Can("production", "edit") @Post("production-plans/:planId/cancel") @HttpCode(200) async cancelPlan(@Req() r: AuthedRequest, @Param("planId", uuid) id: string, @Body() b: unknown) { await must(this.db, "production_plans", id); await this.s.cancelPlan(...who(r), id, parse(ProductionCancelSchema, b).reason); return { id }; }
  @TenantResource() @Can("production", "delete") @Delete("production-plans/:planId") @HttpCode(204) async delPlan(@Req() r: AuthedRequest, @Param("planId", uuid) id: string, @Query("reason") q?: string) { await must(this.db, "production_plans", id); await this.s.deletePlan(...who(r), id, reasonOf(q)); }
}
