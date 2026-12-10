import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req } from "@nestjs/common";
import { FollowupSchema, FollowupUpdateSchema, LeadSchema, LeadUpdateSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { CrmService } from "./crm.service";

const uuid = new ParseUUIDPipe();
const who = (r: AuthedRequest) => [r.auth.teamId!, r.auth.userId] as const;

@Controller("teams/:tid")
@TeamScoped()
export class CrmController {
  constructor(private readonly s: CrmService, private readonly db: Db) {}
  @TenantResource() @Can("crm", "view") @Get("leads") leads() { return this.s.leads(); }
  @TenantResource() @Can("crm", "create") @Post("leads") async addLead(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createLead(...who(r), parse(LeadSchema, b)) }; }
  @TenantResource() @Can("crm", "edit") @Patch("leads/:leadId") async setLead(@Param("leadId", uuid) id: string, @Body() b: unknown) { await must(this.db, "leads", id); await this.s.updateLead(id, parse(LeadUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("crm", "delete") @Delete("leads/:leadId") @HttpCode(204) async delLead(@Param("leadId", uuid) id: string) { await must(this.db, "leads", id); await this.s.deleteLead(id); }
  @TenantResource() @Can("crm", "view") @Get("followups") followups() { return this.s.followups(); }
  @TenantResource() @Can("crm", "create") @Post("followups") async addFu(@Req() r: AuthedRequest, @Body() b: unknown) { return { id: await this.s.createFollowup(...who(r), parse(FollowupSchema, b)) }; }
  @TenantResource() @Can("crm", "edit") @Patch("followups/:fuId") async setFu(@Param("fuId", uuid) id: string, @Body() b: unknown) { await must(this.db, "followups", id); await this.s.updateFollowup(id, parse(FollowupUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("crm", "delete") @Delete("followups/:fuId") @HttpCode(204) async delFu(@Param("fuId", uuid) id: string) { await must(this.db, "followups", id); await this.s.deleteFollowup(id); }
}
