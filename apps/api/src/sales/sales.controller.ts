import { Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req, StreamableFile } from "@nestjs/common";
import { BillSchema, CancelSchema, ConvertSchema, CreditNoteSchema, ValueNoteSchema, DispatchSchema, DraftSchema, FulfilSchema, InvoiceSchema, SalesDocPatchSchema, SalesDocSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { can } from "@dhagabook/shared";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { ProductionService } from "../production/production.service";
import { SalesService, type Ctx } from "./sales.service";

const uuid = new ParseUUIDPipe();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
/** One id, or several separated by commas (a multi-select filter). `none` stands for no agent. */
const idList = (allowNone: boolean) => z.string().max(2000).refine((v) => { const p = v.split(","); return p.length <= 50 && p.every((x) => z.string().uuid().safeParse(x).success || (allowNone && x === "none")); }, "Not a valid list of ids");
const ListQuery = z.object({
  kind: z.enum(["quotation", "order", "invoice", "credit_note", "bill", "debit_note"]).optional(), status: z.string().max(20).optional(), state: z.enum(["open", "won", "expired", "to_pack", "ready", "delivered"]).optional(),
  partyId: idList(false).optional(), transporterId: z.string().uuid().optional(), agentId: idList(true).optional(), q: z.string().trim().max(60).optional(), from: day.optional(), to: day.optional(),
  book: z.enum(["gst", "ch"]).optional(), pay: z.enum(["unpaid", "paid", "part", "overdue"]).optional(), einv: z.literal("pending").optional(), /** "0" leaves the archived ones out, as the list screens do. */ archived: z.literal("0").optional(), cursor: z.string().max(500).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), sort: z.enum(["new", "old", "high", "low", "party", "due", "number"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(30),
});
const PurchaseListQuery = ListQuery.extend({ kind: z.enum(["bill", "debit_note"]).default("bill") });
const SummaryQuery = z.object({ book: z.enum(["gst", "ch"]).default("gst") });
const ContextQuery = z.object({ partyId: z.string().uuid() });
const key = (k?: string) => (k && /^[\w-]{8,100}$/.test(k) ? k : undefined);
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });

@Controller("teams/:tid")
@TeamScoped()
export class SalesController {
  constructor(private readonly sales: SalesService, private readonly production: ProductionService) {}

  /** Cancels sales papers and, when asked, the unfinished production made for the orders among them; all of it or nothing. */
  private async stopping<T>(r: AuthedRequest, orderIds: string[], x: { reason: string; production: boolean }, fn: () => Promise<T>): Promise<T> {
    if (x.production && !can(r.auth.role, "production", "edit")) throw new ForbiddenException("You may not cancel production. Ask the person who looks after it.");
    const out = await fn();
    if (x.production) await this.production.cancelFor(r.auth.teamId!, r.auth.userId, orderIds, x.reason);
    return out;
  }
  private async ordersOf(id: string): Promise<string[]> { return (await this.sales.undoPlan(id))._docs.filter((d) => d.kind === "order").map((d) => d.id); }

  @TenantResource() @Can("sales", "view") @Get("sales/docs") list(@Query() q: unknown) { return this.sales.list(parse(ListQuery, q)); }
  @TenantResource() @Can("sales", "view") @Get("sales/items") items(@Query("q") q?: string, @Query("partyId") p?: string, @Query("purchase") pu?: string, @Query("cat") cat?: string, @Query("ids") ids?: string) { return this.sales.items((q ?? "").trim().slice(0, 60), p && z.string().uuid().safeParse(p).success ? p : undefined, pu === "1", cat && z.string().uuid().safeParse(cat).success ? cat : undefined, ids ? parse(z.array(z.string().uuid()).max(200), ids.split(",")) : undefined); }
  @Can("sales", "view") @Get("sales/summary") summary(@Query() q: unknown) { return this.sales.summary("invoice", parse(SummaryQuery, q).book); }
  @Can("sales", "view") @Get("sales/party-context") context(@Query() q: unknown) { return this.sales.context(parse(ContextQuery, q).partyId, "invoice"); }
  @Can("sales", "view") @Get("sales/drafts") drafts(@Query() q: unknown) { return this.sales.list({ ...parse(ListQuery, q), kind: "invoice", status: "draft" }); }
  @TenantResource() @Can("sales", "view") @Get("sales/drafts/:docId") draft(@Param("docId", uuid) id: string) { return this.sales.getDraft(id); }
  @TenantResource() @Can("sales", "create") @Post("sales/drafts") saveDraft(@Req() r: AuthedRequest, @Body() b: unknown) { return this.sales.createDraft(ctx(r), { ...parse(DraftSchema, b), kind: "invoice" }); }
  @TenantResource() @Can("sales", "edit") @Put("sales/drafts/:docId") editDraft(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.updateDraft(ctx(r), id, { ...parse(DraftSchema, b), kind: "invoice" }); }
  @TenantResource() @Can("sales", "delete") @Delete("sales/drafts/:docId") @HttpCode(204) dropDraft(@Param("docId", uuid) id: string) { return this.sales.deleteDraft(id); }
  @TenantResource() @Can("sales", "create") @Post("sales/drafts/:docId/confirm") @HttpCode(201) confirmDraft(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string) { return this.sales.confirmDraft(ctx(r), id, key(k)); }
  @TenantResource() @Can("sales", "edit") @Post("sales/docs/:docId/fulfil") @HttpCode(200) fulfil(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.fulfil(ctx(r), id, parse(FulfilSchema, b).status); }

