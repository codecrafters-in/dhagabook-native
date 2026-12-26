import { bundledQty, bundlePart, roundQty, type BundleInfo, type DocBundle, type ProductDetail, type SalesItem } from "@dhagabook/shared";

/** What was chosen in "Add from bundle": the goods to put on the document, and the bundles that hold them. */
export interface AddedBundles { items: { item: SalesItem; qty: number }[]; bundles: DocBundle[] }

/** The goods of each picked bundle. A bundle goes on the document whole or not at all, so a part that is not for sale stops it. */
export function expandBundles(picked: { b: BundleInfo; n: number }[], src: Map<string, { p: Pick<ProductDetail, "variants">; items: SalesItem[] }>): AddedBundles {
  const items: AddedBundles["items"] = [], bundles: DocBundle[] = [];
  for (const { b, n } of picked) {
    const parts = b.items.map((it) => {
      const s = src.get(it.productId), v = s?.p.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null)), item = v && s!.items.find((x) => x.variantId === v.id);
      if (!item) throw new Error(`${bundlePart(b, it)} of ${b.name} is not for sale any more. Change the bundle under Sets and bundles.`);
      return { item, qty: it.qty };
    });
    items.push(...parts.map((x) => ({ item: x.item, qty: roundQty(x.qty * n) })));
    bundles.push({ id: b.id, name: b.name, count: n, items: parts.map((x) => ({ variantId: x.item.variantId, qty: x.qty })) });
  }
  return { items, bundles };
}

/** The same bundle again raises its count, unless the bundle itself was changed in between. */
export function mergeBundles(have: DocBundle[], add: DocBundle[]): DocBundle[] {
  const same = (a: DocBundle, b: DocBundle) => a.id === b.id && JSON.stringify(a.items) === JSON.stringify(b.items);
  return add.reduce((a, m) => (a.some((x) => same(x, m)) ? a.map((x) => (same(x, m) ? { ...x, count: x.count + m.count } : x)) : [...a, m]), have);
}

/** Lines after the count of one bundle changes: its sizes move along, loose pieces of the same sizes stay. */
export function moveBundle<L extends { variantId: string; qty: number }>(lines: L[], b: DocBundle, count: number): L[] {
  const one = bundledQty([{ ...b, count: 1 }]), by = count - b.count;
  return lines.map((l) => (one.has(l.variantId) ? { ...l, qty: roundQty(l.qty + one.get(l.variantId)! * by) } : l)).filter((l) => !one.has(l.variantId) || l.qty > 0);
}

export interface BundleRow<L> { b: DocBundle; /** Its goods, each with the quantity inside these bundles. */ parts: L[]; /** Pieces in one bundle. */ per: number }
/** The rows of a bill: every bundle once, then only the goods that are not inside a bundle. `inside` is how much of that item the bundles hold. */
export function billRows<L extends { variantId: string; qty: number }>(lines: L[], bundles: DocBundle[]): { packs: BundleRow<L>[]; loose: { line: L; inside: number }[] } {
  const packed = bundledQty(bundles);
  return {
    packs: bundles.map((b) => {
      const one = bundledQty([{ ...b, count: 1 }]);
      return { b, per: roundQty([...one.values()].reduce((a, x) => a + x, 0)), parts: lines.filter((l) => one.has(l.variantId)).map((l) => ({ ...l, qty: roundQty(one.get(l.variantId)! * b.count) })) };
    }),
    loose: lines.map((l) => ({ line: l, inside: packed.get(l.variantId) ?? 0 })).filter((x) => !x.inside || x.line.qty > x.inside).map((x) => ({ line: { ...x.line, qty: roundQty(x.line.qty - x.inside) }, inside: x.inside })),
  };
}
/** The value all of them share, or null when they differ. */
export const shared = <L,>(list: L[], f: (l: L) => number): number | null => (new Set(list.map(f)).size === 1 ? f(list[0]!) : null);
