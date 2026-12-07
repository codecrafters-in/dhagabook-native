import { Controller, Get, NotFoundException, Query, Req } from "@nestjs/common";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { type BookSel, ReportsService } from "./reports.service";

const dateRe = /^\d{4}-\d{2}-\d{2}$/;
const today = () => new Date().toISOString().slice(0, 10);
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
    if (dim !== "design" && dim !== "colour" && dim !== "size" && dim !== "customer") throw new NotFoundException();
    const t = to ?? today(), f = from ?? `${t.slice(0, 7)}-01`;
    if (!dateRe.test(f) || !dateRe.test(t)) throw new NotFoundException();
    return this.reports.salesBy(dim, f, t, sel(b), !!r.auth.ch);
  }

  @TenantResource() @Can("reports", "view") @Get("reports/stock") stock() { return this.reports.stockSummary(); }
}
