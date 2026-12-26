"use client";
import { useEffect, useState } from "react";
import type { MasterItem, SalesItem } from "@dhagabook/shared";
import { ApiError, sales, settings, stock } from "../lib/api";
import { digits, qtyDigits } from "../lib/catalog";
import { codeOf, saveNew, standardSize } from "../lib/new-product";
import { useSession } from "../app/session";
import { Modal } from "./acct-ui";
import { Btn, DropSel, Input } from "./ds";

/** A new product made without leaving the bill: name and price are enough. It is saved in Products and goes on the bill at once. */
export function NewItem({ typed, buying, godownId, onClose, onAdded }: { /** What was being searched for. */ typed: string; buying: boolean; godownId?: string; onClose: () => void; onAdded: (i: SalesItem) => void }) {
  const s = useSession(), tid = s.team.id;
  const [f, setF] = useState({ name: typed.trim(), price: "", cost: "", unitId: "", taxRateId: "", track: buying, stock: "" });
  const [m, setM] = useState<{ units: MasterItem[]; taxes: MasterItem[]; godowns: MasterItem[] }>({ units: [], taxes: [], godowns: [] });
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => {
    const get = (k: "units" | "taxes" | "godowns") => settings.masters(tid, k).catch(() => [] as MasterItem[]);
    void Promise.all([get("units"), get("taxes"), get("godowns")]).then(([units, taxes, godowns]) => setM({ units, taxes, godowns }));
  }, [tid]);
  const set = (p: Partial<typeof f>) => { setError(undefined); setF((o) => ({ ...o, ...p })); };
  const unit = m.units.find((u) => u.id === f.unitId), per = unit ? ` per ${String(unit.code ?? unit.name)}` : "";

  async function save() {
    const name = f.name.trim(), n = (v: string) => Number(v) || 0;
    if (!name) return setError("Type the name of the item.");
    if (!n(buying ? f.cost : f.price)) return setError(buying ? "Type the price you pay." : "Type the sale price.");
    setBusy(true); setError(undefined);
    try {
      const same = (await sales.items(tid, name)).find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
      if (same) { setBusy(false); return setError(`"${same.name}" is already in your products. Search for it, or use another name.`); }
      const p = await saveNew(tid, { name, designNo: codeOf(name), priceWholesale: n(f.price), cost: n(f.cost), unitId: f.unitId || null, taxRateId: f.taxRateId || null, trackStock: f.track, sizeIds: [await standardSize(tid)], colourIds: [] }, false);
      const v = p.variants[0]!, have = f.track ? n(f.stock) : 0, at = godownId || m.godowns[0]?.id;
      if (have > 0 && at) await stock.post(tid, "adjust", { godownId: at, reason: "Opening stock", note: "Opening stock", lines: [{ variantId: v.id, qty: have }] }).catch(() => undefined);
      const item = (await sales.itemsById(tid, [v.id], buying))[0];
      if (item) onAdded(item);
      onClose();
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Try again."); setBusy(false); }
  }
  const price = <Input label={`Sale price${per}${buying ? " (optional)" : ""}`} inputMode="decimal" value={f.price} placeholder="₹0" onChange={(e) => set({ price: digits(e.target.value.replace("₹", "")) })} />;
  return (
    <Modal title="New item" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Save and add to bill</Btn></>}>
      <div className="fgrid" onKeyDown={(e) => { if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") { e.preventDefault(); if (!busy) void save(); } }}>
        <Input label="Item name" maxLength={120} value={f.name} placeholder="Tea 250 g" onChange={(e) => set({ name: e.target.value })} />
        {buying && <Input label={`Purchase price${per}`} inputMode="decimal" value={f.cost} placeholder="₹0" onChange={(e) => set({ cost: digits(e.target.value.replace("₹", "")) })} />}
        {price}
        <DropSel label="Sold in" value={f.unitId} onChange={(unitId) => set({ unitId })} options={[{ id: "", label: "None" }, ...m.units.map((u) => ({ id: u.id, label: u.name }))]} />
        <DropSel label="GST" value={f.taxRateId} onChange={(taxRateId) => set({ taxRateId })} options={[{ id: "", label: "No GST" }, ...m.taxes.map((t) => ({ id: t.id, label: t.rate !== undefined ? `${Number(t.rate)}%` : t.name }))]} />
        <label className="chk" style={{ gridColumn: "1 / -1" }}><input type="checkbox" checked={f.track} onChange={(e) => set({ track: e.target.checked })} />Track stock: every sale and purchase changes the count. Off: just sell, nothing is counted</label>
        {f.track && <Input label={buying ? "Stock before this purchase (optional)" : "Stock today"} inputMode="decimal" value={f.stock} placeholder="0" onChange={(e) => set({ stock: qtyDigits(e.target.value) })} />}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}
