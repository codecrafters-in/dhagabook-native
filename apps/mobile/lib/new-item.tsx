import { useEffect, useState } from "react";
import { View } from "react-native";
import type { MasterItem, SalesItem } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { parseAmount } from "./forms";
import { useLoad } from "./hooks";
import { saveNew, standardSize } from "./new-product";
import { blankProduct, productBody } from "./product-logic";
import { SheetFrame } from "./ui-forms";
import { Select, Toggle } from "./ui-items";
import { Button, Field, Note } from "./ui";

/** A new product made without leaving the bill: name and price are enough. It is saved in Products and goes on the bill at once. */
export function NewItemSheet({ visible, name: start, buying, partyId, godownId, onClose, onAdded }: { visible: boolean; /** What was being searched for. */ name: string; buying: boolean; partyId?: string; godownId?: string; onClose: () => void; onAdded: (i: SalesItem) => void }) {
  const blank = { name: "", price: "", cost: "", unitId: "", taxRateId: "", track: buying, stock: "" };
  const [f, setF] = useState(blank), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setF({ ...blank, name: start.trim() }); setError(""); } }, [visible]);
  const m = useLoad(async () => {
    if (!visible) return null;
    const get = (k: string) => api.get<MasterItem[]>(`/masters/${k}`).then((l) => l.filter((x) => !x.archived), () => [] as MasterItem[]);
    const [units, taxes, godowns] = await Promise.all([get("units"), get("taxes"), get("godowns")]);
    return { units, taxes, godowns };
  }, [visible]).data;
  const set = (p: Partial<typeof blank>) => { setError(""); setF((o) => ({ ...o, ...p })); };
  const money = (v: string) => v.replace(/[^\d.]/g, "");
  const unit = m?.units.find((u) => u.id === f.unitId), per = unit ? ` per ${String(unit.code ?? unit.name)}` : "";

  async function save() {
    const name = f.name.trim();
    if (!name) return setError("Type the name of the item.");
    if (!parseAmount(buying ? f.cost : f.price)) return setError(buying ? "Type the price you pay." : "Type the sale price.");
    setBusy(true); setError("");
    try {
      const same = (await api.get<SalesItem[]>("/sales/items", { q: name })).find((x) => x.name.trim().toLowerCase() === name.toLowerCase());
      if (same) { setBusy(false); return setError(`"${same.name}" is already in your products. Search for it, or use another name.`); }
      const p = await saveNew({ ...productBody({ ...blankProduct, name, wholesale: f.price, cost: f.cost, unitId: f.unitId, taxRateId: f.taxRateId, trackStock: f.track }), sizeIds: [await standardSize()], colourIds: [] }, false);
      const v = p.variants[0]!, have = f.track ? parseAmount(f.stock) ?? 0 : 0, at = godownId || m?.godowns[0]?.id;
      if (have > 0 && at) await api.post("/stock/adjust", { godownId: at, reason: "Opening stock", note: "Opening stock", lines: [{ variantId: v.id, qty: have }] }).catch(() => undefined);
      const item = (await api.get<SalesItem[]>("/sales/items", { q: "", ids: v.id, partyId, purchase: buying ? "1" : undefined }))[0];
      if (item) onAdded(item);
      onClose();
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <SheetFrame visible={visible} title="New item" onClose={onClose} footer={<View style={{ gap: 8 }}>{error ? <Note bad>{error}</Note> : null}<Button label="Save and add to bill" onPress={() => void save()} busy={busy} /></View>}>
      <Field label="Item name" value={f.name} onChangeText={(name) => set({ name })} autoCapitalize="words" maxLength={120} autoFocus={!start.trim()} placeholder="Tea 250 g" />
      {buying ? <Field label={`Purchase price${per}`} value={f.cost} onChangeText={(v) => set({ cost: money(v) })} keyboardType="decimal-pad" placeholder="₹0" autoFocus={!!start.trim()} /> : null}
      <Field label={`Sale price${per}${buying ? " (optional)" : ""}`} value={f.price} onChangeText={(v) => set({ price: money(v) })} keyboardType="decimal-pad" placeholder="₹0" autoFocus={!buying && !!start.trim()} />
      <View style={{ flexDirection: "row", gap: 10 }}>
        <View style={{ flex: 1 }}><Select label="Sold in" value={f.unitId} onChange={(unitId) => set({ unitId })} options={[{ value: "", label: "None" }, ...(m?.units ?? []).map((u) => ({ value: u.id, label: u.name }))]} /></View>
        <View style={{ flex: 1 }}><Select label="GST" value={f.taxRateId} onChange={(taxRateId) => set({ taxRateId })} options={[{ value: "", label: "No GST" }, ...(m?.taxes ?? []).map((x) => ({ value: x.id, label: x.rate !== undefined ? `${Number(x.rate)}%` : x.name }))]} /></View>
      </View>
      <Toggle label="Track stock" hint={f.track ? "Every sale and purchase changes the count" : "Off: just sell, nothing is counted"} value={f.track} onChange={(track) => set({ track })} />
      {f.track ? <Field label={buying ? "Stock before this purchase (optional)" : "Stock today"} value={f.stock} onChangeText={(v) => set({ stock: money(v) })} keyboardType="decimal-pad" placeholder="0" /> : null}
    </SheetFrame>
  );
}