  // Vendor bills have their own permission (purchase), so the purchase screens read through these.
  @TenantResource() @Can("purchase", "view") @Get("purchase/docs") billList(@Query() q: unknown) { return this.sales.list(parse(PurchaseListQuery, q)); }
  @TenantResource() @Can("purchase", "view") @Get("purchase/docs/:docId") billGet(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { return this.sales.get(id, ctx(r)); }
  @Can("purchase", "view") @Get("purchase/summary") billSummary(@Query() q: unknown) { return this.sales.summary("bill", parse(SummaryQuery, q).book); }
  @Can("purchase", "view") @Get("purchase/party-context") billContext(@Query() q: unknown) { return this.sales.context(parse(ContextQuery, q).partyId, "bill"); }
  @Can("purchase", "view") @Get("purchase/drafts") billDrafts(@Query() q: unknown) { return this.sales.list({ ...parse(ListQuery, q), kind: "bill", status: "draft" }); }
  @TenantResource() @Can("purchase", "view") @Get("purchase/drafts/:docId") billDraft(@Param("docId", uuid) id: string) { return this.sales.getDraft(id); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/drafts") saveBillDraft(@Req() r: AuthedRequest, @Body() b: unknown) { return this.sales.createDraft(ctx(r), { ...parse(DraftSchema, b), kind: "bill" }); }
  @TenantResource() @Can("purchase", "edit") @Put("purchase/drafts/:docId") editBillDraft(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.updateDraft(ctx(r), id, { ...parse(DraftSchema, b), kind: "bill" }); }
  @TenantResource() @Can("purchase", "delete") @Delete("purchase/drafts/:docId") @HttpCode(204) dropBillDraft(@Param("docId", uuid) id: string) { return this.sales.deleteDraft(id); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/drafts/:docId/confirm") @HttpCode(201) confirmBillDraft(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string) { return this.sales.confirmDraft(ctx(r), id, key(k)); }
  @TenantResource() @Can("sales", "view") @Get("sales/docs/:docId/pdf") async pdf(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { const f = await this.sales.pdf(id, ctx(r)); return new StreamableFile(f.bytes, { type: "application/pdf", disposition: `attachment; filename="${f.name}"` }); }
  @TenantResource() @Can("purchase", "view") @Get("purchase/docs/:docId/pdf") async billPdf(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { const f = await this.sales.pdf(id, ctx(r)); return new StreamableFile(f.bytes, { type: "application/pdf", disposition: `attachment; filename="${f.name}"` }); }
  @TenantResource() @Can("sales", "view") @Get("sales/docs/:docId") get(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { return this.sales.get(id, ctx(r)); }

  @TenantResource() @Can("sales", "create") @Post("sales/docs") create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.sales.createDoc(ctx(r), parse(SalesDocSchema, b)); }
  @TenantResource() @Can("sales", "edit") @Put("sales/docs/:docId") update(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.update(ctx(r), id, parse(SalesDocPatchSchema, b)); }
  @TenantResource() @Can("sales", "create") @Post("sales/invoices") createInvoice(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.sales.createInvoice(ctx(r), key(k), parse(InvoiceSchema, b)); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/bills") createBill(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.sales.createBill(ctx(r), key(k), parse(BillSchema, b)); }
  /** Correct a saved bill: same number, same payments; stock, tax and balance follow. */
  @TenantResource() @Can("sales", "edit") @Put("sales/invoices/:docId") editInvoice(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.editBill(ctx(r), id, "invoice", parse(InvoiceSchema, b)); }
  @TenantResource() @Can("purchase", "edit") @Put("purchase/bills/:docId") editBill(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.editBill(ctx(r), id, "bill", parse(BillSchema, b)); }
  @TenantResource() @Can("sales", "create") @Post("sales/docs/:docId/convert") @HttpCode(201) convert(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.convert(ctx(r), id, key(k), parse(ConvertSchema, b ?? {})); }
  @TenantResource() @Can("sales", "edit") @Put("sales/docs/:docId/dispatch") dispatch(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.dispatch(ctx(r), id, parse(DispatchSchema, b)); }
  @TenantResource() @Can("sales", "delete") @Get("sales/docs/:docId/delete-check") deleteCheck(@Param("docId", uuid) id: string) { return this.sales.deleteCheck(id); }
  @TenantResource() @Can("sales", "delete") @Post("sales/docs/:docId/cancel") @HttpCode(200) cancel(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { const x = parse(CancelSchema, b); return this.stopping(r, [id], x, () => this.sales.cancel(ctx(r), id, x.reason)); }
  @TenantResource() @Can("sales", "delete") @Get("sales/docs/:docId/undo-check") undoCheck(@Param("docId", uuid) id: string) { return this.sales.undoCheck(id); }
  @TenantResource() @Can("sales", "delete") @Post("sales/docs/:docId/undo") @HttpCode(200) async undo(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { const x = parse(CancelSchema, b); return this.stopping(r, x.production ? await this.ordersOf(id) : [], x, () => this.sales.undo(ctx(r), id, x.reason, can(r.auth.role, "payments", "delete"))); }
  /** The unfinished production behind a sale, to ask about when it is cancelled. */
  @TenantResource() @Can("sales", "delete") @Get("sales/docs/:docId/open-production") async openProduction(@Param("docId", uuid) id: string) { return this.production.openFor(await this.ordersOf(id)); }
  @TenantResource() @Can("sales", "create") @Post("sales/docs/:docId/credit-note") @HttpCode(201) credit(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.creditNote(ctx(r), id, key(k), parse(CreditNoteSchema, b)); }
  @TenantResource() @Can("sales", "create") @Post("sales/docs/:docId/value-note") @HttpCode(201) valueNote(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.valueNote(ctx(r), id, key(k), parse(ValueNoteSchema, b)); }
}
