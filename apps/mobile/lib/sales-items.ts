import type { SalesItem } from "@dhagabook/shared";

export interface ItemGroup { key: string; name: string; designNo: string; items: SalesItem[]; minRate: number; maxRate: number }

/** The API lists every colour and size as its own row; the bill picker shows one row per product, with its variants inside. */
export function groupItems(items: SalesItem[]): ItemGroup[] {
  const by = new Map<string, ItemGroup>();
  for (const i of items) {
    const key = `${i.name}|${i.designNo}`;
    const g = by.get(key) ?? { key, name: i.name, designNo: i.designNo, items: [], minRate: i.rate, maxRate: i.rate };
    g.items.push(i);
    g.minRate = Math.min(g.minRate, i.rate);
    g.maxRate = Math.max(g.maxRate, i.rate);
    by.set(key, g);
  }
  return [...by.values()];
}
