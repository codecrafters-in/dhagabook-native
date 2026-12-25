import type { ProductDetail } from "@dhagabook/shared";
import { designNoFrom } from "./forms";

/** The same list options as the web Products page. */
export const SORTS = [["newest", "Newest"], ["name", "Name"], ["code", "Code"], ["stock", "Most stock"]] as const;
export const STOCKS = [["", "All stock"], ["low", "Low stock"], ["in", "In stock"], ["out", "Out of stock"]] as const;
export const PRICES = [
  ["", "Any price", {}], ["u500", "Under ₹500", { maxPrice: "499.99" }], ["500", "₹500 to ₹1,000", { minPrice: "500", maxPrice: "1000" }],
  ["1000", "₹1,000 to ₹2,000", { minPrice: "1000.01", maxPrice: "2000" }], ["2000", "Above ₹2,000", { minPrice: "2000.01" }],
] as const;
export const TAX_KINDS = [["taxable", "Taxable (normal)"], ["nil", "Nil rated (0%)"], ["exempt", "Exempt"], ["non_gst", "Not under GST"]] as const;
export const SLOTS = [["front", "Front"], ["back", "Back"], ["draped", "Draped"], ["label", "Label"]] as const;

export interface ProductFilter { q: string; categoryId: string; price: string; stock: string; sort: string; drafts: boolean }
export const noFilter: ProductFilter = { q: "", categoryId: "", price: "", stock: "", sort: "newest", drafts: false };

/** Count of filters that are not at their default (shown on the Filters button). */
export const activeFilters = (f: ProductFilter): number => [f.categoryId, f.price, f.stock].filter(Boolean).length + (f.sort !== "newest" ? 1 : 0);

/** The stock chips above the list; Drafts is the last one. */
export const CHIPS = [["", "All"], ["in", "In stock"], ["low", "Low stock"], ["out", "Out of stock"], ["d", "Drafts"]] as const;
/** What a product's stock says: nothing left, some colour below its alert, or fine. */
export const stockState = (i: { stock: number; lowCount: number }): "out" | "low" | "ok" => (i.stock <= 0 ? "out" : i.lowCount ? "low" : "ok");

/** Query string pieces for GET /products, the same names the web list sends. */
export function productQuery(f: ProductFilter, cursor?: string): Record<string, string | number | undefined> {
  const price = PRICES.find(([id]) => id === f.price)?.[2] ?? {};
  return { q: f.q || undefined, categoryId: f.categoryId || undefined, ...price, stock: f.stock || undefined, sort: f.sort === "newest" ? undefined : f.sort, archived: f.drafts ? "only" : undefined, cursor, limit: 50 };
}

export interface ProductForm {
  name: string; designNo: string; categoryId: string; unitId: string; bigger: string; hsn: string; taxRateId: string; vendorId: string; isService: boolean;
  taxKind: "taxable" | "nil" | "exempt" | "non_gst"; slabLimit: string; slabPct: string; wholesale: string; retail: string; cost: string; lowest: string;
  alertBelow: string; reorderTo: string; description: string; extra: { name: string; value: string }[];
}
export const blankProduct: ProductForm = { name: "", designNo: "", categoryId: "", unitId: "", bigger: "", hsn: "", taxRateId: "", vendorId: "", isService: false, taxKind: "taxable", slabLimit: "", slabPct: "", wholesale: "", retail: "", cost: "", lowest: "", alertBelow: "", reorderTo: "", description: "", extra: [] };

const numText = (n: number | null | undefined) => (n ? String(n) : "");
export function formFromProduct(p: ProductDetail): ProductForm {
  return {
    name: p.name, designNo: p.designNo, categoryId: p.categoryId ?? "", unitId: p.unitId ?? "", hsn: p.hsn, taxRateId: p.taxRateId ?? "", vendorId: p.vendorId ?? "", isService: p.isService, taxKind: p.taxKind ?? "taxable",
    slabLimit: numText(p.slabLimit), slabPct: numText(p.slabPct), bigger: p.biggerUnitName ? `1 ${p.biggerUnitName} = ${p.biggerUnitQty} ${p.unitCode ?? p.unitName ?? ""}`.trim() : "",
    wholesale: numText(p.priceWholesale), retail: numText(p.mrp), cost: numText(p.cost), lowest: numText(p.priceLowest), alertBelow: numText(p.alertBelow), reorderTo: numText(p.reorderTo), description: p.description ?? "", extra: p.extra ?? [],
  };
}

/** "1 thaan = 90 m" -> { name: "thaan", qty: 90 }. Empty means no bigger unit; undefined means unreadable. */
export function parseBigger(v: string): { name: string; qty: number } | null | undefined {
  if (!v.trim()) return null;
  const m = /^\s*1\s+([^=]+?)\s*=\s*([\d.]+)\s*[A-Za-z]*\s*$/.exec(v);
  return m ? { name: m[1]!.trim(), qty: Number(m[2]) } : undefined;
}

const n = (v: string) => Number(v.replace(/[,\s₹]/g, "")) || 0;
/** The body POST/PATCH /products takes, exactly as the web form builds it. Throws a plain message for a bad bigger unit. */
export function productBody(f: ProductForm): Record<string, unknown> {
  const big = parseBigger(f.bigger);
  if (big === undefined) throw new Error("Write the bigger unit like: 1 thaan = 90 m");
  return {
    name: f.name.trim(), designNo: f.designNo.trim() || designNoFrom(f.name) || "ITEM", categoryId: f.categoryId || null, unitId: f.unitId || null, taxRateId: f.taxRateId || null, hsn: f.hsn, vendorId: f.vendorId || null,
    description: f.description, isService: f.isService, taxKind: f.taxKind, slabLimit: f.slabLimit ? n(f.slabLimit) : null, slabPct: f.slabLimit && f.slabPct ? n(f.slabPct) : null,
    priceWholesale: n(f.wholesale), mrp: n(f.retail), cost: n(f.cost), priceLowest: n(f.lowest), biggerUnitName: big?.name ?? "", biggerUnitQty: big?.qty ?? 0,
    alertBelow: n(f.alertBelow), reorderTo: n(f.reorderTo), extra: f.extra.filter((e) => e.name.trim()),
  };
}

/** How many variants picking these widths and colours makes (at least one colour slot). */
export const variantCount = (sizes: number, colours: number): number => sizes * Math.max(1, colours);

/** Which colours and widths a product has, for the stock grid. */
export function matrixOf(p: Pick<ProductDetail, "variants">) {
  const vs = p.variants.filter((v) => !v.archived);
  const widths = [...new Map(vs.map((v) => [v.sizeId, v.size])).entries()].map(([id, name]) => ({ id, name }));
  const colours = [...new Map(vs.map((v) => [v.colourId ?? "", { name: v.colour ?? "No colour", hex: v.colourHex }])).entries()].map(([id, c]) => ({ id, ...c }));
  return { vs, widths, colours };
}
