import type { MasterItem, ProductDetail } from "@dhagabook/shared";
import { ApiError, catalog, settings } from "./api";

/** A product code made from its name. */
export const codeOf = (name: string) => name.trim().replace(/[^a-z0-9]+/gi, "-").replace(/^-+|-+$/g, "").toUpperCase().slice(0, 30) || "ITEM";

/** The size every product without sizes has; made once if the shop does not have it. */
export async function standardSize(tid: string, sizes?: MasterItem[]): Promise<string> {
  const have = (sizes ?? (await settings.masters(tid, "sizes"))).find((x) => !x.archived && x.name.toLowerCase() === "standard");
  return (have ?? (await settings.addMaster(tid, "sizes", { name: "Standard" }))).id;
}

/** Save a new product. A code made from the name that is taken already gets a number behind it; a code the person typed is never changed. */
export async function saveNew(tid: string, body: Record<string, unknown>, typedCode: boolean, post = (b: Record<string, unknown>) => catalog.create(tid, b)): Promise<ProductDetail> {
  for (let n = 1; ; n++) {
    try { return await post(n === 1 ? body : { ...body, designNo: `${String(body.designNo).slice(0, 34)}-${n}` }); }
    catch (x) { if (typedCode || n > 20 || !(x instanceof ApiError && x.status === 409)) throw x; }
  }
}
