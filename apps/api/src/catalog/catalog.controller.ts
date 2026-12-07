import { Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req } from "@nestjs/common";
import { ImportSchema, PricelistItemsSchema, PricelistSchema, ProductCreateSchema, ProductListQuerySchema, ProductPatchSchema, VariantCreateSchema, VariantPatchSchema } from "@dhagabook/shared";
import { TeamScoped, type AuthedRequest } from "../auth/auth.guard";
import { Can } from "../common/permissions";
import { TenantResource } from "../common/tenant-resource";
import { parse } from "../common/zod";
import { PricelistsService } from "./pricelists.service";
import { ProductsService } from "./products.service";

const uuid = new ParseUUIDPipe();

/** Products, variants, photos, import, labels and price lists. All under /teams/:tid, active team only. */
@Controller("teams/:tid")
@TeamScoped()
export class CatalogController {
  constructor(private readonly products: ProductsService, private readonly lists: PricelistsService) {}

  @TenantResource() @Can("products", "view") @Get("products")
  list(@Query() q: unknown) { return this.products.list(parse(ProductListQuerySchema, q)); }

  @TenantResource() @Can("products", "create") @Post("products")
  create(@Req() r: AuthedRequest, @Body() b: unknown) { return this.products.create(r.auth.teamId!, parse(ProductCreateSchema, b)); }

  @TenantResource() @Can("products", "create") @Post("products/import") @HttpCode(200)
  import(@Req() r: AuthedRequest, @Body() b: unknown, @Query("offset") offset?: string) {
    return this.products.importRows(r.auth.teamId!, parse(ImportSchema, b).rows, Math.max(0, Number(offset) || 0));
  }

  @TenantResource() @Can("products", "view") @Get("products/:pid")
  get(@Param("pid", uuid) id: string) { return this.products.get(id); }

  @TenantResource() @Can("products", "edit") @Patch("products/:pid")
  update(@Param("pid", uuid) id: string, @Body() b: unknown) { return this.products.update(id, parse(ProductPatchSchema, b)); }

  @TenantResource() @Can("products", "delete") @Delete("products/:pid") @HttpCode(204)
  async remove(@Param("pid", uuid) id: string) { await this.products.remove(id); }

  @TenantResource() @Can("products", "create") @Post("products/:pid/variants")
  addVariant(@Req() r: AuthedRequest, @Param("pid", uuid) id: string, @Body() b: unknown) { return this.products.addVariant(r.auth.teamId!, id, parse(VariantCreateSchema, b)); }

  @TenantResource() @Can("products", "edit") @Patch("variants/:vid") @HttpCode(204)
  async updateVariant(@Param("vid", uuid) id: string, @Body() b: unknown) { await this.products.updateVariant(id, parse(VariantPatchSchema, b)); }

  @TenantResource() @Can("products", "delete") @Delete("variants/:vid") @HttpCode(204)
  async removeVariant(@Param("vid", uuid) id: string) { await this.products.removeVariant(id); }

  @TenantResource() @Can("products", "edit") @Post("products/:pid/images")
  addImage(@Req() r: AuthedRequest, @Param("pid", uuid) id: string, @Body() body: Buffer) { return this.products.addImage(r.auth.teamId!, id, body); }

  @TenantResource() @Can("products", "edit") @Delete("images/:imageId") @HttpCode(204)
  async removeImage(@Param("imageId", uuid) id: string) { await this.products.removeImage(id); }

  @TenantResource() @Can("products", "view") @Get("labels")
  labels(@Query("variantIds") ids?: string, @Query("pricelistId") pricelistId?: string) {
    const list = (ids ?? "").split(",").filter(Boolean).slice(0, 500);
    if (list.some((x) => !/^[0-9a-f-]{36}$/i.test(x)) || (pricelistId && !/^[0-9a-f-]{36}$/i.test(pricelistId))) throw new NotFoundException();
    return this.products.labels(list, pricelistId);
  }

  @TenantResource() @Can("products", "view") @Get("pricelists")
  pricelists(@Query("archived") a?: string) { return this.lists.list(a === "1"); }
  @TenantResource() @Can("products", "create") @Post("pricelists")
  createPricelist(@Req() r: AuthedRequest, @Body() b: unknown) { return this.lists.create(r.auth.teamId!, parse(PricelistSchema, b)); }
  @TenantResource() @Can("products", "edit") @Patch("pricelists/:plid")
  updatePricelist(@Param("plid", uuid) id: string, @Body() b: unknown) { return this.lists.update(id, parse(PricelistSchema.partial(), b)); }
  @TenantResource() @Can("products", "delete") @Delete("pricelists/:plid") @HttpCode(204)
  async removePricelist(@Param("plid", uuid) id: string) { await this.lists.remove(id); }
  @TenantResource() @Can("products", "view") @Get("pricelists/:plid/items")
  pricelistItems(@Param("plid", uuid) id: string) { return this.lists.items(id); }
  @TenantResource() @Can("products", "edit") @Put("pricelists/:plid/items")
  setPricelistItems(@Req() r: AuthedRequest, @Param("plid", uuid) id: string, @Body() b: unknown) { return this.lists.setItems(r.auth.teamId!, id, parse(PricelistItemsSchema, b).items); }
}
