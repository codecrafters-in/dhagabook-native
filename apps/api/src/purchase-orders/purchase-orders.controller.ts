import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put, Query, Req } from "@nestjs/common";
import { PoCancelSchema, PoConvertSchema, PoReceiveSchema, PurchaseOrderSchema } from "@dhagabook/shared";
import { z } from "zod";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import type { Ctx } from "../sales/sales.service";
import { PurchaseOrdersService } from "./purchase-orders.service";

const uuid = new ParseUUIDPipe();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const ListQuery = z.object({ status: z.enum(["draft", "sent", "part_received", "received", "cancelled"]).optional(), partyId: z.string().max(2000).refine((v) => { const p = v.split(","); return p.length <= 50 && p.every((x) => z.string().uuid().safeParse(x).success); }, "Not a valid list of ids").optional(), q: z.string().trim().max(60).optional(), archived: z.literal("0").optional(), from: day.optional(), to: day.optional(), cursor: z.string().max(500).optional(), page: z.coerce.number().int().min(1).max(100000).optional(), sort: z.enum(["new", "old", "high", "due"]).optional(), limit: z.coerce.number().int().min(1).max(100).default(30) });
const key = (k?: string) => (k && /^[\w-]{8,100}$/.test(k) ? k : undefined);
const ctx = (r: AuthedRequest): Ctx => ({ userId: r.auth.userId, teamId: r.auth.teamId!, ch: !!r.auth.ch, chManager: !!r.auth.chManager });

@Controller("teams/:tid")
@TeamScoped()
export class PurchaseOrdersController {
  constructor(private readonly orders: PurchaseOrdersService) {}

  @TenantResource() @Can("purchase", "view") @Get("purchase/orders") list(@Query() q: unknown) { return this.orders.list(parse(ListQuery, q)); }
  @TenantResource() @Can("purchase", "view") @Get("purchase/orders/:poId") get(@Param("poId", uuid) id: string) { return this.orders.get(id); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/orders") create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.orders.create(ctx(r), parse(PurchaseOrderSchema, b)); }
  @TenantResource() @Can("purchase", "edit") @Put("purchase/orders/:poId") update(@Req() r: AuthedRequest, @Param("poId", uuid) id: string, @Body() b: unknown) { return this.orders.update(ctx(r), id, parse(PurchaseOrderSchema, b)); }
  @TenantResource() @Can("purchase", "edit") @Post("purchase/orders/:poId/receive") @HttpCode(201) receive(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("poId", uuid) id: string, @Body() b: unknown) { return this.orders.receive(ctx(r), id, key(k), parse(PoReceiveSchema, b)); }
  @TenantResource() @Can("purchase", "create") @Post("purchase/orders/:poId/bill") @HttpCode(201) convert(@Req() r: AuthedRequest, @Headers("idempotency-key") k: string | undefined, @Param("poId", uuid) id: string, @Body() b: unknown) { return this.orders.convert(ctx(r), id, key(k), parse(PoConvertSchema, b)); }
  @TenantResource() @Can("purchase", "delete") @Get("purchase/orders/:poId/delete-check") deleteCheck(@Param("poId", uuid) id: string) { return this.orders.deleteCheck(id); }
  @TenantResource() @Can("purchase", "delete") @Delete("purchase/orders/:poId") @HttpCode(200) removeDraft(@Req() r: AuthedRequest, @Param("poId", uuid) id: string) { return this.orders.removeDraft(ctx(r), id); }
  @TenantResource() @Can("purchase", "delete") @Post("purchase/orders/:poId/cancel") @HttpCode(200) cancel(@Req() r: AuthedRequest, @Param("poId", uuid) id: string, @Body() b: unknown) { return this.orders.cancel(ctx(r), id, parse(PoCancelSchema, b).reason); }
}
