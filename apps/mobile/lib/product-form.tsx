import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import type { CategoryRow, MasterItem, OptionGroup, ProductDetail } from "@dhagabook/shared";
import { api } from "./client";
import { useLoad } from "./hooks";
import { friendlyError } from "./errors";
import { parseAmount } from "./forms";
import { colourHex } from "./product-colours";
import { blankProduct, formFromProduct, productBody, SLOTS, TAX_KINDS, variantCount, type ProductForm } from "./product-logic";
import { pickPhotos, uploadProductPhoto, type Picked } from "./product-photos";
import { FormRow, PhotoHero } from "./product-form-parts";
import { Select, MultiChips, Toggle } from "./ui-items";
import { Async, Button, Card, Field, Note, Screen, Txt, t } from "./ui";

const masters = (kind: string) => api.get<MasterItem[]>(`/masters/${kind}`);
const live = <T extends { archived?: boolean }>(l: T[]) => l.filter((x) => !x.archived);
interface Masters { cats: CategoryRow[]; units: MasterItem[]; taxes: MasterItem[]; sizes: MasterItem[]; colours: MasterItem[]; godowns: MasterItem[]; groups: OptionGroup[]; vendors: { id: string; name: string }[] }
const safe = <T,>(p: Promise<T>, d: T) => p.catch(() => d);

type ProductSection = "basics" | "prices" | "colours" | "gst" | "about" | "stock" | "extra";

/** Add or edit a product with the same fields as the web form. The photo and the everyday fields come first; the rest are one-line rows that open in place.
 *  `section` shows that part on its own, opened (the Edit links on the product screen). */
export function ProductFormScreen({ id, copyFrom, section, saved }: { id?: string; copyFrom?: string; section?: string; /** The one before was just saved with "Save and new". */ saved?: boolean }) {
  const load = useLoad(async () => {
    const [cats, units, taxes, sizes, colours, godowns, groups, vendors, product] = await Promise.all([
      safe(api.get<CategoryRow[]>("/categories"), []), safe(masters("units"), []), safe(masters("taxes"), []), safe(masters("sizes"), []), safe(masters("colours"), []), safe(masters("godowns"), []),
      safe(api.get<OptionGroup[]>("/option-groups"), []), safe(api.get<{ items: { id: string; name: string }[] }>("/parties", { kind: "vendor", limit: 100 }).then((v) => v.items), []),
      id || copyFrom ? api.get<ProductDetail>(`/products/${id ?? copyFrom}`) : Promise.resolve(null),
    ]);
    const m: Masters = { cats: live(cats), units: live(units), taxes: live(taxes), sizes: live(sizes), colours: live(colours), godowns: live(godowns), groups, vendors };
    return { m, product };
  }, [id, copyFrom]);
  if (load.data) return <Form m={load.data.m} product={load.data.product} id={id} copy={!id && !!copyFrom} section={section} saved={saved} />;
  return <Screen title={id ? "Edit product" : "New product"} back={id ? `/product/${id}` : "/catalog"} bar={false}><Async load={load}>{() => null}</Async></Screen>;
}

