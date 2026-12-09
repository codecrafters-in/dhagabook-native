import { Body, Controller, Delete, Get, HttpCode, Post, Put, Req } from "@nestjs/common";
import { WhatsappConnectSchema, WhatsappSecretSchema, WhatsappSendSchema, WhatsappTestSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { WhatsappService } from "./whatsapp.service";

@Controller("teams/:tid/whatsapp")
@TeamScoped()
export class WhatsappController {
  constructor(private readonly wa: WhatsappService) {}
  @TenantResource() @Can("settings", "view") @Get("status") status() { return this.wa.status(); }
  @TenantResource() @Can("settings", "edit") @Put("connection") connect(@Req() r: AuthedRequest, @Body() b: unknown) { return this.wa.connect(r.auth.userId, parse(WhatsappConnectSchema, b)); }
  @TenantResource() @Can("settings", "view") @Get("optouts") optouts() { return this.wa.optouts(); }
  @TenantResource() @Can("settings", "edit") @Put("secret") secret(@Body() b: unknown) { return this.wa.saveSecret(parse(WhatsappSecretSchema, b).appSecret); }
  @TenantResource() @Can("settings", "edit") @Delete("connection") disconnect() { return this.wa.disconnect(); }
  @TenantResource() @Can("settings", "edit") @Post("test") @HttpCode(200) test(@Body() b: unknown) { return this.wa.test(parse(WhatsappTestSchema, b).to); }
  @TenantResource() @Can("sales", "create") @Post("send") @HttpCode(200) send(@Body() b: unknown) { return this.wa.send(parse(WhatsappSendSchema, b)); }
}
