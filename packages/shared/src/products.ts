import { z } from "zod";
import { qtyNum } from "./qty";

const uuid = z.string().uuid();
const money = z.number().min(0).max(10_000_000);

export const ProductExtraFieldSchema = z.object({ name: z.string().trim().min(1).max(40), value: z.string().trim().max(200) });
export const PHOTO_SLOTS = ["front", "back", "draped", "label"] as const;
export type PhotoSlot = (typeof PHOTO_SLOTS)[number];

export const ProductCreateSchema = z.object({
  designNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  categoryId: uuid.nullable().optional(),
  taxRateId: uuid.nullable().optional(),
  unitId: uuid.nullable().optional(),
  hsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, "HSN code must be 4, 6 or 8 digits (for example 5208 or 6204)").optional(),
  /** Retail price (kept under the old column name `mrp`) and purchase cost. */
  mrp: money.optional(),
  cost: money.optional(),
  priceWholesale: money.optional(),
  priceLowest: money.optional(),
  /** "1 thaan = 90 m": name and how many main units it holds. */
  biggerUnitName: z.string().trim().max(30).optional(),
  biggerUnitQty: z.number().min(0).max(1_000_000).optional(),
  vendorId: uuid.nullable().optional(),
  /** A service or charge (freight, packing, stitching): billed like an item, but there is no stock to count or run out. */
  isService: z.boolean().optional(),
  /** Count this product's stock. Off: it is sold without looking at how much is left. */
  trackStock: z.boolean().optional(),
  /** What a 0% product is for GST returns: taxable (default), nil rated, exempt or outside GST. */
  taxKind: z.enum(["taxable", "nil", "exempt", "non_gst"]).optional(),
  /** Price slab: above this net unit price (after discount) the higher GST rate applies. */
  slabLimit: z.number().min(0).max(100_000_000).nullable().optional(), slabPct: z.number().min(0).max(100).nullable().optional(),
  alertBelow: qtyNum(0).optional(),
  reorderTo: qtyNum(0).optional(),
  extra: z.array(ProductExtraFieldSchema).max(30).optional(),
  /** The size x colour matrix to create. No colours means one variant per size. */
  sizeIds: z.array(uuid).min(1).max(40),
  colourIds: z.array(uuid).max(40).default([]),
});
export const ProductPatchSchema = ProductCreateSchema.omit({ sizeIds: true, colourIds: true }).partial().extend({ archived: z.boolean().optional() });
export const VariantCreateSchema = z.object({ sizeId: uuid, colourId: uuid.nullable().optional(), sku: z.string().trim().min(1).max(60).optional(), mrp: money.nullable().optional() });
export const VariantPatchSchema = z.object({ sku: z.string().trim().min(1).max(60).optional(), mrp: money.nullable().optional(), archived: z.boolean().optional() });

export const ProductListQuerySchema = z.object({
  q: z.string().trim().max(60).optional(),
  categoryId: uuid.optional(),
  /** One id or a comma list. */
  colourId: z.string().regex(/^[0-9a-f-]{36}(,[0-9a-f-]{36})*$/i).optional(),
  sizeId: z.string().regex(/^[0-9a-f-]{36}(,[0-9a-f-]{36})*$/i).optional(),
  vendorId: uuid.optional(),
  stock: z.enum(["low", "in", "out"]).optional(),
  taxRateId: uuid.optional(),
  /** Selling price (MRP) range. */
  minPrice: z.coerce.number().min(0).optional(),
  maxPrice: z.coerce.number().min(0).optional(),
  sort: z.enum(["newest", "name", "code", "stock"]).default("newest"),
  archived: z.enum(["0", "1", "only"]).optional(),
  cursor: z.string().max(200).optional(),
  /** Page number, instead of a cursor. */
  page: z.coerce.number().int().min(1).max(100000).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const ImportRowSchema = z.object({
  designNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).optional(),
  hsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, "HSN code must be 4, 6 or 8 digits (for example 5208 or 6204)").optional(),
  tax: z.string().trim().max(60).optional(),
  unit: z.string().trim().max(60).optional(),
  mrp: z.coerce.number().min(0).max(10_000_000).optional(),
  cost: z.coerce.number().min(0).max(10_000_000).optional(),
  wholesale: z.coerce.number().min(0).max(10_000_000).optional(),
  lowest: z.coerce.number().min(0).max(10_000_000).optional(),
  sizes: z.string().trim().max(400).optional(),
  colours: z.string().trim().max(400).optional(),
});
export const ImportSchema = z.object({ rows: z.array(z.unknown()).min(1).max(500) });
export type ImportRow = z.infer<typeof ImportRowSchema>;
export interface ImportResult { created: number; updated: number; variants: number; errors: { row: number; message: string }[]; /** Categories, sizes, colours, units and tax rates the file named that did not exist yet and were added. */ madeMasters?: string[] }

