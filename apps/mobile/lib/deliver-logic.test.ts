import { describe, expect, it } from "vitest";
import { deliverOptions, shipToMissing, TYPED, type Where } from "./deliver-logic";

const place = { id: "1", kind: "address" as const, label: "Shop 2", contactName: "", phone: "", address: "Ring Road", city: "Surat", pincode: "395002" };
const ctx = { address: "Main Bazar", city: "Surat", pincode: "", deliveryAddress: "", places: [place] } as Where;
describe("delivery address", () => {
  it("offers the main address, each saved place and a typed one", () => expect(deliverOptions(ctx, null).options.map((o) => o.label)).toEqual(["Main address", "Shop 2", "Type a different address"]));
  it("sends nothing for the usual address and the whole place for a saved one", () => { const d = deliverOptions(ctx, null); expect(d.key).toBe("usual"); expect(d.pick("usual")).toBeNull(); expect(d.pick("p0")).toMatchObject({ label: "Shop 2", address: "Ring Road", main: false }); expect(deliverOptions(ctx, d.pick("p0")).key).toBe("p0"); });
  it("lists a usual address that is also a saved place only once", () => { const d = deliverOptions({ ...ctx, deliveryAddress: "Ring Road, Surat, 395002" }, null); expect(d.key).toBe("p0"); expect(d.options.map((o) => o.value)).toEqual(["main", "p0", "typed"]); });
  it("asks for an address only when a typed one is empty", () => { expect(shipToMissing(null)).toBe(false); expect(shipToMissing({ ...TYPED, main: true })).toBe(false); expect(shipToMissing(TYPED)).toBe(true); expect(shipToMissing({ ...TYPED, city: "Surat" })).toBe(false); });
});
