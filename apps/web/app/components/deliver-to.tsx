"use client";
import type { PartyContext, ShipTo } from "@dhagabook/shared";
import { Input, Sel } from "./ds";

type Where = Pick<PartyContext, "address" | "city" | "pincode" | "deliveryAddress" | "places">;
const line = (p: { address?: string; city?: string; pincode?: string }) => [p.address, p.city, p.pincode].map((x) => (x ?? "").trim()).filter(Boolean).join(", ");
const TYPED: ShipTo = { main: false, label: "", address: "", city: "", pincode: "", contactName: "", phone: "" };
const same = (a: ShipTo, b: ShipTo) => a.label === b.label && line(a) === line(b);

/** An address was asked for but not written yet. */
export const shipToMissing = (v: ShipTo | null) => !!v && !v.main && !v.address.trim() && !v.city.trim();

/** Where the goods go: the customer's usual address, his billing address, one of his shops or godowns, or an address typed only for this sale. `null` = his usual one. */
export function DeliverTo({ ctx, value, onChange, hint, label = "Deliver to" }: { ctx: Where | null; value: ShipTo | null; onChange: (v: ShipTo | null) => void; hint?: string; label?: string }) {
  const places: ShipTo[] = (ctx?.places ?? []).map((p) => ({ main: false, label: p.label, address: p.address, city: p.city, pincode: p.pincode, contactName: p.contactName, phone: p.phone }));
  const bill = line({ address: ctx?.address, city: ctx?.city }), usual = (ctx?.deliveryAddress ?? "").trim(), other = !!usual && usual !== bill;
  const home = other ? places.findIndex((p) => line(p).slice(0, 300) === usual) : -1; // the usual address is one of the saved ones: listed once, by its name
  const at = value && !value.main ? places.findIndex((p) => same(p, value)) : -1;
  const key = !value ? (home >= 0 ? `p${home}` : "usual") : value.main ? (other ? "main" : "usual") : at >= 0 ? `p${at}` : "typed";
  const pick = (k: string) => onChange(k === "usual" ? null : k === "main" ? { ...TYPED, main: true } : k === "typed" ? { ...TYPED } : places[Number(k.slice(1))] ?? null);
  const set = (p: Partial<ShipTo>) => onChange({ ...(value ?? TYPED), ...p });
  return (
    <div className="dlv">
      <Sel label={label} value={key} hint={hint} onChange={(e) => pick(e.target.value)}>
        {home < 0 && <option value="usual">{other ? `Usual address: ${usual}` : bill ? `Main address: ${bill}` : "Main address"}</option>}
        {other && <option value="main">{bill ? `Main address: ${bill}` : "Main address"}</option>}
        {places.map((p, i) => <option key={i} value={`p${i}`}>{p.label ? `${p.label}: ${line(p)}` : line(p)}</option>)}
        <option value="typed">Type a different address</option>
      </Sel>
      {key === "typed" && value && <div className="fgrid c3 dlv-new">
        <div className="dlv-a"><Input label="Delivery address" value={value.address} maxLength={300} onChange={(e) => set({ address: e.target.value })} /></div>
        <Input label="Delivery city" value={value.city} maxLength={80} onChange={(e) => set({ city: e.target.value })} />
        <Input label="Delivery pincode" inputMode="numeric" value={value.pincode} maxLength={10} onChange={(e) => set({ pincode: e.target.value })} />
        <Input label="Name of the place" value={value.label} maxLength={60} placeholder="Shop, godown 2" onChange={(e) => set({ label: e.target.value })} />
      </div>}
    </div>
  );
}
