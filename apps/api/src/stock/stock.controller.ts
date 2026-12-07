import { Body, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { AdjustSchema, BundleMoveSchema, BundleSchema, CountSchema, StockSettingsSchema, TransferSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { StockService } from "./stock.service";

const uuid = new ParseUUIDPipe();
const LevelQuery = z.object({ godownId: z.string().uuid().optional(), q: z.string().trim().max(60).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });

@Controller("teams/:tid")
@TeamScoped()
export class StockController {
  constructor(private readonly stock: StockService) {}

  @TenantResource() @Can("stock", "view") @Get("stock/levels") levels(@Query() q: unknown) { return this.stock.levels(parse(LevelQuery, q)); }
  @TenantResource() @Can("stock", "view") @Get("stock/summary") summary() { return this.stock.summary(); }
  @TenantResource() @Can("stock", "view") @Get("stock/docs") docs(@Query("cursor") c?: string) { return this.stock.docs(c); }
  @TenantResource() @Can("stock", "view") @Get("stock/docs/:docId") doc(@Param("docId", uuid) id: string) { return this.stock.doc(id); }
  @TenantResource() @Can("stock", "view") @Get("stock/ledger/:vid") ledger(@Param("vid", uuid) id: string) { return this.stock.ledger(id); }

  @TenantResource() @Can("stock", "create") @Post("stock/adjust") adjust(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.adjust(r.auth.userId, parse(AdjustSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("stock/transfer") transfer(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.transfer(r.auth.userId, parse(TransferSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("stock/count") count(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.count(r.auth.userId, parse(CountSchema, b)); }

  @TenantResource() @Can("settings", "view") @Get("stock/settings") async settings() { return { allowNegative: await this.stock.allowNegative() }; }
  @TenantResource() @Can("settings", "edit") @Put("stock/settings") putSettings(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.setAllowNegative(r.auth.teamId!, r.auth.userId, parse(StockSettingsSchema, b).allowNegative); }

  @TenantResource() @Can("stock", "view") @Get("bundles") bundles() { return this.stock.bundles(); }
  @TenantResource() @Can("stock", "create") @Post("bundles") createBundle(@Body() b: unknown) { return this.stock.createBundle(parse(BundleSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Patch("bundles/:bundleId") archive(@Param("bundleId", uuid) id: string, @Body() b: unknown) {
    const a = (b as { archived?: unknown } | null)?.archived;
    if (typeof a !== "boolean") throw new NotFoundException();
    return this.stock.archiveBundle(id, a);
  }
  @TenantResource() @Can("stock", "create") @Post("bundles/:bundleId/make") @HttpCode(201) make(@Req() r: AuthedRequest, @Param("bundleId", uuid) id: string, @Body() b: unknown) { return this.stock.makeOrOpen("make", r.auth.userId, id, parse(BundleMoveSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("bundles/:bundleId/open") @HttpCode(201) open(@Req() r: AuthedRequest, @Param("bundleId", uuid) id: string, @Body() b: unknown) { return this.stock.makeOrOpen("open", r.auth.userId, id, parse(BundleMoveSchema, b)); }
}
