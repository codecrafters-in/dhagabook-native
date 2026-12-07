import { Body, Controller, ForbiddenException, Get, Headers, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { AccountTransferSchema, CancelPaymentSchema, ExpenseSchema, PaymentSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import type { Ctx } from "../sales/sales.service";
import { PaymentsService } from "./payments.service";

const uuid = new ParseUUIDPipe();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const ListQuery = z.object({ partyId: z.string().uuid().optional(), kind: z.enum(["receipt", "payment"]).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });
const key = (k?: string) => (k && /^[\w-]{8,100}$/.test(k) ? k : undefined);
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });
const book = (b?: string) => { if (b !== "gst" && b !== "ch") throw new NotFoundException(); return b; };

@Controller("teams/:tid")
@TeamScoped()
export class PaymentsController {
  constructor(private readonly pay: PaymentsService) {}

  @TenantResource() @Can("payments", "view") @Get("payments") list(@Query() q: unknown) { return this.pay.list(parse(ListQuery, q)); }
  @TenantResource() @Can("payments", "view") @Get("payments/:payId") get(@Param("payId", uuid) id: string) { return this.pay.get(id); }
  @TenantResource() @Can("payments", "create") @Post("payments") create(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.pay.create(ctx(r), key(k), parse(PaymentSchema, b)); }
  @TenantResource() @Can("payments", "delete") @Post("payments/:payId/cancel") @HttpCode(200) cancel(@Req() r: AuthedRequest, @Param("payId", uuid) id: string, @Body() b: unknown) { return this.pay.cancel(ctx(r), id, parse(CancelPaymentSchema, b).reason); }

  @TenantResource() @Can("payments", "view") @Get("parties/:partyId/open-bills") openBills(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string, @Query("kind") k?: string) { const bk = book(b ?? "gst"); if (bk === "ch" && !r.auth.ch) throw new ForbiddenException("The CH book needs the CH right"); return this.pay.openBills(id, bk, k === "payment" ? "payment" : "receipt"); }
  @TenantResource() @Can("payments", "create") @Post("parties/:partyId/apply-advance") @HttpCode(200) apply(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string) { return this.pay.applyAdvance(ctx(r), id, book(b ?? "gst")); }
  @TenantResource() @Can("payments", "view") @Get("parties/:partyId/ledger") ledger(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string) { return this.pay.ledger(id, book(b ?? "gst"), ctx(r)); }

  @TenantResource() @Can("payments", "view") @Get("accounts/balances") balances() { return this.pay.balances(); }
  @TenantResource() @Can("payments", "view") @Get("expenses") expenses() { return this.pay.expenses(); }
  @TenantResource() @Can("payments", "create") @Post("expenses") expense(@Req() r: AuthedRequest, @Body() b: unknown) { return this.pay.addExpense(ctx(r), parse(ExpenseSchema, b)); }
  @TenantResource() @Can("payments", "create") @Post("account-transfers") transfer(@Req() r: AuthedRequest, @Body() b: unknown) { return this.pay.transfer(ctx(r), parse(AccountTransferSchema, b)); }
  @TenantResource() @Can("reports", "view") @Get("reports/daybook") dayBook(@Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const f = from ?? new Date().toISOString().slice(0, 10), t = to ?? f;
    if (!dateRe.test(f) || !dateRe.test(t) || (b && b !== "gst" && b !== "ch")) throw new NotFoundException();
    return this.pay.dayBook(f, t, b as "gst" | "ch" | undefined);
  }
}
