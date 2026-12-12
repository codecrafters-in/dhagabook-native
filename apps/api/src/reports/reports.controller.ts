import { Controller, Get, NotFoundException, Query, Req } from "@nestjs/common";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { type BookSel, ReportsService } from "./reports.service";
import { istToday } from "../today";

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const today = () => istToday();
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
    if (!dateRe.test(f) || !dateRe.test(t)) throw new NotFoundException();
    return this.reports.salesBy(dim, f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/purchase-by-vendor")
  purchaseByVendor(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t)) throw new NotFoundException();
    return this.reports.purchaseByVendor(f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/register")
  register(@Req() r: AuthedRequest, @Query("side") side?: string, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    if (side !== "sales" && side !== "purchase") throw new NotFoundException();
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t)) throw new NotFoundException();
    return this.reports.register(side, f, t, sel(b === undefined ? "gst" : b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/profit-loss")
  profitLoss(@Req() r: AuthedRequest, @Query("from") from?: string, @Query("to") to?: string, @Query("book") b?: string) {
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t)) throw new NotFoundException();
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
  @TenantResource() @Can("reports", "view") @Get("reports/ledger-group") ledgerGroup(@Req() r: AuthedRequest, @Query("group") g?: string, @Query("book") b?: string) { return this.reports.ledgerGroup(g ?? "", sel(b), !!r.auth.ch); }

  @TenantResource() @Can("reports", "view") @Get("reports/stock") stock() { return this.reports.stockSummary(); }
}
