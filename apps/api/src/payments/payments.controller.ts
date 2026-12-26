import { Body, Controller, Delete, ForbiddenException, Get, Headers, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Put, Query, Req } from "@nestjs/common";
import { AccountMetaSchema, AccountTransferSchema, BankIgnoreSchema, BankImportSchema, BankMatchSchema, CancelPaymentSchema, ChequeSchema, PaymentEditSchema, ExpenseSchema, PAY_MODES, PaymentSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import type { Ctx } from "../sales/sales.service";
import { PaymentsService } from "./payments.service";
import { istToday } from "../today";

const uuid = new ParseUUIDPipe();
const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const day = z.string().regex(dateRe).optional();
const ListQuery = z.object({ partyId: z.string().uuid().optional(), kind: z.enum(["receipt", "payment"]).optional(), mode: z.enum(PAY_MODES).optional(), from: day, to: day, q: z.string().trim().max(60).optional(), cheques: z.enum(["1", "0"]).optional(), archived: z.literal("0").optional(), cursor: z.string().max(500).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), sort: z.enum(["new", "old", "high", "low"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });
const ExpQuery = z.object({ from: day, to: day, category: z.string().trim().max(60).optional(), mode: z.enum(PAY_MODES).optional(), q: z.string().trim().max(60).optional() });
const Range = z.object({ from: z.string().regex(dateRe), to: z.string().regex(dateRe) });
const key = (k?: string) => (k && /^[\w-]{8,100}$/.test(k) ? k : undefined);
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });
const book = (b?: string) => { if (b !== "gst" && b !== "ch") throw new NotFoundException(); return b; };

@Controller("teams/:tid")
@TeamScoped()
export class PaymentsController {
  constructor(private readonly pay: PaymentsService) {}

  @TenantResource() @Can("payments", "view") @Get("payments") list(@Query() q: unknown) { const f = parse(ListQuery, q); return this.pay.list({ ...f, cheques: f.cheques === "1" }); }
  @TenantResource() @Can("payments", "view") @Get("payments-summary") summary(@Query() q: unknown) { const r = parse(Range, q); return this.pay.summary(r.from, r.to); }
  @TenantResource() @Can("payments", "edit") @Post("payments/:payId/cheque") @HttpCode(200) cheque(@Req() r: AuthedRequest, @Param("payId", uuid) id: string, @Body() b: unknown) { return this.pay.cheque(ctx(r), id, parse(ChequeSchema, b).status); }
  @TenantResource() @Can("payments", "view") @Get("payments/:payId") get(@Param("payId", uuid) id: string) { return this.pay.get(id); }
  @TenantResource() @Can("payments", "create") @Post("payments") create(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Body() b: unknown) { return this.pay.create(ctx(r), key(k), parse(PaymentSchema, b)); }
  @TenantResource() @Can("payments", "edit") @Put("payments/:payId") edit(@Req() r: AuthedRequest, @Param("payId", uuid) id: string, @Body() b: unknown) { return this.pay.edit(ctx(r), id, parse(PaymentEditSchema, b)); }
  @TenantResource() @Can("payments", "delete") @Post("payments/:payId/cancel") @HttpCode(200) cancel(@Req() r: AuthedRequest, @Param("payId", uuid) id: string, @Body() b: unknown) { return this.pay.cancel(ctx(r), id, parse(CancelPaymentSchema, b).reason); }

  @TenantResource() @Can("payments", "view") @Get("parties/:partyId/open-bills") openBills(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string, @Query("kind") k?: string) { const bk = book(b ?? "gst"); if (bk === "ch" && !r.auth.ch) throw new ForbiddenException("The CH book needs the CH right"); return this.pay.openBills(id, bk, k === "payment" ? "payment" : "receipt"); }
  @TenantResource() @Can("payments", "create") @Post("parties/:partyId/apply-advance") @HttpCode(200) apply(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string) { return this.pay.applyAdvance(ctx(r), id, book(b ?? "gst")); }
  @TenantResource() @Can("payments", "view") @Get("parties/:partyId/ledger") ledger(@Req() r: AuthedRequest, @Param("partyId", uuid) id: string, @Query("book") b?: string) { return this.pay.ledger(id, book(b ?? "gst"), ctx(r)); }

