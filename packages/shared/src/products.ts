import { z } from "zod";

const uuid = z.string().uuid();
const money = z.number().min(0).max(10_000_000);

export const ProductCreateSchema = z.object({
  designNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(1000).optional(),
  categoryId: uuid.nullable().optional(),
  taxRateId: uuid.nullable().optional(),
  unitId: uuid.nullable().optional(),
  hsn: z.string().trim().regex(/^\d{0,8}$/, "HSN is up to 8 digits").optional(),
  mrp: money.optional(),
  cost: money.optional(),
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
  colourId: uuid.optional(),
  sizeId: uuid.optional(),
  archived: z.enum(["0", "1"]).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const ImportRowSchema = z.object({
  designNo: z.string().trim().min(1).max(40),
  name: z.string().trim().min(1).max(120),
  category: z.string().trim().max(60).optional(),
  hsn: z.string().trim().regex(/^\d{0,8}$/, "HSN is up to 8 digits").optional(),
  tax: z.string().trim().max(60).optional(),
  unit: z.string().trim().max(60).optional(),
  mrp: z.coerce.number().min(0).max(10_000_000).optional(),
  cost: z.coerce.number().min(0).max(10_000_000).optional(),
  sizes: z.string().trim().max(400).optional(),
  colours: z.string().trim().max(400).optional(),
});
export const ImportSchema = z.object({ rows: z.array(z.unknown()).min(1).max(500) });
export type ImportRow = z.infer<typeof ImportRowSchema>;
export interface ImportResult { created: number; updated: number; variants: number; errors: { row: number; message: string }[] }

export const PricelistSchema = z.object({ name: z.string().trim().min(1).max(60), priceCode: z.string().trim().max(20).optional(), archived: z.boolean().optional() });
export const PricelistItemsSchema = z.object({ items: z.array(z.object({ productId: uuid, price: money })).max(500) });

export interface ProductListItem { id: string; designNo: string; name: string; categoryId: string | null; mrp: number; archived: boolean; variantCount: number; imageId: string | null; imageUrl: string | null; thumbUrl: string | null; lqip: string | null }
export interface ProductPage { items: ProductListItem[]; nextCursor: string | null }
export interface VariantInfo { id: string; sku: string; ean13: string; sizeId: string; size: string; colourId: string | null; colour: string | null; mrp: number | null; archived: boolean }
export interface ImageInfo { id: string; url: string; thumbUrl: string; lqip: string; width: number; height: number }
export interface ProductDetail { id: string; designNo: string; name: string; description: string; categoryId: string | null; taxRateId: string | null; unitId: string | null; hsn: string; mrp: number; cost: number; archived: boolean; variants: VariantInfo[]; images: ImageInfo[] }
