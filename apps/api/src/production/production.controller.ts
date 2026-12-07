import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { BomSchema, BomUpdateSchema, JobWorkSchema, JobWorkUpdateSchema, PlanSchema, PlanUpdateSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { ProductionService } from "./production.service";

const uuid = new ParseUUIDPipe();
const who = (r: AuthedRequest) => [r.auth.teamId!, r.auth.userId] as const;

@Controller("teams/:tid")
@TeamScoped()
export class ProductionController {
  constructor(private readonly s: ProductionService, private readonly db: Db) {}

  @TenantResource() @Can("production", "view") @Get("job-works") jobWorks() { return this.s.jobWorks(); }
  @TenantResource() @Can("production", "create") @Post("job-works") async addJw(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createJobWork(...who(r), parse(JobWorkSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("job-works/:jwId") async setJw(@Param("jwId", uuid) id: string, @Body() b: unknown) { await must(this.db, "job_works", id); await this.s.updateJobWork(id, parse(JobWorkUpdateSchema, b)); return { id }; }

  @TenantResource() @Can("production", "view") @Get("boms") boms() { return this.s.boms(); }
  @TenantResource() @Can("production", "create") @Post("boms") async addBom(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createBom(...who(r), parse(BomSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("boms/:bomId") async setBom(@Param("bomId", uuid) id: string, @Body() b: unknown) { await must(this.db, "boms", id); await this.s.updateBom(id, parse(BomUpdateSchema, b)); return { id }; }

  @TenantResource() @Can("production", "view") @Get("production-plans") plans() { return this.s.plans(); }
  @TenantResource() @Can("production", "create") @Post("production-plans") async addPlan(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createPlan(...who(r), parse(PlanSchema, b)) }; }
  @TenantResource() @Can("production", "edit") @Patch("production-plans/:planId") async setPlan(@Param("planId", uuid) id: string, @Body() b: unknown) { await must(this.db, "production_plans", id); await this.s.updatePlan(id, parse(PlanUpdateSchema, b)); return { id }; }
}
