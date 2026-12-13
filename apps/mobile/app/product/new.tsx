import { useState } from "react";
import { router } from "expo-router";
import type { CategoryRow, MasterItem, ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { designNoFrom, parseAmount } from "../../lib/forms";
import { Async, Button, Chips, Field, Label, Note, Screen } from "../../lib/ui";

const masters = (kind: string) => api.get<MasterItem[]>(`/masters/${kind}`);

export default function NewProduct() {
  const m = useLoad(async () => {
    const [units, taxes, godowns, sizes, cats] = await Promise.all([masters("units"), masters("taxes"), masters("godowns"), masters("sizes"), api.get<CategoryRow[]>("/categories")]);
    return { units: units.filter((x) => !x.archived), taxes: taxes.filter((x) => !x.archived), godowns: godowns.filter((x) => !x.archived), sizes: sizes.filter((x) => !x.archived), cats: cats.filter((c) => !c.archived && !c.parentId) };
  });
  return (
    <Screen title="Add product" back="/catalog">
      <Async load={m}>{(d) => <Form d={d} />}</Async>
    </Screen>
  );
}

function Form({ d }: { d: { units: MasterItem[]; taxes: MasterItem[]; godowns: MasterItem[]; sizes: MasterItem[]; cats: CategoryRow[] } }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [unitId, setUnitId] = useState(d.units[0]?.id ?? "");
  const [taxId, setTaxId] = useState("");
  const [catId, setCatId] = useState("");
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [stock, setStock] = useState("");
  const [godownId, setGodownId] = useState(d.godowns[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const rate = (x: MasterItem) => Number(x.rate ?? 0);

  async function save() {
    if (!name.trim()) return setError("Enter a product name.");
    setBusy(true); setError("");
    try {
      let size = d.sizes.find((s) => s.name.toLowerCase() === "standard") ?? d.sizes[0];
      if (!size) size = await api.post<MasterItem>("/masters/sizes", { name: "Standard" });
      const created = await api.post<ProductDetail>("/products", {
        designNo: code.trim() || designNoFrom(name) || "ITEM", name: name.trim(), unitId: unitId || null, taxRateId: taxId || null, categoryId: catId || null,
        mrp: parseAmount(price) ?? 0, priceWholesale: parseAmount(price) ?? 0, cost: parseAmount(cost) ?? 0, sizeIds: [size.id], colourIds: [],
      });
      const qty = parseAmount(stock);
      if (qty && godownId) {
        const variants = created.variants ?? [];
        try {
          await api.post("/stock/adjust", { godownId, reason: "Opening stock", note: "Opening stock", lines: variants.map((v) => ({ variantId: v.id, qty })) });
        } catch (x) { setError(`Product saved, but opening stock was not: ${(x as Error).message}`); setBusy(false); router.replace(`/product/${created.id}`); return; }
      }
      router.replace(`/product/${created.id}`);
    } catch (x) { setError((x as Error).message); setBusy(false); }
  }

  return (
    <>
      <Field label="Product name" value={name} onChangeText={setName} autoCapitalize="words" autoFocus />
      <Field label="Code (optional)" value={code} onChangeText={setCode} autoCapitalize="characters" placeholder={designNoFrom(name) || "Made from the name"} />
      {d.units.length > 0 ? <><Label>Unit</Label><Chips value={unitId} onChange={setUnitId} items={d.units.map((u) => ({ value: u.id, label: String(u.code ?? u.name) }))} /></> : null}
      <Field label="Selling price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="₹0" />
      <Field label="Purchase cost (optional)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="₹0" />
      {d.taxes.length > 0 ? <><Label>GST</Label><Chips value={taxId} onChange={setTaxId} items={[{ value: "", label: "None" }, ...d.taxes.map((x) => ({ value: x.id, label: `${rate(x)}%` }))]} /></> : null}
      {d.cats.length > 0 ? <><Label>Category (optional)</Label><Chips value={catId} onChange={setCatId} items={[{ value: "", label: "None" }, ...d.cats.map((c) => ({ value: c.id, label: c.name }))]} /></> : null}
      <Field label="Opening stock (optional)" value={stock} onChangeText={setStock} keyboardType="decimal-pad" placeholder="0" />
      {d.godowns.length > 1 && parseAmount(stock) ? <Chips value={godownId} onChange={setGodownId} items={d.godowns.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save product" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
    </>
  );
}
