import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { WhatsappChatSendSchema, WhatsappLimitsSchema, WhatsappLogQuerySchema, WhatsappTemplateEditSchema, WhatsappConnectSchema, WhatsappAutoRuleSchema, AUTO_EVENTS, type AutoEvent, WhatsappAudienceSchema, WhatsappBroadcastSchema, WhatsappBroadcastSendSchema, WhatsappOptOutSchema, WhatsappShareSchema, WhatsappTemplateSchema, WhatsappTemplateSendSchema, WhatsappSecretSchema, WhatsappSendSchema, WhatsappTestSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { WhatsappInboxService } from "./inbox.service";
import { WhatsappAutomationService } from "./automation.service";
import { WhatsappBroadcastService } from "./broadcast.service";
import { WhatsappHealthService } from "./health.service";
import { WhatsappLogService } from "./log.service";
import { WhatsappTemplatesService } from "./templates.service";
import { WhatsappService } from "./whatsapp.service";

@Controller("teams/:tid/whatsapp")
@TeamScoped()
export class WhatsappController {
  constructor(private readonly log: WhatsappLogService, private readonly wa: WhatsappService, private readonly inbox: WhatsappInboxService, private readonly tpl: WhatsappTemplatesService, private readonly auto: WhatsappAutomationService, private readonly bc: WhatsappBroadcastService, private readonly hl: WhatsappHealthService) {}
  @TenantResource() @Can("settings", "view") @Get("status") status() { return this.wa.status(); }
  @TenantResource() @Can("settings", "edit") @Put("connection") connect(@Req() r: AuthedRequest, @Body() b: unknown) { return this.wa.connect(r.auth.userId, parse(WhatsappConnectSchema, b)); }
  @TenantResource() @Can("settings", "view") @Get("optouts") optouts() { return this.wa.optouts(); }
  @TenantResource() @Can("settings", "edit") @Put("secret") secret(@Body() b: unknown) { return this.wa.saveSecret(parse(WhatsappSecretSchema, b).appSecret); }
  @TenantResource() @Can("settings", "edit") @Delete("connection") disconnect() { return this.wa.disconnect(); }
  @TenantResource() @Can("settings", "edit") @Post("test") @HttpCode(200) test(@Body() b: unknown) { return this.wa.test(parse(WhatsappTestSchema, b).to); }
  @TenantResource() @Can("sales", "create") @Post("send") @HttpCode(200) send(@Body() b: unknown) { return this.wa.send(parse(WhatsappSendSchema, b)); }

  // ---- Message log and sending limits ----
  @TenantResource() @Can("settings", "view") @Get("messages") messages(@Query() q: unknown) { return this.log.list(parse(WhatsappLogQuerySchema, q)); }
  @TenantResource() @Can("settings", "view") @Get("usage") usage() { return this.log.usage(); }
  @TenantResource() @Can("settings", "edit") @Put("limits") limits(@Body() b: unknown) { return this.log.setLimits(parse(WhatsappLimitsSchema, b)); }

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

  // ---- Templates ----
  @TenantResource() @Can("crm", "view") @Get("templates") templates() { return this.tpl.list(); }
  @TenantResource() @Can("crm", "create") @Post("templates") createTemplate(@Body() b: unknown) { return this.tpl.create(parse(WhatsappTemplateSchema, b)); }
  @TenantResource() @Can("crm", "edit") @Post("templates/sync") @HttpCode(200) syncTemplates() { return this.tpl.sync(); }
  @TenantResource() @Can("crm", "edit") @Put("templates/:id") updateTemplate(@Param("id", new ParseUUIDPipe()) id: string, @Body() b: unknown) { return this.tpl.update(id, parse(WhatsappTemplateSchema, b)); }
  @TenantResource() @Can("crm", "delete") @Delete("templates/:id") @HttpCode(204) async deleteTemplate(@Param("id", new ParseUUIDPipe()) id: string) { await this.tpl.remove(id); }
  @TenantResource() @Can("crm", "edit") @Post("templates/:id/edit") @HttpCode(200) editTemplate(@Param("id", new ParseUUIDPipe()) id: string, @Body() b: unknown) { return this.tpl.editAtMeta(id, parse(WhatsappTemplateEditSchema, b)); }
  @TenantResource() @Can("crm", "edit") @Post("templates/:id/submit") @HttpCode(200) submitTemplate(@Param("id", new ParseUUIDPipe()) id: string) { return this.tpl.submit(id); }
  @TenantResource() @Can("crm", "create") @Post("conversations/:peer/template") @HttpCode(200)
  async sendTemplate(@Param("peer") peer: string, @Body() b: unknown) {
    const p = this.peer(peer), body = parse(WhatsappTemplateSendSchema, b);
    const r = await this.tpl.sendTo(p, body.templateId, body.vars, { buttonVars: body.buttonVars, file: body.file });
    return { ...(await this.inbox.thread(p)), ...(r.error ? { error: r.error } : {}) };
  }

  @TenantResource() @Can("crm", "create") @Post("payment-reminder") @HttpCode(200)
  paymentReminder(@Body() b: unknown) { const x = parse(z.object({ partyId: z.string().uuid(), amount: z.number().positive().max(1e10), dueText: z.string().trim().min(1).max(40) }), b); return this.tpl.sendPaymentReminder(x.partyId, x.amount, x.dueText); }

  // ---- Automatic messages ----
  private event(e: string): AutoEvent { if (!(AUTO_EVENTS as readonly string[]).includes(e)) throw new BadRequestException("Unknown event"); return e as AutoEvent; }
  @TenantResource() @Can("crm", "view") @Get("automation") automation() { return this.auto.state(); }
  @TenantResource() @Can("crm", "edit") @Put("automation/:event") setRule(@Param("event") e: string, @Body() b: unknown) { return this.auto.setRule(this.event(e), parse(WhatsappAutoRuleSchema, b)); }
  @TenantResource() @Can("crm", "edit") @Post("automation/run") @HttpCode(200) runAutomation() { return this.auto.run(); }
  @TenantResource() @Can("crm", "edit") @Post("automation/queue/:id/retry") @HttpCode(204) async retryQueue(@Param("id", new ParseUUIDPipe()) id: string) { await this.auto.retry(id); }

  @TenantResource() @Can("crm", "create") @Post("conversations/:peer/share") @HttpCode(200)
  async share(@Param("peer") peer: string, @Body() b: unknown) {
    const p = this.peer(peer), r = await this.wa.shareProducts(p, parse(WhatsappShareSchema, b).items);
    return { ...(await this.inbox.thread(p)), sent: r.sent, ...(r.error ? { error: r.error } : {}) };
  }

  // ---- Broadcast ----
  @TenantResource() @Can("crm", "view") @Get("broadcasts") broadcasts() { return this.bc.list(); }
  @TenantResource() @Can("crm", "view") @Get("broadcasts/estimate") estimate(@Query("kind") kind?: string, @Query("city") city?: string) { return this.bc.estimate(parse(WhatsappAudienceSchema, { kind: kind || "customer", city: city ?? "" })); }
  @TenantResource() @Can("crm", "create") @Post("broadcasts") createBroadcast(@Req() r: AuthedRequest, @Body() b: unknown) { return this.bc.create(r.auth.userId, parse(WhatsappBroadcastSchema, b)); }
  @TenantResource() @Can("crm", "view") @Get("broadcasts/:id") broadcast(@Param("id", new ParseUUIDPipe()) id: string, @Query("status") status?: string) { return this.bc.get(id, status ?? ""); }
  @TenantResource() @Can("crm", "create") @Post("broadcasts/:id/send") @HttpCode(200) sendBroadcast(@Param("id", new ParseUUIDPipe()) id: string, @Body() b: unknown) { return this.bc.send(id, parse(WhatsappBroadcastSendSchema, b ?? {}).scheduledAt); }
  @TenantResource() @Can("crm", "create") @Post("broadcasts/:id/continue") @HttpCode(200) continueBroadcast(@Param("id", new ParseUUIDPipe()) id: string) { return this.bc.step(id); }
  @TenantResource() @Can("crm", "edit") @Post("broadcasts/:id/cancel") @HttpCode(200) cancelBroadcast(@Param("id", new ParseUUIDPipe()) id: string) { return this.bc.cancel(id); }
  @TenantResource() @Can("crm", "create") @Post("broadcasts/:id/resend-failed") @HttpCode(200) resendBroadcast(@Param("id", new ParseUUIDPipe()) id: string) { return this.bc.resendFailed(id); }

  // ---- Health ----
  @TenantResource() @Can("crm", "view") @Get("health") health() { return this.hl.health(); }
  @TenantResource() @Can("crm", "create") @Post("messages/:id/resend") @HttpCode(200) resend(@Param("id", new ParseUUIDPipe()) id: string) { return this.hl.resend(id); }
}
