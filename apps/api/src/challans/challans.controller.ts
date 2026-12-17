import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Req } from "@nestjs/common";
import { ChallanSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { ChallansService } from "./challans.service";

const uuid = new ParseUUIDPipe();

@Controller("teams/:tid")
@TeamScoped()
export class ChallansController {
  constructor(private readonly s: ChallansService) {}
  @TenantResource() @Can("sales", "view") @Get("challans") list() { return this.s.list(); }
  @TenantResource() @Can("sales", "view") @Get("challans/for-doc/:docId") forDoc(@Param("docId", uuid) docId: string) { return this.s.forDoc(docId); }
  @TenantResource() @Can("sales", "view") @Get("challans/:id") get(@Param("id", uuid) id: string) { return this.s.get(id); }
  @TenantResource() @Can("sales", "create") @Post("challans") create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.s.create(r.auth.teamId!, r.auth.userId, parse(ChallanSchema, b)); }
  @TenantResource() @Can("sales", "delete") @Post("challans/:id/cancel") @HttpCode(200) cancel(@Param("id", uuid) id: string) { return this.s.cancel(id); }
}
