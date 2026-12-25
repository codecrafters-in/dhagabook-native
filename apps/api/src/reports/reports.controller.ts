import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req } from "@nestjs/common";
import { z } from "zod";
import { Gstr2bMatchSchema } from "@dhagabook/shared";
import { parse } from "../common/zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { type BookSel, ReportsService } from "./reports.service";
import { istToday } from "../today";

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => istToday();
const checkRange = (f: string, t: string) => {
  if (!dateRe.test(f) || !dateRe.test(t) || Number.isNaN(Date.parse(f)) || Number.isNaN(Date.parse(t))) throw new BadRequestException("Pick dates like 2026-12-01");
  if (f > t) throw new BadRequestException("From must be before To");
};
const sel = (b?: string): BookSel => { if (b === undefined) return "both"; if (b === "gst" || b === "ch" || b === "both") return b; throw new NotFoundException(); };

@Controller("teams/:tid")
@TeamScoped()
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @TenantResource() @Can("reports", "view") @Get("reports/dashboard")
  dashboard(@Req() r: AuthedRequest, @Query("book") b?: string, @Query("today") t?: string) {
    if (t && !dateRe.test(t)) throw new NotFoundException();
    return this.reports.dashboard(sel(b), !!r.auth.ch, t ?? today());
  }

  @TenantResource() @Can("reports", "view") @Get("reports/sales-by")
  salesBy(@Req() r: AuthedRequest, @Query("dim") dim?: string, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    if (dim !== "design" && dim !== "colour" && dim !== "size" && dim !== "customer" && dim !== "agent") throw new NotFoundException();
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    checkRange(f, t);
    return this.reports.salesBy(dim, f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/purchase-by-vendor")
  purchaseByVendor(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    checkRange(f, t);
    return this.reports.purchaseByVendor(f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/register")
  register(@Req() r: AuthedRequest, @Query("side") side?: string, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    if (side !== "sales" && side !== "purchase") throw new NotFoundException();
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    checkRange(f, t);
    return this.reports.register(side, f, t, sel(b === undefined ? "gst" : b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/profit-loss")
  profitLoss(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    checkRange(f, t);
    return this.reports.profitLoss(f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/sales-by-design-colour")
  salesByDesignColour(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string, @Query("categoryId") cat?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t) || (cat && !uuidRe.test(cat))) throw new NotFoundException();
    return this.reports.salesByDesignColour(f, t, sel(b), !!r.auth.ch, cat);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/stock-by-category")
  stockByCategory(@Query("godownId") g?: string) {
    if (g && !uuidRe.test(g)) throw new NotFoundException();
    return this.reports.stockByCategory(today(), g);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/ledger-totals") ledgerTotals(@Req() r: AuthedRequest, @Query("book") b?: string) { return this.reports.ledgerTotals(sel(b), !!r.auth.ch); }
  @TenantResource() @Can("reports", "view") @Get("gst-payments") gstPayments() { return this.reports.gstPayments(); }
  @TenantResource() @Can("payments", "create") @Post("gst-payments") @HttpCode(201) addGstPayment(@Req() r: AuthedRequest, @Body() b: unknown) {
    return this.reports.addGstPayment(r.auth.teamId!, r.auth.userId, parse(z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), amount: z.number().positive().max(1_000_000_000), challan: z.string().trim().max(60).default(""), note: z.string().trim().max(200).default("") }), b));
  }
  @TenantResource() @Can("payments", "delete") @Delete("gst-payments/:id") removeGstPayment(@Param("id", ParseUUIDPipe) id: string) { return this.reports.removeGstPayment(id); }
  @TenantResource() @Can("reports", "view") @Get("reports/cash-flow")
  cashFlow(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t) || f > t) throw new NotFoundException();
    return this.reports.cashFlow(f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/trial-balance") trialBalance(@Req() r: AuthedRequest, @Query("book") b?: string) { return this.reports.trialBalance(sel(b), !!r.auth.ch); }
  @TenantResource() @Can("reports", "view") @Post("reports/gstr2b-match") @HttpCode(200) gstr2b(@Req() r: AuthedRequest, @Body() b: unknown) { const p = parse(Gstr2bMatchSchema, b); return this.reports.gstr2b(p.rows, p.from, p.to, sel(p.book), !!r.auth.ch); }
  @TenantResource() @Can("reports", "view") @Get("reports/ledger-group") ledgerGroup(@Req() r: AuthedRequest, @Query("group") g?: string, @Query("book") b?: string, @Query("asOf") asOf?: string) { if (asOf && !dateRe.test(asOf)) throw new NotFoundException(); return this.reports.ledgerGroup(g ?? "", sel(b), !!r.auth.ch, asOf || undefined); }

  @TenantResource() @Can("reports", "view") @Get("reports/stock") stock() { return this.reports.stockSummary(); }
}
