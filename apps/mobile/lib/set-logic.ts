import type { BundleInfo, ProductDetail } from "@dhagabook/shared";

export type SetRule = "per_colour" | "per_size" | "none";
export const SET_RULES: { value: SetRule; label: string }[] = [{ value: "per_colour", label: "One colour, all sizes" }, { value: "per_size", label: "One size, all colours" }, { value: "none", label: "No bundle" }];

/** What was typed as a whole number of at least one. */
export const whole = (s: string): number => Math.max(1, Math.floor(Number(s)) || 1);

export interface SetPiece { key: number; custom: boolean; prod: ProductDetail | null; text: string; qty: string; price: string }
/** Pieces that are filled in: a chosen design, or a custom name. */
export const filledPieces = (rows: SetPiece[]): SetPiece[] => rows.filter((r) => (r.custom ? r.text.trim() : r.prod));

/** Price of one set, how many bundles will be made and the pieces in each (custom pieces have no stock and are not counted), as on the web. */
export function setSummary(rows: SetPiece[], rule: SetRule, each: string, sizes: number, colours: number): { price: number; bundles: number; per: number } {
  const used = filledPieces(rows), nC = Math.max(1, colours);
  const perSet = used.filter((r) => !r.custom).reduce((a, r) => a + whole(r.qty), 0);
  const price = Math.round(used.reduce((a, r) => a + (Number(r.price) || 0) * whole(r.qty), 0) * 100) / 100;
  return { price, bundles: rule === "per_colour" ? nC : rule === "per_size" ? sizes : 0, per: rule === "per_colour" ? sizes * perSet * whole(each) : rule === "per_size" ? nC * perSet * whole(each) : 0 };
}

export function setProblem(name: string, rows: SetPiece[], sizes: string[]): string | null {
  if (!name.trim()) return "Enter the set name.";
  if (!sizes.length) return "Pick at least one size (or width) for the set.";
  if (!filledPieces(rows).some((r) => !r.custom)) return "Add at least one design as a piece. A custom piece alone has no stock.";
  return null;
}

/** True when the design lacks a colour and size that the set needs. */
export function needsMatrix(p: Pick<ProductDetail, "variants">, colourIds: string[], sizeIds: string[]): boolean {
  const have = new Set(p.variants.filter((v) => !v.archived).map((v) => `${v.colourId ?? ""}|${v.sizeId}`));
  return sizeIds.some((z) => (colourIds.length ? colourIds : [""]).some((c) => !have.has(`${c}|${z}`)));
}

/** What the pieces of a bundle add up to (custom pieces included). */
export const piecesPrice = (b: BundleInfo): number => Math.round((b.items.reduce((a, i) => a + i.price * i.qty, 0) + (b.extra ?? []).reduce((a, x) => a + x.price * x.qty, 0)) * 100) / 100;
/** What one bundle costs: the price typed on it, or its pieces. */
export const bundlePrice = (b: BundleInfo): number => b.price ?? piecesPrice(b);
export const bundleContents = (b: BundleInfo): string => { const cols = [...new Set(b.items.map((i) => i.colour).filter(Boolean))], sz = [...new Set(b.items.map((i) => i.size))]; return `${cols.join(", ")}${cols.length ? " · " : ""}${sz.join(", ")} · ${b.items.reduce((a, i) => a + i.qty, 0)} pcs`; };