function Form({ m: m0, product, id, copy, section, saved }: { m: Masters; product: ProductDetail | null; id?: string; copy: boolean; section?: string; saved?: boolean }) {
  const [m, setM] = useState(m0);
  const [f, setF] = useState<ProductForm>(() => (product ? (copy ? { ...formFromProduct(product), designNo: "", name: `${product.name} copy` } : formFromProduct(product)) : blankProduct));
  const [sizes, setSizes] = useState<string[]>(() => (copy && product ? [...new Set(product.variants.map((v) => v.sizeId))] : []));
  const [colours, setColours] = useState<string[]>(() => (copy && product ? [...new Set(product.variants.map((v) => v.colourId).filter((x): x is string => !!x))] : []));
  const [openStock, setOpenStock] = useState(""), [each, setEach] = useState(false), [openVals, setOpenVals] = useState<Record<string, string>>({}); // opening stock: one number for all, or typed per colour and width
  const [godownId, setGodownId] = useState(m0.godowns[0]?.id ?? "");
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [newName, setNewName] = useState<{ kind: "sizes" | "colours"; name: string } | null>(null);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [made, setMade] = useState(""); // saved, but something with it (stock, a photo) was not
  const [left, setLeft] = useState<{ p: Picked; slot: string }[]>([]); // photos still to send
  const [step, setStep] = useState("");
  const only = id && section && section !== "basics" ? section : "";
  const [open, setOpen] = useState(only);
  const row = (k: ProductSection) => ({ open: open === k, onToggle: () => setOpen((o) => (o === k ? "" : k)) });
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

  async function addCategory() {
    const name = newCat?.trim(); if (!name) return;
    setError("");
    try {
      const have = m.cats.find((c) => !c.parentId && c.name.toLowerCase() === name.toLowerCase());
      const c = have ?? (await api.post<CategoryRow>("/categories", { name }));
      if (!have) setM((o) => ({ ...o, cats: [...o.cats, c] }));
      set("categoryId", c.id); setNewCat(null);
    } catch (x) { setError(friendlyError(x)); }
  }

  /** Send the photos one by one; gives back those that did not go, and why. */
  async function sendPhotos(pid: string, list: { p: Picked; slot: string }[]) {
    const failed: typeof list = []; let why = "";
    for (const [n, x] of list.entries()) {
      setStep(`Uploading photo ${n + 1} of ${list.length}`);
      try { await uploadProductPhoto(pid, x.p, { slot: x.slot }); } catch (e) { failed.push(x); why = friendlyError(e); }
    }
    setStep(""); setLeft(failed);
    return { failed, why };
  }
  async function retryPhotos() {
    setBusy(true); setError("");
    const { failed, why } = await sendPhotos(made, left);
    setBusy(false);
    if (failed.length) setError(`${failed.length > 1 ? `${failed.length} photos were` : "The photo was"} not uploaded: ${why}`); else router.replace(`/product/${made}`);
  }

  async function addPhoto(source: "camera" | "gallery") {
    try { const r = await pickPhotos(source, true); if (r) setPhotos((o) => [...o, ...r].slice(0, SLOTS.length)); } catch (x) { setError(friendlyError(x)); }
  }

  async function save(more = false) {
    if (made) return router.replace(`/product/${made}`);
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
      const lines = (created.variants ?? []).map((v) => ({ variantId: v.id, qty: (each ? parseAmount(openVals[`${v.colourId ?? ""}|${v.sizeId}`] ?? "") : oq) ?? 0 })).filter((l) => l.qty > 0);
      if (lines.length && !f.isService) {
        const g = godownId || m.godowns[0]?.id;
        if (g) try { await api.post("/stock/adjust", { godownId: g, reason: "Opening stock", note: "Opening stock", lines }); } catch (x) { warn.push(`opening stock not saved (${friendlyError(x)})`); }
      }
      const { failed, why } = await sendPhotos(created.id, photos.slice(0, SLOTS.length).map((p, n) => ({ p, slot: SLOTS[n]![0] })));
      if (failed.length) warn.push(`${failed.length > 1 ? `${failed.length} photos were` : "a photo was"} not uploaded (${why.replace(/\.$/, "")})`);
      if (warn.length) { setMade(created.id); setError(`Product saved, but ${warn.join(" and ")}.`); setBusy(false); return; }
      router.replace(more ? `/product/new?after=${created.id}` : `/product/${created.id}`);
    } catch (x) { setError(friendlyError(x)); setBusy(false); return; }
    setBusy(false);
  }

  const usedExtra = new Set(f.extra.map((e) => e.name.toLowerCase()));
  const freeGroups = m.groups.filter((g) => !usedExtra.has(g.name.toLowerCase()));
  const [custom, setCustom] = useState("");
  const names = (l: MasterItem[], ids: string[]) => l.filter((x) => ids.includes(x.id)).map((x) => x.name).join(", ");
  const count = variantCount(Math.max(1, sizes.length), colours.length);
  const combos = (colours.length ? colours : [""]).flatMap((c) => sizes.map((z) => ({ key: `${c}|${z}`, label: [m.colours.find((x) => x.id === c)?.name, m.sizes.find((x) => x.id === z)?.name].filter(Boolean).join(" · ") })));
  const said = (parts: (string | false | undefined)[], none: string) => parts.filter(Boolean).join(" · ") || none;
  const tax = m.taxes.find((x) => x.id === f.taxRateId);
  const noTax = !f.taxRateId && !f.isService && f.taxKind === "taxable";

  return (
    <Screen title={id ? "Edit product" : "New product"} back={id ? `/product/${id}` : "/catalog"} bar={false} bottom={(
      <View style={{ padding: 12, gap: 8, borderTopWidth: 1, borderTopColor: t.line, backgroundColor: t.surface }}>
        {error ? <View accessibilityRole="alert" style={{ backgroundColor: "#FDECEC", borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10 }}><Txt size={13} weight="600" tone={t.alert}>{error}</Txt></View> : null}
        <View style={{ flexDirection: "row", gap: 10 }}>
          {made && left.length ? <View style={{ flex: 1 }}><Button label={step || "Try photo again"} onPress={() => void retryPhotos()} busy={busy} /></View> : null}
          {made && busy ? null : <View style={{ flex: 1 }}><Button kind={made && left.length ? "ghost" : "primary"} label={made ? "Open product" : step || (busy ? "Saving" : id ? "Save changes" : "Save product")} onPress={() => void save()} busy={busy} /></View>}
          {!id && !made && !busy ? <View style={{ flex: 1 }}><Button kind="ghost" label="Save and new" onPress={() => void save(true)} /></View> : null}
        </View>
      </View>
    )}>
      {saved ? <Note>Product saved. Add the next one.</Note> : null}
      {!id ? <PhotoHero photos={photos} onChange={setPhotos} onAdd={(from) => void addPhoto(from)} /> : null}
      {copy ? <Note>Copy of {product?.name}: colours, widths and prices come along; stock and photos do not.</Note> : null}

      {!only ? (
        <Card>
          <Field label="Product name *" value={f.name} onChangeText={(v) => { set("name", v); if (error && !made) setError(""); }} autoCapitalize="words" maxLength={120} placeholder="Cotton saree" />
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ flex: 1 }}>{money("wholesale", `Sale price${short ? ` per ${short}` : ""}`)}</View>
            <View style={{ flex: 1 }}><Select label="Sold in" value={f.unitId} onChange={(v) => set("unitId", v)} options={[{ value: "", label: "None" }, ...m.units.map((u) => ({ value: u.id, label: String(u.name) }))]} /></View>
          </View>
          <Select label="Category" value={f.categoryId} onChange={pickCategory} options={[{ value: "", label: "None" }, ...m.cats.map((c) => ({ value: c.id, label: cat(c) }))]} />
          {newCat === null ? (
            <Pressable accessibilityRole="button" onPress={() => setNewCat("")} hitSlop={8} style={{ alignSelf: "flex-start", minHeight: 28, justifyContent: "center" }}><Txt size={14} weight="700" tone={t.primary}>+ New category</Txt></Pressable>
          ) : (
            <View style={{ gap: 8 }}>
              <Field label="New category name" value={newCat} onChangeText={setNewCat} autoCapitalize="words" autoFocus maxLength={60} onSubmitEditing={() => void addCategory()} placeholder="Sarees" />
              <View style={{ flexDirection: "row", gap: 8 }}><View style={{ flex: 1 }}><Button label="Add" onPress={() => void addCategory()} disabled={!newCat.trim()} /></View><View style={{ flex: 1 }}><Button kind="ghost" label="Cancel" onPress={() => setNewCat(null)} /></View></View>
            </View>
          )}
          {!id && !f.isService ? (
            <>
              {each ? <Note>Opening stock is typed for each one under Colours and sizes.</Note> : <Field label={`Stock today${short ? ` (${short})` : ""}${count > 1 ? ", for each colour and size" : ""}`} value={openStock} onChangeText={(v) => setOpenStock(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />}
              {m.godowns.length > 1 && (parseAmount(openStock) || each) ? <Select label="In which godown" value={godownId} onChange={setGodownId} options={m.godowns.map((g) => ({ value: g.id, label: g.name }))} /> : null}
            </>
          ) : null}
        </Card>
      ) : null}

      {!only ? <Txt size={13} weight="600" tone={t.muted} style={{ marginTop: 4 }}>More details (optional)</Txt> : null}
      <View style={{ backgroundColor: t.surface, borderWidth: 1, borderColor: t.line, borderRadius: 20, overflow: "hidden" }}>
        {!id ? (
          <FormRow first icon="layers" title="Colours and sizes" value={said([names(m.colours, colours), names(m.sizes, sizes)], "Each one gets its own stock and barcode")} {...row("colours")}>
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
          {sizes.length > 0 && count > 1 && !f.isService ? <Toggle label="Different opening stock for each" hint="Type the stock of every colour and width" value={each} onChange={setEach} /> : null}
          {each && sizes.length > 0 ? combos.map((c) => (
            <View key={c.key} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Txt size={14} weight="600" style={{ flex: 1 }}>{c.label}</Txt><View style={{ width: 110 }}><Field accessibilityLabel={`Stock of ${c.label}`} value={openVals[c.key] ?? ""} onChangeText={(v) => setOpenVals({ ...openVals, [c.key]: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" /></View></View>
          )) : null}
          </FormRow>
        ) : null}
        <FormRow first={!!id} icon="wallet" title={only ? "Prices" : "Other prices"} value={said([!!f.retail && `Retail ₹${f.retail}`, !!f.cost && `Cost ₹${f.cost}`, !!f.lowest && `Lowest ₹${f.lowest}`], "Retail (MRP), purchase cost, lowest allowed")} {...row("prices")}>
          {only ? money("wholesale", "Sale price") : null}{money("retail", "Retail (MRP)")}<Txt size={12} tone={t.muted}>Bills use this price. Leave it empty to use the sale price.</Txt>{money("cost", "Purchase cost")}{money("lowest", "Lowest allowed")}
        </FormRow>
        <FormRow icon="gst" title="GST and HSN" warn={noTax} value={noTax ? "No GST rate: bills will charge no tax" : said([f.taxKind !== "taxable" ? TAX_KINDS.find(([k]) => k === f.taxKind)?.[1] : tax && `GST ${rate(tax)}`, !!f.hsn && `HSN ${f.hsn}`], "Rate and HSN code")} {...row("gst")}>
          <Select label="GST rate" value={f.taxRateId} onChange={(v) => set("taxRateId", v)} options={[{ value: "", label: "None" }, ...m.taxes.map((x) => ({ value: x.id, label: rate(x) }))]} />
          <Field label="HSN code (4, 6 or 8 digits)" value={f.hsn} onChangeText={(v) => set("hsn", v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={8} />
          <Field label="Higher GST above this price (optional)" value={f.slabLimit} onChangeText={(v) => set("slabLimit", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="₹2500" />
          {f.slabLimit ? <Field label="Higher GST rate %" value={f.slabPct} onChangeText={(v) => set("slabPct", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="18" /> : null}
          <Select label="On GST returns" value={f.taxKind} onChange={(v) => set("taxKind", v as ProductForm["taxKind"])} options={TAX_KINDS.map(([value, label]) => ({ value, label }))} />
        </FormRow>
        <FormRow icon="edit" title="Code, vendor and description" value={said([f.designNo, m.vendors.find((v) => v.id === f.vendorId)?.name, f.bigger, f.isService && "Service", f.description], "Code is made from the name if left empty")} {...row("about")}>
          <Field label="Product code (empty = made from the name)" value={f.designNo} onChangeText={(v) => set("designNo", v)} autoCapitalize="characters" maxLength={40} />
          <Select label="Usual vendor" value={f.vendorId} onChange={(v) => set("vendorId", v)} options={[{ value: "", label: "None" }, ...(product?.vendorId && !m.vendors.some((v) => v.id === product.vendorId) ? [{ value: product.vendorId, label: product.vendorName ?? "Vendor" }] : []), ...m.vendors.map((v) => ({ value: v.id, label: v.name }))]} />
          <Field label="Description" value={f.description} onChangeText={(v) => set("description", v)} multiline autoCapitalize="sentences" />
          <Field label="Bigger unit" value={f.bigger} onChangeText={(v) => set("bigger", v)} placeholder="1 thaan = 90 m" autoCapitalize="none" />
          <Toggle label="Service or charge" hint="Freight, packing, stitching: no stock to count" value={f.isService} onChange={(v) => set("isService", v)} />
        </FormRow>
        <FormRow icon="bell" title="Low stock alert" value={said([!!f.alertBelow && `Alert below ${f.alertBelow}`, !!f.reorderTo && `Reorder to ${f.reorderTo}`], "Tell me when stock runs low")} {...row("stock")}>
          <Field label={`Alert below${short ? ` (${short})` : ""}`} value={f.alertBelow} onChangeText={(v) => set("alertBelow", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
          <Field label={`Reorder to${short ? ` (${short})` : ""}`} value={f.reorderTo} onChangeText={(v) => set("reorderTo", v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
        </FormRow>
        <FormRow icon="tag" title="Extra details" value={f.extra.length ? f.extra.map((e) => e.name).join(", ") : "GSM, weight, fabric and more"} {...row("extra")}>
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
        </FormRow>
      </View>
    </Screen>
  );
}
