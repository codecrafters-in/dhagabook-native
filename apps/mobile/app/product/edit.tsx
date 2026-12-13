import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { CategoryRow, MasterItem, ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { parseAmount } from "../../lib/forms";
import { Async, Button, Chips, Field, Label, Note, Screen } from "../../lib/ui";

const masters = (kind: string) => api.get<MasterItem[]>(`/masters/${kind}`);

/** Change a product's name, price, GST, unit and category. */
export default function EditProduct() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const load = useLoad(async () => {
    const [p, units, taxes, cats] = await Promise.all([api.get<ProductDetail>(`/products/${id}`), masters("units"), masters("taxes"), api.get<CategoryRow[]>("/categories")]);
    return { p, units: units.filter((x) => !x.archived), taxes: taxes.filter((x) => !x.archived), cats: cats.filter((c) => !c.archived && !c.parentId) };
  }, [id]);
  return (
    <Screen title="Edit product" back={`/product/${id}`}>
      <Async load={load}>{(d) => <Form {...d} />}</Async>
    </Screen>
  );
}

function Form({ p, units, taxes, cats }: { p: ProductDetail; units: MasterItem[]; taxes: MasterItem[]; cats: CategoryRow[] }) {
  const [name, setName] = useState(p.name);
  const [price, setPrice] = useState(String(p.priceWholesale || p.mrp || ""));
  const [cost, setCost] = useState(p.cost ? String(p.cost) : "");
  const [unitId, setUnitId] = useState(p.unitId ?? "");
  const [taxId, setTaxId] = useState(p.taxRateId ?? "");
  const [catId, setCatId] = useState(p.categoryId ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save() {
    if (!name.trim()) return setError("Enter a product name.");
    const sell = parseAmount(price);
    setBusy(true); setError("");
    try {
      await api.patch(`/products/${p.id}`, { name: name.trim(), unitId: unitId || null, taxRateId: taxId || null, categoryId: catId || null, cost: parseAmount(cost) ?? 0, ...(sell ? { mrp: sell, priceWholesale: sell } : {}) });
      router.replace(`/product/${p.id}`);
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }

  return (
    <>
      <Field label="Product name" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Selling price" value={price} onChangeText={setPrice} keyboardType="decimal-pad" placeholder="₹0" />
      <Field label="Purchase cost (optional)" value={cost} onChangeText={setCost} keyboardType="decimal-pad" placeholder="₹0" />
      {units.length > 0 ? <><Label>Unit</Label><Chips value={unitId} onChange={setUnitId} items={units.map((u) => ({ value: u.id, label: String(u.code ?? u.name) }))} /></> : null}
      {taxes.length > 0 ? <><Label>GST</Label><Chips value={taxId} onChange={setTaxId} items={[{ value: "", label: "None" }, ...taxes.map((x) => ({ value: x.id, label: `${Number(x.rate ?? 0)}%` }))]} /></> : null}
      {cats.length > 0 ? <><Label>Category</Label><Chips value={catId} onChange={setCatId} items={[{ value: "", label: "None" }, ...cats.map((c) => ({ value: c.id, label: c.name }))]} /></> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save changes" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
    </>
  );
}