  @TenantResource() @Can("payments", "view") @Get("accounts/balances") balances() { return this.pay.balances(); }
  @TenantResource() @Can("payments", "view") @Get("expenses") expenses() { return this.pay.expenses(); }
  @TenantResource() @Can("payments", "view") @Get("expenses-report") expenseReport(@Query() q: unknown) { return this.pay.expenseReport(parse(ExpQuery, q)); }
  @TenantResource() @Can("payments", "edit") @Put("expenses/:expId") async editExpense(@Req() r: AuthedRequest, @Param("expId", uuid) id: string, @Body() b: unknown) { await this.pay.editExpense(ctx(r), id, parse(ExpenseSchema, b)); return { ok: true }; }
  @TenantResource() @Can("payments", "view") @Get("account-transfers") transfers() { return this.pay.transfers(); }
  @TenantResource() @Can("payments", "edit") @Put("account-transfers/:trId") editTransfer(@Req() r: AuthedRequest, @Param("trId", uuid) id: string, @Body() b: unknown) { return this.pay.editTransfer(ctx(r), id, parse(AccountTransferSchema, b)); }
  @TenantResource() @Can("payments", "delete") @Delete("account-transfers/:trId") deleteTransfer(@Req() r: AuthedRequest, @Param("trId", uuid) id: string) { return this.pay.deleteTransfer(ctx(r), id); }
  @TenantResource() @Can("payments", "delete") @Delete("expenses/:expId") @HttpCode(204) async delExpense(@Req() r: AuthedRequest, @Param("expId", uuid) id: string) { await this.pay.deleteExpense(ctx(r), id); }
  @TenantResource() @Can("payments", "edit") @Put("accounts/:accId/meta") meta(@Req() r: AuthedRequest, @Param("accId", uuid) id: string, @Body() b: unknown) { return this.pay.setMeta(ctx(r), id, parse(AccountMetaSchema, b)); }
  @TenantResource() @Can("payments", "view") @Get("bank-entries") bankEntries(@Query("accountId") a?: string, @Query("status") st?: string) { return this.pay.bankEntries(a && /^[0-9a-f-]{36}$/i.test(a) ? a : undefined, st === "matched" || st === "ignored" ? st : "open"); }
  @TenantResource() @Can("payments", "create") @Post("bank-entries/:entryId/ignore") @HttpCode(200) ignoreBank(@Param("entryId", uuid) id: string, @Body() b: unknown) { return this.pay.ignoreBank(id, parse(BankIgnoreSchema, b).ignored); }
  @TenantResource() @Can("payments", "create") @Post("bank-entries/:entryId/unmatch") @HttpCode(200) unmatchBank(@Req() r: AuthedRequest, @Param("entryId", uuid) id: string) { return this.pay.unmatchBank(ctx(r), id); }
  @TenantResource() @Can("payments", "create") @Post("bank-entries/import") importBank(@Req() r: AuthedRequest, @Body() b: unknown) { return this.pay.importBank(ctx(r), parse(BankImportSchema, b)); }
  @TenantResource() @Can("payments", "create") @Post("bank-entries/:entryId/match") @HttpCode(200) matchBank(@Req() r: AuthedRequest, @Param("entryId", uuid) id: string, @Body() b: unknown) { return this.pay.matchBank(ctx(r), id, parse(BankMatchSchema, b)); }
  @TenantResource() @Can("reports", "view") @Get("reports/day-book") dayEntries(@Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const f = from ?? istToday(), t = to ?? f;
    if (!dateRe.test(f) || !dateRe.test(t) || (b && b !== "gst" && b !== "ch")) throw new NotFoundException();
    return this.pay.dayEntries(f, t, b as "gst" | "ch" | undefined);
  }
  @TenantResource() @Can("payments", "create") @Post("expenses") expense(@Req() r: AuthedRequest, @Body() b: unknown) { return this.pay.addExpense(ctx(r), parse(ExpenseSchema, b)); }
  @TenantResource() @Can("payments", "create") @Post("account-transfers") transfer(@Req() r: AuthedRequest, @Body() b: unknown) { return this.pay.transfer(ctx(r), parse(AccountTransferSchema, b)); }
}
