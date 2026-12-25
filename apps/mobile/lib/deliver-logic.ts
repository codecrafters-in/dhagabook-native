import type { PartyContext, ShipTo } from "@dhagabook/shared";

export type Where = Pick<PartyContext, "address" | "city" | "pincode" | "deliveryAddress" | "places">;
export const TYPED: ShipTo = { main: false, label: "", address: "", city: "", pincode: "", contactName: "", phone: "" };
export const addressLine = (p: { address?: string; city?: string; pincode?: string }): string => [p.address, p.city, p.pincode].map((x) => (x ?? "").trim()).filter(Boolean).join(", ");
const same = (a: ShipTo, b: ShipTo) => a.label === b.label && addressLine(a) === addressLine(b);
/** An address was asked for but not written yet. */
export const shipToMissing = (v: ShipTo | null): boolean => !!v && !v.main && !v.address.trim() && !v.city.trim();
export const SHIP_MISSING = "Write the delivery address, or choose one from the list.";

/** What the list offers for a customer and which one is chosen. `null` means his usual address, as on the web. */
export function deliverOptions(ctx: Where | null, value: ShipTo | null) {
  const places: ShipTo[] = (ctx?.places ?? []).map((p) => ({ main: false, label: p.label, address: p.address, city: p.city, pincode: p.pincode, contactName: p.contactName, phone: p.phone }));
  const bill = addressLine({ address: ctx?.address, city: ctx?.city }), usual = (ctx?.deliveryAddress ?? "").trim(), other = !!usual && usual !== bill;
  const home = other ? places.findIndex((p) => addressLine(p).slice(0, 300) === usual) : -1; // the usual address is a saved one: listed once, by its name
  const at = value && !value.main ? places.findIndex((p) => same(p, value)) : -1;
  const key = !value ? (home >= 0 ? `p${home}` : "usual") : value.main ? (other ? "main" : "usual") : at >= 0 ? `p${at}` : "typed";
  const options = [
    ...(home < 0 ? [{ value: "usual", label: other ? "Usual address" : "Main address", sub: (other ? usual : bill) || undefined }] : []),
    ...(other ? [{ value: "main", label: "Main address", sub: bill || undefined }] : []),
    ...places.map((p, i) => ({ value: `p${i}`, label: p.label || addressLine(p), sub: p.label ? addressLine(p) : undefined })),
    { value: "typed", label: "Type a different address", sub: undefined },
  ];
  const pick = (k: string): ShipTo | null => (k === "usual" || !k ? null : k === "main" ? { ...TYPED, main: true } : k === "typed" ? { ...TYPED } : places[Number(k.slice(1))] ?? null);
  return { key, options, pick, shown: options.find((o) => o.value === key)?.sub ?? "" };
}
