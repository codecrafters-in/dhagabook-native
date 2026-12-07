import { Body, Controller, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from "@nestjs/common";
import { BillSchema, CancelSchema, ConvertSchema, CreditNoteSchema, InvoiceSchema, SalesDocPatchSchema, SalesDocSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { SalesService, type Ctx } from "./sales.service";

const uuid = new ParseUUIDPipe();
const ListQuery = z.object({ kind: z.enum(["quotation", "order", "invoice", "credit_note", "bill", "debit_note"]).optional(), status: z.string().max(20).optional(), partyId: z.string().uuid().optional(), q: z.string().trim().max(60).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });
const key = (k?: string) => (k && /^[\w-]{8,100}$/.test(k) ? k : undefined);
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });

@Controller("teams/:tid")
@TeamScoped()
export class SalesController {
  constructor(private readonly sales: SalesService) {}

  @TenantResource() @Can("sales", "view") @Get("sales/docs") list(@Query() q: unknown) { return this.sales.list(parse(ListQuery, q)); }
  @TenantResource() @Can("sales", "view") @Get("sales/items") items(@Query("q") q?: string, @Query("partyId") p?: string, @Query("purchase") pu?: string) { return this.sales.items((q ?? "").trim().slice(0, 60), p && z.string().uuid().safeParse(p).success ? p : undefined, pu === "1"); }
  @TenantResource() @Can("sales", "view") @Get("sales/docs/:docId") get(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { return this.sales.get(id, ctx(r)); }

  @TenantResource() @Can("sales", "create") @Post("sales/docs") create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.sales.createDoc(ctx(r), parse(SalesDocSchema, b)); }
  @TenantResource() @Can("sales", "edit") @Put("sales/docs/:docId") update(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.update(ctx(r), id, parse(SalesDocPatchSchema, b)); }
  @TenantResource() @Can("sales", "create") @Post("sales/invoices") createInvoice(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.sales.createInvoice(ctx(r), key(k), parse(InvoiceSchema, b)); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/bills") createBill(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.sales.createBill(ctx(r), key(k), parse(BillSchema, b)); }
  @TenantResource() @Can("sales", "create") @Post("sales/docs/:docId/convert") @HttpCode(201) convert(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.convert(ctx(r), id, key(k), parse(ConvertSchema, b ?? {})); }
  @TenantResource() @Can("sales", "delete") @Post("sales/docs/:docId/cancel") @HttpCode(200) cancel(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.cancel(ctx(r), id, parse(CancelSchema, b).reason); }
  @TenantResource() @Can("sales", "create") @Post("sales/docs/:docId/credit-note") @HttpCode(201) credit(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("docId", uuid) id: string, @Body() b: unknown) { return this.sales.creditNote(ctx(r), id, key(k), parse(CreditNoteSchema, b)); }
}