export const MatrixAddSchema = z.object({
  colourIds: z.array(uuid).max(40).default([]),
  sizeIds: z.array(uuid).max(40).default([]),
  /** Short code used in the SKU of a single new colour, e.g. "TL" gives CP1042-44INCH-TL. */
  colourCode: z.string().trim().max(10).optional(),
}).refine((b) => b.colourIds.length + b.sizeIds.length > 0, "Pick a colour or a width");

export const CategoryCreateSchema = z.object({
  name: z.string().trim().min(1).max(60),
  parentId: uuid.nullable().optional(),
  defaultTaxRateId: uuid.nullable().optional(),
  defaultHsn: z.string().trim().regex(/^(\d{4}|\d{6}|\d{8})?$/, "HSN code must be 4, 6 or 8 digits (for example 5208 or 6204)").optional(),
  showOnline: z.boolean().optional(),
});
export const CategoryPatchSchema = CategoryCreateSchema.partial().extend({ archived: z.boolean().optional() });
export interface CategoryRow { id: string; name: string; parentId: string | null; defaultTaxRateId: string | null; defaultHsn: string; showOnline: boolean; products: number; archived: boolean }

export const OptionGroupSchema = z.object({ name: z.string().trim().min(1).max(40), hint: z.string().trim().max(80).optional(), archived: z.boolean().optional() });
export const OptionValueSchema = z.object({ name: z.string().trim().min(1).max(40) });
export interface OptionGroup { id: string; name: string; hint: string; values: { id: string; name: string }[] }

export const PricelistSchema = z.object({ name: z.string().trim().min(1).max(60), priceCode: z.string().trim().max(20).optional(), archived: z.boolean().optional() });
export const PricelistItemsSchema = z.object({ items: z.array(z.object({ productId: uuid, price: money })).max(500) });

export interface ProductListItem { id: string; designNo: string; name: string; categoryId: string | null; categoryName: string | null; mrp: number; priceWholesale: number; unitName: string | null; unitCode: string | null; stock: number; colourCount: number; widthCount: number; lowColour: string | null; lowCount: number; archived: boolean; /** Its stock is counted (never for a service). */ trackStock: boolean; variantCount: number; imageId: string | null; imageUrl: string | null; thumbUrl: string | null; lqip: string | null }
export interface ProductPage { items: ProductListItem[]; nextCursor: string | null; /** Active designs in the team, ignoring filters. */ total: number; /** How many match the filters, on all pages together. */ found: number }
export interface VariantInfo { id: string; sku: string; ean13: string; sizeId: string; size: string; colourId: string | null; colour: string | null; colourHex: string | null; mrp: number | null; stock: number; archived: boolean }
export interface ImageInfo { slot: PhotoSlot | ""; colourId: string | null; id: string; url: string; thumbUrl: string; lqip: string; width: number; height: number }
export interface ProductDetail { id: string; designNo: string; name: string; description: string; categoryId: string | null; taxRateId: string | null; unitId: string | null; hsn: string; mrp: number; cost: number; archived: boolean;
  categoryName: string | null; unitName: string | null; unitCode: string | null; taxRate: number | null;
  biggerUnitName: string; biggerUnitQty: number; vendorId: string | null; vendorName: string | null; isService: boolean; trackStock: boolean; slabLimit: number | null; slabPct: number | null; taxKind: "taxable" | "nil" | "exempt" | "non_gst";
  priceWholesale: number; priceLowest: number; alertBelow: number; reorderTo: number; extra: { name: string; value: string }[];
  stock: number; godowns: string[]; variants: VariantInfo[]; images: ImageInfo[] }
