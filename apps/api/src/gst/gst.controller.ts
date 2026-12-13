import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Patch, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { EInvoiceCancelSchema, EInvoiceDoneSchema, EWayBillSchema, EWayCancelSchema, EWayExtendSchema, EWayPartBSchema, EWaySaveSchema, EWayUpdateSchema, ItcReversalSchema, MonthSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { must } from "../common/rows";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { Db } from "../db/db.service";
import { GstDocsService } from "./gst-docs.service";
import { ReportsGstService } from "./reports-gst.service";
import { istToday } from "../today";

const isUUID = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const month = (m?: string) => { const v = m ?? istToday().slice(0, 7); if (!MonthSchema.safeParse(v).success) throw new BadRequestException("Pick a month like 2026-12"); return v; };

@Controller("teams/:tid")
@TeamScoped()
export class GstController {
  constructor(private readonly rep: ReportsGstService, private readonly docs: GstDocsService, private readonly db: Db) {}

  @TenantResource() @Can("reports", "view") @Get("reports/gstr1") gstr1(@Query("month") m?: string) { return this.rep.gstr1(month(m)); }
  @TenantResource() @Can("reports", "view") @Get("reports/gstr1/json") async gstr1Json(@Query("month") m?: string) {
    const c = await this.db.one<{ gstin: string }>("SELECT gstin FROM team_company LIMIT 1");
    if (!c?.gstin) throw new BadRequestException("Set your company GSTIN in Settings > Company before downloading the GSTR-1 file.");
    return this.rep.gstr1Json(month(m), c.gstin);
  }
  @TenantResource() @Can("reports", "view") @Get("reports/gstr3b") gstr3b(@Query("month") m?: string) { return this.rep.gstr3b(month(m)); }
  @TenantResource() @Can("reports", "edit") @Post("gst/itc-reversals") addReversal(@Req() r: AuthedRequest, @Body() b: unknown) { return this.rep.addReversal(r.auth.teamId!, parse(ItcReversalSchema, b)); }
  @TenantResource() @Can("reports", "edit") @Delete("gst/itc-reversals/:id") @HttpCode(204) async deleteReversal(@Param("id", new ParseUUIDPipe()) id: string) { await this.rep.deleteReversal(id); }
  @TenantResource() @Can("reports", "view") @Get("reports/gstr3b/json") async gstr3bJson(@Query("month") m?: string) {
    const c = await this.db.one<{ gstin: string }>("SELECT gstin FROM team_company LIMIT 1");
    if (!c?.gstin) throw new BadRequestException("Set your company GSTIN in Settings > Company before downloading the GSTR-3B file.");
    return this.rep.gstr3bJson(month(m), c.gstin);
  }
  @TenantResource() @Can("reports", "view") @Get("reports/hsn-summary") hsn(@Query("month") m?: string) { return this.rep.hsn(month(m)); }

  @TenantResource() @Can("sales", "view") @Get("e-invoices") einvoices(@Query("month") m?: string) { return this.docs.einvoices(month(m)); }
  @Can("sales", "view") @Get("e-invoices/json") einvoiceFile(@Query("ids") ids = "") { return this.docs.einvoiceFile(ids.split(",").filter(Boolean).map((i) => { if (!isUUID(i)) throw new NotFoundException(); return i; })); }
  @TenantResource() @Can("sales", "edit") @Post("e-invoices/:docId/done") @HttpCode(200) async einvoiceDone(@Req() r: AuthedRequest, @Param("docId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "sales_docs", id); await this.docs.einvoiceDone(r.auth.teamId!, r.auth.userId, id, parse(EInvoiceDoneSchema, b)); return { id }; }
  @TenantResource() @Can("sales", "edit") @Post("e-invoices/:docId/cancel") @HttpCode(200) async einvoiceCancel(@Param("docId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "sales_docs", id); parse(EInvoiceCancelSchema, b); await this.docs.einvoiceCancel(id); return { id }; }
  @TenantResource() @Can("sales", "view") @Get("e-way-bills") eways() { return this.docs.eways(); }
  @Can("sales", "view") @Get("e-way-bills/part-a") partAMany(@Query("ids") ids = "") { return this.docs.partA(ids.split(",").filter(Boolean).map((i) => { if (!isUUID(i)) throw new NotFoundException(); return i; })); }
  @TenantResource() @Can("sales", "view") @Get("e-way-bills/:ewayId") async ewayOne(@Param("ewayId", new ParseUUIDPipe()) id: string) { await must(this.db, "eway_bills", id); return this.docs.detail(id); }
  @TenantResource() @Can("sales", "view") @Get("e-way-bills/:ewayId/part-a") partA(@Param("ewayId", new ParseUUIDPipe()) id: string) { return this.docs.partA([id]); }
  @TenantResource() @Can("sales", "create") @Post("e-way-bills") async addEway(@Req() r: AuthedRequest, @Body() b: unknown) { return this.docs.createEway(r.auth.teamId!, r.auth.userId, parse(EWayBillSchema, b).docId); }
  @TenantResource() @Can("sales", "edit") @Patch("e-way-bills/:ewayId") async editEway(@Param("ewayId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "eway_bills", id); await this.docs.updateEway(id, parse(EWayUpdateSchema, b)); return { id }; }
  @TenantResource() @Can("sales", "delete") @Delete("e-way-bills/:ewayId") @HttpCode(204) async deleteEway(@Param("ewayId", new ParseUUIDPipe()) id: string) { await must(this.db, "eway_bills", id); await this.docs.deleteEway(id); }
  @TenantResource() @Can("sales", "edit") @Post("e-way-bills/:ewayId/cancel") @HttpCode(200) async cancelEway(@Param("ewayId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "eway_bills", id); await this.docs.cancelEway(id, parse(EWayCancelSchema, b)); return { id }; }
  @TenantResource() @Can("sales", "edit") @Post("e-way-bills/:ewayId/reset") @HttpCode(200) async resetEway(@Param("ewayId", new ParseUUIDPipe()) id: string) { await must(this.db, "eway_bills", id); await this.docs.resetEway(id); return { id }; }
  @TenantResource() @Can("sales", "edit") @Post("e-way-bills/:ewayId/part-b") @HttpCode(200) async partB(@Req() r: AuthedRequest, @Param("ewayId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "eway_bills", id); await this.docs.updatePartB(id, r.auth.userId, parse(EWayPartBSchema, b)); return { id }; }
  @TenantResource() @Can("sales", "edit") @Post("e-way-bills/:ewayId/extend") @HttpCode(200) async extend(@Req() r: AuthedRequest, @Param("ewayId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "eway_bills", id); await this.docs.extendEway(id, r.auth.userId, parse(EWayExtendSchema, b)); return { id }; }
  @TenantResource() @Can("sales", "edit") @Post("e-way-bills/:ewayId/number") @HttpCode(200) async saveEway(@Param("ewayId", new ParseUUIDPipe()) id: string, @Body() b: unknown) { await must(this.db, "eway_bills", id); await this.docs.generateEway(id, parse(EWaySaveSchema, b)); return { id }; }
}
