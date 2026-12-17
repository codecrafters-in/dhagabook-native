import { useMemo, useState } from "react";
import { Image, Pressable, View } from "react-native";
import { router } from "expo-router";
import type { CategoryRow, MasterItem, OptionGroup, ProductDetail } from "@dhagabook/shared";
import { api } from "./client";
import { useLoad } from "./hooks";
import { friendlyError } from "./errors";
import { parseAmount } from "./forms";
import { colourHex } from "./product-colours";
import { blankProduct, formFromProduct, productBody, SLOTS, TAX_KINDS, variantCount, type ProductForm } from "./product-logic";
import { pickPhotos, uploadProductPhoto, type Picked } from "./product-photos";
import { Select, MultiChips, Section, Toggle } from "./ui-items";
import { Async, Button, Field, Note, Txt, t } from "./ui";

const masters = (kind: string) => api.get<MasterItem[]>(`/masters/${kind}`);
const live = <T extends { archived?: boolean }>(l: T[]) => l.filter((x) => !x.archived);
interface Masters { cats: CategoryRow[]; units: MasterItem[]; taxes: MasterItem[]; sizes: MasterItem[]; colours: MasterItem[]; godowns: MasterItem[]; groups: OptionGroup[]; vendors: { id: string; name: string }[] }
const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);

export type ProductSection = "basics" | "prices" | "colours" | "stock" | "extra" | "photos";

/** Add or edit a product with the same fields as the web form. `section` opens just that part (the Edit links on the product screen). */
export function ProductFormScreen({ id, copyFrom, section }: { id?: string; copyFrom?: string; section?: string }) {
  const load = useLoad(async () => {
    const [cats, units, taxes, sizes, colours, godowns, groups, vendors, product] = await Promise.all([
      safe(api.get<CategoryRow[]>("/categories"), []), safe(masters("units"), []), safe(masters("taxes"), []), safe(masters("sizes"), []), safe(masters("colours"), []), safe(masters("godowns"), []),
      safe(api.get<OptionGroup[]>("/option-groups"), []), safe(api.get<{ items: { id: string; name: string }[] }>("/parties", { kind: "vendor", limit: 100 }).then((v) => v.items), []),
      id || copyFrom ? api.get<ProductDetail>(`/products/${id ?? copyFrom}`) : Promise.resolve(null),
    ]);
    const m: Masters = { cats: live(cats), units: live(units), taxes: live(taxes), sizes: live(sizes), colours: live(colours), godowns: live(godowns), groups, vendors };
    return { m, product };
  }, [id, copyFrom]);
  return <Async load={load}>{(d) => <Form m={d.m} product={d.product} id={id} copy={!id && !!copyFrom} section={section} />}</Async>;
}

