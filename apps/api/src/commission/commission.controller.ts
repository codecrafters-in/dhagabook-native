import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { CommissionPayoutSchema, CommissionRangeSchema, CommissionRuleSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { CommissionService } from "./commission.service";

const uuid = new ParseUUIDPipe();
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });

/** Rules and the agent list need the parties right; paying an agent needs the payments right. */
@Controller("teams/:tid/commission")
@TeamScoped()
export class CommissionController {
  constructor(private readonly s: CommissionService, private readonly db: Db) {}

  @Can("parties", "view") @Get("agents") agents() { return this.s.agents(); }
  @TenantResource() @Can("parties", "view") @Get("agents/:agentId") async detail(@Param("agentId", uuid) id: string) { return this.s.detail(id); }
  @TenantResource() @Can("parties", "edit") @Post("agents/:agentId/rules") async addRule(@Req() r: AuthedRequest, @Param("agentId", uuid) id: string, @Body() b: unknown) {
    await must(this.db, "parties", id); return { id: await this.s.setRule(r.auth.teamId!, r.auth.userId, id, parse(CommissionRuleSchema, b)) };
  }
  @TenantResource() @Can("parties", "edit") @Delete("rules/:ruleId") @HttpCode(204) async delRule(@Param("ruleId", uuid) id: string) { await must(this.db, "commission_rules", id); await this.s.deleteRule(id); }
  @TenantResource() @Can("parties", "view") @Get("agents/:agentId/statement") async statement(@Param("agentId", uuid) id: string, @Query() q: unknown) {
    await must(this.db, "parties", id);
    const x = parse(CommissionRangeSchema, q);
    return this.s.statement(id, x.from ?? `${today().slice(0, 7)}-01`, x.to ?? today());
  }
  @TenantResource() @Can("payments", "create") @Post("agents/:agentId/payouts") async payout(@Req() r: AuthedRequest, @Param("agentId", uuid) id: string, @Body() b: unknown) {
    await must(this.db, "parties", id); return { id: await this.s.payout(r.auth.teamId!, r.auth.userId, id, parse(CommissionPayoutSchema, b)) };
  }
  @TenantResource() @Can("payments", "edit") @Post("payouts/:payoutId/cancel") @HttpCode(204) async cancelPayout(@Param("payoutId", uuid) id: string) { await must(this.db, "commission_payouts", id); await this.s.cancelPayout(id); }
}
