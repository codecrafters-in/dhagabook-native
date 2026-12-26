import type { MasterItem, ProductDetail } from "@dhagabook/shared";
import { ApiError } from "./api";
import { api } from "./client";

/** The size every product without sizes has; made once if the shop does not have it. */
export async function standardSize(sizes?: MasterItem[]): Promise<string> {
  const have = (sizes ?? (await api.get<MasterItem[]>("/masters/sizes"))).find((x) => !x.archived && x.name.toLowerCase() === "standard");
  return (have ?? (await api.post<MasterItem>("/masters/sizes", { name: "Standard" }))).id;
}

/** Save a new product. A code made from the name that is taken already gets a number behind it; a code the person typed is never changed. */
export async function saveNew(body: Record<string, unknown>, typedCode: boolean, post = (b: Record<string, unknown>) => api.post<ProductDetail>("/products", b)): Promise<ProductDetail> {
  for (let n = 1; ; n++) {
    try { return await post(n === 1 ? body : { ...body, designNo: `${String(body.designNo).slice(0, 34)}-${n}` }); }
    catch (x) { if (typedCode || n > 20 || !(x instanceof ApiError && x.status === 409)) throw x; }
  }
}
