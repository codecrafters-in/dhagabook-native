import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { AdjustSchema, AlertSchema, BundleMoveSchema, BundleSchema, SetSchema, CustomBundleSchema, SetOverrideSchema, CountLineSchema, CountSchema, CountScanSchema, CountStartSchema, RollPatchSchema, RollSchema, StockSettingsSchema, TransferReceiveSchema, TransferSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { StockService } from "./stock.service";

const uuid = new ParseUUIDPipe();
const LevelQuery = z.object({ godownId: z.string().uuid().optional(), q: z.string().trim().max(60).optional(), cursor: z.string().max(500).optional(), limit: z.coerce.number().int().min(1).max(200).default(50) });

const OverviewQuery = z.object({ godownId: z.string().uuid().optional(), q: z.string().trim().max(60).optional(), categoryId: z.string().uuid().optional(), below: z.enum(["1", "0"]).optional(), slow: z.enum(["1", "0"]).optional(), offset: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(200).default(100) });
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional();
const TransferQuery = z.object({ status: z.enum(["transit", "received"]).optional(), from: z.string().uuid().optional(), to: z.string().uuid().optional(), fromDate: day, toDate: day, q: z.string().trim().max(30).optional() });
const RollQuery = z.object({ kind: z.enum(["roll", "cut"]).optional(), godownId: z.string().uuid().optional(), productId: z.string().uuid().optional(), free: z.enum(["1", "0"]).optional(), q: z.string().trim().max(60).optional() });

@Controller("teams/:tid")
@TeamScoped()
export class StockController {
  constructor(private readonly stock: StockService) {}

  @TenantResource() @Can("stock", "view") @Get("stock/levels") levels(@Query() q: unknown) { return this.stock.levels(parse(LevelQuery, q)); }
  @TenantResource() @Can("stock", "view") @Get("stock/summary") summary() { return this.stock.summary(); }
  @TenantResource() @Can("stock", "view") @Get("stock/docs") docs(@Query("cursor") c?: string) { return this.stock.docs(c); }
  @TenantResource() @Can("stock", "view") @Get("stock/docs/:docId") doc(@Param("docId", uuid) id: string) { return this.stock.doc(id); }
  @TenantResource() @Can("stock", "view") @Get("stock/product-moves/:pid") productMoves(@Param("pid", uuid) id: string, @Query("godownId") g?: string) { return this.stock.productMoves(id, g && /^[0-9a-f-]{36}$/i.test(g) ? g : undefined); }
  @TenantResource() @Can("stock", "view") @Get("stock/ledger/:vid") ledger(@Param("vid", uuid) id: string) { return this.stock.ledger(id); }

  @TenantResource() @Can("stock", "view") @Get("stock/overview") overview(@Query() q: unknown) { const f = parse(OverviewQuery, q); return this.stock.overview({ ...f, below: f.below === "1", slow: f.slow === "1" }); }
  @TenantResource() @Can("stock", "edit") @Put("stock/alerts/:vid") alert(@Param("vid", uuid) id: string, @Body() b: unknown) { return this.stock.setAlert(id, parse(AlertSchema, b).below); }
  @TenantResource() @Can("stock", "view") @Get("stock/variants") variants(@Query("q") q?: string, @Query("godownId") g?: string, @Query("variantId") v?: string) { const id = (x?: string) => (x && /^[0-9a-f-]{36}$/i.test(x) ? x : undefined); return this.stock.variants((q ?? "").slice(0, 60), id(g), id(v)); }
  @TenantResource() @Can("stock", "view") @Get("stock/transfers") transfers(@Query() q: unknown) { return this.stock.transfers(parse(TransferQuery, q)); }
  @TenantResource() @Can("stock", "view") @Get("stock/transfers/:docId") transferDetail(@Param("docId", uuid) id: string) { return this.stock.transferDetail(id); }
  @TenantResource() @Can("stock", "create") @Post("stock/transfers/:docId/receive") @HttpCode(200) receive(@Req() r: AuthedRequest, @Param("docId", uuid) id: string, @Body() b: unknown) {
    const lines = b && typeof b === "object" && "lines" in b ? parse(TransferReceiveSchema, b).lines : undefined;
    return this.stock.receiveTransfer(r.auth.userId, id, lines);
  }
  @TenantResource() @Can("stock", "edit") @Post("stock/transfers/:docId/cancel") @HttpCode(200) cancelTr(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { return this.stock.cancelTransfer(r.auth.userId, id); }
  @TenantResource() @Can("stock", "create") @Post("stock/transfers/:docId/reverse") @HttpCode(200) reverseTr(@Req() r: AuthedRequest, @Param("docId", uuid) id: string) { return this.stock.reverseTransfer(r.auth.userId, id); }
  @TenantResource() @Can("stock", "view") @Get("stock/counts") counts() { return this.stock.counts(); }
  @TenantResource() @Can("stock", "create") @Post("stock/counts") startCount(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.startCount(r.auth.userId, parse(CountStartSchema, b)); }
  @TenantResource() @Can("stock", "view") @Get("stock/counts/:cid") countOne(@Param("cid", uuid) id: string) { return this.stock.count_(id); }
  @TenantResource() @Can("stock", "create") @Put("stock/counts/:cid/line") countLine(@Param("cid", uuid) id: string, @Body() b: unknown) { const l = parse(CountLineSchema, b); return this.stock.countLine(id, l.variantId, l.counted); }
  @TenantResource() @Can("stock", "create") @Post("stock/counts/:cid/scan") @HttpCode(200) countScan(@Param("cid", uuid) id: string, @Body() b: unknown) { return this.stock.scanCount(id, parse(CountScanSchema, b).code); }
  @TenantResource() @Can("stock", "create") @Post("stock/counts/:cid/discard") @HttpCode(200) countDiscard(@Param("cid", uuid) id: string) { return this.stock.discardCount(id); }
  @TenantResource() @Can("stock", "create") @Post("stock/counts/:cid/refresh") @HttpCode(200) countRefresh(@Param("cid", uuid) id: string) { return this.stock.refreshCount(id); }
  @TenantResource() @Can("stock", "create") @Post("stock/counts/:cid/post") @HttpCode(200) postCount(@Req() r: AuthedRequest, @Param("cid", uuid) id: string) { return this.stock.postCount(r.auth.userId, id); }
  @TenantResource() @Can("stock", "view") @Get("rolls") rolls(@Query() q: unknown) { const f = parse(RollQuery, q); return this.stock.rolls({ ...f, free: f.free === "1" }); }
  @TenantResource() @Can("stock", "create") @Post("rolls") addRoll(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.addRoll(r.auth.userId, parse(RollSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Patch("rolls/:rid") rollStatus(@Param("rid", uuid) id: string, @Body() b: unknown) { const p = parse(RollPatchSchema, b); return this.stock.setRollStatus(id, p.status, p.promisedTo); }

  @TenantResource() @Can("stock", "create") @Post("stock/adjust") adjust(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.adjust(r.auth.userId, parse(AdjustSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("stock/transfer") transfer(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.transfer(r.auth.userId, parse(TransferSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("stock/count") count(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.count(r.auth.userId, parse(CountSchema, b)); }

  @TenantResource() @Can("settings", "view") @Get("stock/settings") async settings() { return { allowNegative: await this.stock.allowNegative() }; }
  @TenantResource() @Can("settings", "edit") @Put("stock/settings") putSettings(@Req() r: AuthedRequest, @Body() b: unknown) { return this.stock.setAllowNegative(r.auth.teamId!, r.auth.userId, parse(StockSettingsSchema, b).allowNegative); }

  @TenantResource() @Can("stock", "view") @Get("sets") sets() { return this.stock.sets(); }
  @TenantResource() @Can("stock", "create") @Post("sets") @HttpCode(201) createSet(@Body() b: unknown) { return this.stock.createSet(parse(SetSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Patch("sets/:setId") archiveSet(@Param("setId", uuid) id: string, @Body() b: unknown) {
    if (typeof (b as { archived?: unknown } | null)?.archived !== "boolean") throw new NotFoundException();
    return this.stock.archiveSet(id, (b as { archived: boolean }).archived);
  }
  @TenantResource() @Can("stock", "create") @Post("sets/:setId/custom") @HttpCode(201) customBundle(@Param("setId", uuid) id: string, @Body() b: unknown) { return this.stock.customBundle(id, parse(CustomBundleSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Post("sets/:setId/overrides") @HttpCode(201) addOverride(@Param("setId", uuid) id: string, @Body() b: unknown) { return this.stock.addOverride(id, parse(SetOverrideSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Delete("sets/:setId/overrides/:oid") removeOverride(@Param("setId", uuid) id: string, @Param("oid", uuid) oid: string) { return this.stock.removeOverride(id, oid); }
  @TenantResource() @Can("stock", "view") @Get("bundles") bundles() { return this.stock.bundles(); }
  @TenantResource() @Can("stock", "create") @Post("bundles") createBundle(@Body() b: unknown) { return this.stock.createBundle(parse(BundleSchema, b)); }
  @TenantResource() @Can("stock", "edit") @Patch("bundles/:bundleId") archive(@Param("bundleId", uuid) id: string, @Body() b: unknown) {
    const body = b as { archived?: unknown; price?: unknown } | null;
    if (body && "price" in body) {
      const v = body.price;
      if (v !== null && !(typeof v === "number" && v >= 0 && v <= 10_000_000)) throw new BadRequestException("Enter a price");
      return this.stock.setBundlePrice(id, v);
    }
    if (typeof body?.archived !== "boolean") throw new NotFoundException();
    return this.stock.archiveBundle(id, body.archived);
  }
  @TenantResource() @Can("stock", "edit") @Post("bundles/:bundleId/image") @HttpCode(201) bundleImage(@Param("bundleId", uuid) id: string, @Body() body: Buffer) { return this.stock.setBundleImage(id, body); }
  @TenantResource() @Can("stock", "create") @Post("bundles/:bundleId/make") @HttpCode(201) make(@Req() r: AuthedRequest, @Param("bundleId", uuid) id: string, @Body() b: unknown) { return this.stock.makeOrOpen("make", r.auth.userId, id, parse(BundleMoveSchema, b)); }
  @TenantResource() @Can("stock", "create") @Post("bundles/:bundleId/open") @HttpCode(201) open(@Req() r: AuthedRequest, @Param("bundleId", uuid) id: string, @Body() b: unknown) { return this.stock.makeOrOpen("open", r.auth.userId, id, parse(BundleMoveSchema, b)); }
}
