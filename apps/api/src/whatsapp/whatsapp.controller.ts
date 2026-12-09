import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { WhatsappChatSendSchema, WhatsappConnectSchema, WhatsappOptOutSchema, WhatsappSecretSchema, WhatsappSendSchema, WhatsappTestSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { WhatsappInboxService } from "./inbox.service";
import { WhatsappService } from "./whatsapp.service";

@Controller("teams/:tid/whatsapp")
@TeamScoped()
export class WhatsappController {
  constructor(private readonly wa: WhatsappService, private readonly inbox: WhatsappInboxService) {}
  @TenantResource() @Can("settings", "view") @Get("status") status() { return this.wa.status(); }
  @TenantResource() @Can("settings", "edit") @Put("connection") connect(@Req() r: AuthedRequest, @Body() b: unknown) { return this.wa.connect(r.auth.userId, parse(WhatsappConnectSchema, b)); }
  @TenantResource() @Can("settings", "view") @Get("optouts") optouts() { return this.wa.optouts(); }
  @TenantResource() @Can("settings", "edit") @Put("secret") secret(@Body() b: unknown) { return this.wa.saveSecret(parse(WhatsappSecretSchema, b).appSecret); }
  @TenantResource() @Can("settings", "edit") @Delete("connection") disconnect() { return this.wa.disconnect(); }
  @TenantResource() @Can("settings", "edit") @Post("test") @HttpCode(200) test(@Body() b: unknown) { return this.wa.test(parse(WhatsappTestSchema, b).to); }
  @TenantResource() @Can("sales", "create") @Post("send") @HttpCode(200) send(@Body() b: unknown) { return this.wa.send(parse(WhatsappSendSchema, b)); }

  // ---- Inbox ----
  private peer(raw: string): string { if (!/^\d{8,20}$/.test(raw)) throw new BadRequestException("That is not a WhatsApp number"); return raw; }
  @TenantResource() @Can("crm", "view") @Get("conversations") conversations(@Query("q") q?: string, @Query("before") before?: string) { return this.inbox.conversations((q ?? "").trim().slice(0, 60), before); }
  @TenantResource() @Can("crm", "view") @Get("unread") async unread() { return { unread: await this.inbox.unreadTotal() }; }
  @TenantResource() @Can("crm", "view") @Get("conversations/:peer") thread(@Param("peer") peer: string, @Query("before") before?: string) { return this.inbox.thread(this.peer(peer), before); }
  @TenantResource() @Can("crm", "view") @Post("conversations/:peer/read") @HttpCode(204) async read(@Param("peer") peer: string) { await this.inbox.markRead(this.peer(peer)); }
  @TenantResource() @Can("crm", "edit") @Put("conversations/:peer/optout") @HttpCode(204) async optOut(@Param("peer") peer: string, @Body() b: unknown) { await this.inbox.setOptOut(this.peer(peer), parse(WhatsappOptOutSchema, b).out); }
  @TenantResource() @Can("crm", "create") @Post("conversations/:peer/messages") @HttpCode(200)
  async chatSend(@Param("peer") peer: string, @Body() b: unknown) {
    const p = this.peer(peer), body = parse(WhatsappChatSendSchema, b);
    const r = await this.wa.sendFree(p, body);
    return { ...(await this.inbox.thread(p)), ...(r.error ? { error: r.error } : {}) };
  }
  @TenantResource() @Can("crm", "view") @Get("media/:messageId")
  async media(@Param("messageId", new ParseUUIDPipe()) id: string) {
    const m = await this.wa.media(id);
    const inline = /^(image\/(jpeg|png|webp|gif)|video\/(mp4|3gpp)|audio\/(ogg|mpeg|mp4|aac|amr))/.test(m.mime);
    return new StreamableFile(m.bytes, { type: inline ? m.mime : "application/octet-stream", disposition: `${inline ? "inline" : "attachment"}; filename="${(m.filename || "file").replace(/[^\w. -]/g, "_")}"` });
  }
}