function Form({ m: m0, product, id, copy, section }: { m: Masters; product: ProductDetail | null; id?: string; copy: boolean; section?: string }) {
  const [m, setM] = useState(m0);
  const [f, setF] = useState<ProductForm>(() => (product ? (copy ? { ...formFromProduct(product), designNo: "", name: `${product.name} copy` } : formFromProduct(product)) : blankProduct));
  const [sizes, setSizes] = useState<string[]>(() => (copy && product ? [...new Set(product.variants.map((v) => v.sizeId))] : []));
  const [colours, setColours] = useState<string[]>(() => (copy && product ? [...new Set(product.variants.map((v) => v.colourId).filter((x): x is string => !!x))] : []));
  const [openStock, setOpenStock] = useState("");
  const [godownId, setGodownId] = useState(m0.godowns[0]?.id ?? "");
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [newName, setNewName] = useState<{ kind: "sizes" | "colours"; name: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<Record<string, boolean>>(() => (id && section ? { [section]: true } : { basics: true, prices: true, colours: !id, stock: false, extra: false, photos: !id }));
  const isOpen = (k: ProductSection) => !!open[k];
  const flip = (k: ProductSection) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const set = <K extends keyof ProductForm>(k: K, v: ProductForm[K]) => setF((o) => ({ ...o, [k]: v }));
  const unit = m.units.find((u) => u.id === f.unitId);
  const short = String(unit?.code ?? unit?.name ?? "");
  const cat = (c: CategoryRow) => (c.parentId ? `${m.cats.find((x) => x.id === c.parentId)?.name ?? ""} / ${c.name}` : c.name);
  const rate = (x: MasterItem) => (x.rate !== undefined ? `${Number(x.rate)}%` : x.name);
  const money = (k: "wholesale" | "retail" | "cost" | "lowest", label: string) => <Field label={label} value={f[k]} onChangeText={(v) => set(k, v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="₹0" />;

  const pickCategory = (cid: string) => { const c = m.cats.find((x) => x.id === cid); setF((o) => ({ ...o, categoryId: cid, hsn: o.hsn || c?.defaultHsn || "", taxRateId: o.taxRateId || c?.defaultTaxRateId || "" })); };

  async function addCustom() {
    if (!newName || !newName.name.trim()) return;
    setError("");
    try {
      const name = newName.name.trim();
      const have = m[newName.kind].find((x) => x.name.toLowerCase() === name.toLowerCase());
      const item = have ?? (await api.post<MasterItem>(`/masters/${newName.kind}`, newName.kind === "colours" ? { name, hex: colourHex(name) ?? "#2E8B7A" } : { name }));
      if (!have) setM((o) => ({ ...o, [newName.kind]: [...o[newName.kind], item] }));
      (newName.kind === "sizes" ? setSizes : setColours)((o) => (o.includes(item.id) ? o : [...o, item.id]));
      setNewName(null);
    } catch (x) { setError(friendlyError(x)); }
  }

  async function addPhoto(source: "camera" | "gallery") {
    try { const r = await pickPhotos(source, true); if (r) setPhotos((o) => [...o, ...r].slice(0, SLOTS.length)); } catch (x) { setError(friendlyError(x)); }
  }

  async function save() {
    if (!f.name.trim()) return setError("Enter a product name.");
    setBusy(true); setError("");
    try {
      const body = productBody(f);
      if (id) { await api.patch(`/products/${id}`, body); router.replace(`/product/${id}`); return; }
      let sizeIds = sizes;
      if (!sizeIds.length) { const have = m.sizes.find((x) => x.name.toLowerCase() === "standard"); sizeIds = [(have ?? (await api.post<MasterItem>("/masters/sizes", { name: "Standard" }))).id]; }
      const created = await api.post<ProductDetail>("/products", { ...body, sizeIds, colourIds: colours });
      const warn: string[] = [];
      const oq = parseAmount(openStock);
      if (oq && !f.isService) {
        const g = godownId || m.godowns[0]?.id;
        if (g) try { await api.post("/stock/adjust", { godownId: g, reason: "Opening stock", note: "Opening stock", lines: (created.variants ?? []).map((v) => ({ variantId: v.id, qty: oq })) }); } catch (x) { warn.push(`opening stock not saved (${friendlyError(x)})`); }
      }
      for (const [n, p] of photos.slice(0, SLOTS.length).entries()) try { await uploadProductPhoto(created.id, p, { slot: SLOTS[n]![0] }); } catch { warn.push("a photo was not uploaded"); }
      if (warn.length) setError(`Product saved, but ${warn.join(" and ")}. Add it from the product screen.`);
      router.replace(`/product/${created.id}`);
    } catch (x) { setError(friendlyError(x)); setBusy(false); return; }
    setBusy(false);
  }

  const usedExtra = new Set(f.extra.map((e) => e.name.toLowerCase()));
  const freeGroups = m.groups.filter((g) => !usedExtra.has(g.name.toLowerCase()));
  const [custom, setCustom] = useState("");
  const rows = useMemo(() => (id ? m.godowns : m.godowns), [id, m.godowns]);

  return (
    <View style={{ gap: 14 }}>
      {copy ? <Note>Copy of {product?.name}: colours, widths and prices come along; stock and photos do not.</Note> : null}
      <Section title="Basics" open={isOpen("basics")} onToggle={() => flip("basics")} hint="Name, category, unit, HSN, GST">
        <Field label="Product name" value={f.name} onChangeText={(v) => set("name", v)} autoCapitalize="words" maxLength={120} autoFocus={!id} />
        <Field label="Product code (empty = made from the name)" value={f.designNo} onChangeText={(v) => set("designNo", v)} autoCapitalize="characters" maxLength={40} />
        <Select label="Category" value={f.categoryId} onChange={pickCategory} options={[{ value: "", label: "None" }, ...m.cats.map((c) => ({ value: c.id, label: cat(c) }))]} />
        <Select label="Main unit" value={f.unitId} onChange={(v) => set("unitId", v)} options={[{ value: "", label: "None" }, ...m.units.map((u) => ({ value: u.id, label: String(u.name) }))]} />
        <Field label="Bigger unit" value={f.bigger} onChangeText={(v) => set("bigger", v)} placeholder="1 thaan = 90 m" autoCapitalize="none" />
        <Field label="HSN code (4, 6 or 8 digits)" value={f.hsn} onChangeText={(v) => set("hsn", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={8} />
        <Select label="GST rate" value={f.taxRateId} onChange={(v) => set("taxRateId", v)} options={[{ value: "", label: "None" }, ...m.taxes.map((x) => ({ value: x.id, label: rate(x) }))]} />
        {!f.taxRateId && !f.isService ? <Note>No GST rate: invoices will charge no tax on this product.</Note> : null}
        <Field label="Higher GST above this price (optional)" value={f.slabLimit} onChangeText={(v) => set("slabLimit", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="₹2500" />
        {f.slabLimit ? <Field label="Higher GST rate %" value={f.slabPct} onChangeText={(v) => set("slabPct", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="18" /> : null}
        <Select label="On GST returns" value={f.taxKind} onChange={(v) => set("taxKind", v as ProductForm["taxKind"])} options={TAX_KINDS.map(([value, label]) => ({ value, label }))} />
        <Toggle label="Service or charge" hint="Freight, packing, stitching: no stock to count" value={f.isService} onChange={(v) => set("isService", v)} />
        <Select label="Usual vendor" value={f.vendorId} onChange={(v) => set("vendorId", v)} options={[{ value: "", label: "None" }, ...(product?.vendorId && !m.vendors.some((v) => v.id === product.vendorId) ? [{ value: product.vendorId, label: product.vendorName ?? "Vendor" }] : []), ...m.vendors.map((v) => ({ value: v.id, label: v.name }))]} />
        <Field label="Description" value={f.description} onChangeText={(v) => set("description", v)} multiline autoCapitalize="sentences" />
      </Section>

      <Section title={`Prices${short ? ` per ${short}` : ""}`} open={isOpen("prices")} onToggle={() => flip("prices")} hint="Wholesale, retail, purchase cost, lowest allowed">
        {money("wholesale", "Wholesale")}{money("retail", "Retail (MRP)")}{money("cost", "Purchase cost")}{money("lowest", "Lowest allowed")}
      </Section>

      {!id ? (
        <Section title="Colours and sizes" open={isOpen("colours")} onToggle={() => flip("colours")} hint="Each colour and width gets its own stock, SKU and barcode">
          <Txt size={13} weight="600" tone={t.muted}>Widths</Txt>
          <MultiChips items={m.sizes.map((s) => ({ value: s.id, label: s.name }))} picked={sizes} onChange={setSizes} />
          <Txt size={13} weight="600" tone={t.muted}>Colours (optional)</Txt>
          <MultiChips items={m.colours.map((c) => ({ value: c.id, label: c.name, hex: (c.hex as string | null) ?? "#DCE8E1" }))} picked={colours} onChange={setColours} />
          {newName ? (
            <View style={{ gap: 8 }}>
              <Field label={newName.kind === "colours" ? "New colour name" : "New width or size"} value={newName.name} onChangeText={(v) => setNewName({ ...newName, name: v })} autoCapitalize="words" autoFocus onSubmitEditing={() => void addCustom()} placeholder={newName.kind === "colours" ? "Peacock green" : "52 inch"} />
              <View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><Button label="Add" onPress={() => void addCustom()} disabled={!newName.name.trim()} /></View><View style={{ flex: 1 }}><Button kind="ghost" label="Cancel" onPress={() => setNewName(null)} /></View></View>
            </View>
          ) : (
            <View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><Button kind="ghost" label="New width" onPress={() => setNewName({ kind: "sizes", name: "" })} /></View><View style={{ flex: 1 }}><Button kind="ghost" label="New colour" onPress={() => setNewName({ kind: "colours", name: "" })} /></View></View>
          )}
          <Note>{sizes.length ? `This makes ${variantCount(sizes.length, colours.length)} variant${variantCount(sizes.length, colours.length) > 1 ? "s" : ""} (${sizes.length} width x ${Math.max(1, colours.length)} colour).` : "Pick at least one width, or leave empty for a single Standard size."}</Note>
        </Section>
      ) : null}

      <Section title="Stock alerts" open={isOpen("stock")} onToggle={() => flip("stock")} hint="Alert below, reorder to, opening stock">
        <Field label={`Alert below${short ? ` (${short})` : ""}`} value={f.alertBelow} onChangeText={(v) => set("alertBelow", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
        <Field label={`Reorder to${short ? ` (${short})` : ""}`} value={f.reorderTo} onChangeText={(v) => set("reorderTo", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
        {!id && !f.isService ? (
          <>
            <Field label="Opening stock (for each option)" value={openStock} onChangeText={(v) => setOpenStock(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
            {rows.length > 1 && parseAmount(openStock) ? <Select label="In which godown" value={godownId} onChange={setGodownId} options={rows.map((g) => ({ value: g.id, label: g.name }))} /> : null}
          </>
        ) : null}
      </Section>

      <Section title="Extra details" open={isOpen("extra")} onToggle={() => flip("extra")} hint={f.extra.length ? f.extra.map((e) => e.name).join(", ") : "GSM, weight, fabric and more"}>
        {f.extra.map((e, i) => {
          const g = m.groups.find((x) => x.name.toLowerCase() === e.name.toLowerCase());
          return (
            <View key={e.name} style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
              <View style={{ flex: 1 }}>
                {g ? <Select label={e.name} value={e.value} onChange={(v) => set("extra", f.extra.map((x, j) => (j === i ? { ...x, value: v } : x)))} options={[{ value: "", label: "Choose" }, ...(e.value && !g.values.some((v) => v.name === e.value) ? [{ value: e.value, label: e.value }] : []), ...g.values.map((v) => ({ value: v.name, label: v.name }))]} />
                  : <Field label={e.name} value={e.value} onChangeText={(v) => set("extra", f.extra.map((x, j) => (j === i ? { ...x, value: v } : x)))} maxLength={200} />}
              </View>
              <View style={{ width: 84 }}><Button kind="ghost" label="Remove" onPress={() => set("extra", f.extra.filter((_, j) => j !== i))} /></View>
            </View>
          );
        })}
        {freeGroups.length ? <><Txt size={13} weight="600" tone={t.muted}>Add a field</Txt><MultiChips items={freeGroups.map((g) => ({ value: g.name, label: g.name }))} picked={[]} onChange={(v) => v[0] && set("extra", [...f.extra, { name: v[0], value: "" }])} /></> : null}
        <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
          <View style={{ flex: 1 }}><Field label="Another field" value={custom} onChangeText={setCustom} placeholder="Field name" autoCapitalize="words" maxLength={40} /></View>
          <View style={{ width: 84 }}><Button kind="ghost" label="Add" disabled={!custom.trim() || usedExtra.has(custom.trim().toLowerCase())} onPress={() => { set("extra", [...f.extra, { name: custom.trim(), value: "" }]); setCustom(""); }} /></View>
        </View>
      </Section>

      {!id ? (
        <Section title="Photos" open={isOpen("photos")} onToggle={() => flip("photos")} hint="Take or choose up to 4; saved with the product">
          <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
            {photos.map((p, i) => (
              <Pressable key={p.uri} accessibilityLabel={`Remove photo ${i + 1}`} onPress={() => setPhotos(photos.filter((_, j) => j !== i))}>
                <Image source={{ uri: p.uri }} style={{ width: 88, height: 88, borderRadius: 12 }} />
                <Txt size={11} tone={t.muted}>{i === 0 ? "Main · tap to remove" : "Tap to remove"}</Txt>
              </Pressable>
            ))}
          </View>
          {photos.length < SLOTS.length ? (
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Button kind="ghost" label="Take photo" onPress={() => void addPhoto("camera")} /></View>
              <View style={{ flex: 1 }}><Button kind="ghost" label="From gallery" onPress={() => void addPhoto("gallery")} /></View>
            </View>
          ) : null}
        </Section>
      ) : null}

      {error ? <Note bad>{error}</Note> : null}
      <Button label={id ? "Save changes" : "Save product"} onPress={() => void save()} busy={busy} disabled={!f.name.trim()} />
    </View>
  );
}
