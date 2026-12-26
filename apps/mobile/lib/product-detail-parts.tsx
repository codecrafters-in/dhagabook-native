import { useState } from "react";
import { Image, Pressable, View } from "react-native";
import type { ImageInfo, MasterItem, ProductDetail, ProductMoveRow } from "@dhagabook/shared";
import { useAccess } from "./access";
import { toArchive } from "./archive-words";
import { api } from "./client";
import { useLoad } from "./hooks";
import { friendlyError } from "./errors";
import { parseAmount } from "./forms";
import { colourHex } from "./product-colours";
import { meters, shortDate } from "./format";
import { SLOTS } from "./product-logic";
import { pickPhotos, uploadProductPhoto } from "./product-photos";
import { ActionSheet, ConfirmSheet } from "./sheets";
import { SheetFrame } from "./ui-forms";
import { BottomSheet, EditCard, MultiChips, Select, Thumb, imgUrl } from "./ui-items";
import { Async, Button, Field, Note, Txt, go, t } from "./ui";

/** Photo slots: tap a tile to take, choose, replace or remove that photo. The Front photo is the main one. */
export function PhotoStrip({ p, onChange }: { p: ProductDetail; onChange: () => void }) {
  const [slot, setSlot] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const slotOf = (k: string): ImageInfo | undefined => p.images.find((i) => i.slot === k);
  const [view, setView] = useState<string | null>(null);
  const main = p.images.find((i) => i.id === view) ?? slotOf("front") ?? p.images[0];

  async function add(source: "camera" | "gallery") {
    const k = slot!; setError("");
    try {
      const r = await pickPhotos(source);
      if (!r?.[0]) return;
      setBusy(true);
      const old = slotOf(k);
      await uploadProductPhoto(p.id, r[0], { slot: k });
      if (old) await api.del(`/images/${old.id}`).catch(() => undefined);
      onChange();
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  async function remove() {
    const old = slotOf(slot!); if (!old) return;
    setBusy(true); setError("");
    try { await api.del(`/images/${old.id}`); setView(null); onChange(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  const label = SLOTS.find(([k]) => k === slot)?.[1] ?? "";
  return (
    <View style={{ gap: 8 }}>
      <Pressable accessibilityLabel={main ? "Main photo" : "Add a photo"} onPress={() => setSlot(main?.slot || "front")} style={{ height: 220, borderRadius: 18, overflow: "hidden", backgroundColor: t.chartBar, alignItems: "center", justifyContent: "center" }}>
        {main ? <Image source={{ uri: imgUrl(main.url) ?? "" }} style={{ width: "100%", height: "100%" }} resizeMode="cover" accessibilityIgnoresInvertColors /> : <Txt tone={t.muted} weight="600">{busy ? "Uploading..." : "No photo yet. Tap to take one"}</Txt>}
      </Pressable>
      <View style={{ flexDirection: "row", gap: 8 }}>
        {SLOTS.map(([k, name]) => {
          const i = slotOf(k);
          return (
            <Pressable key={k} accessibilityLabel={i ? `${name} photo` : `Add ${name} photo`} onPress={() => (i && view !== i.id ? setView(i.id) : setSlot(k))} onLongPress={() => setSlot(k)} style={{ flex: 1, gap: 4, alignItems: "center" }}>
              <View style={{ width: "100%", aspectRatio: 1, borderRadius: 12, overflow: "hidden", backgroundColor: t.chartBar, borderWidth: main?.id === i?.id && i ? 2 : 1, borderColor: main?.id === i?.id && i ? t.primary : t.line, alignItems: "center", justifyContent: "center" }}>
                {i ? <Image source={{ uri: imgUrl(i.thumbUrl) ?? "" }} style={{ width: "100%", height: "100%" }} accessibilityIgnoresInvertColors /> : <Txt size={22} tone={t.muted}>+</Txt>}
              </View>
              <Txt size={11} tone={t.muted}>{name}</Txt>
            </Pressable>
          );
        })}
      </View>
      <Txt size={12} tone={t.muted}>Tap a tile to view; tap the big photo or press and hold a tile to take, choose, replace or remove.</Txt>
      {error ? <Note bad>{error}</Note> : null}
      <ActionSheet visible={slot !== null} onClose={() => setSlot(null)} title={`${label} photo`} actions={[
        { label: "Take photo", onPress: () => void add("camera") },
        { label: slot && slotOf(slot) ? "Choose another from gallery" : "Choose from gallery", onPress: () => void add("gallery") },
        ...(slot && slotOf(slot) ? [{ label: "Remove photo", danger: true, onPress: () => void remove() }] : []),
      ]} />
    </View>
  );
}

/** One photo for every colour: it is the picture shown when that colour is picked on a bill (as on web). */
export function ColourPhotos({ p, onChange }: { p: ProductDetail; onChange: () => void }) {
  const canEdit = useAccess().can("products", "edit"), [pick, setPick] = useState<{ id: string; name: string } | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const colours = [...new Map(p.variants.filter((v) => !v.archived && v.colourId).map((v) => [v.colourId!, v.colour ?? "Colour"])).entries()];
  const of = (id: string) => p.images.find((i) => i.colourId === id);
  if (!colours.length) return null;
  const run = async (fn: () => Promise<unknown>) => { setBusy(true); setError(""); try { await fn(); onChange(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); } };
  const add = (id: string, from: "camera" | "gallery") => run(async () => { const r = await pickPhotos(from); if (!r?.[0]) return; const old = of(id); await uploadProductPhoto(p.id, r[0], { colourId: id }); if (old) await api.del(`/images/${old.id}`).catch(() => undefined); });
  const old = pick ? of(pick.id) : undefined;
  return (
    <EditCard title="Photo of each colour">
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {colours.map(([id, name]) => (
          <Pressable key={id} accessibilityRole="button" accessibilityLabel={`${name} photo`} disabled={!canEdit || busy} onPress={() => setPick({ id, name })} style={{ width: 72, gap: 4, alignItems: "center" }}>
            {of(id) ? <Thumb uri={of(id)!.thumbUrl} size={72} radius={14} /> : <View style={{ width: 72, height: 72, borderRadius: 14, borderWidth: 1, borderColor: t.line, backgroundColor: t.chartBar, alignItems: "center", justifyContent: "center" }}><Txt size={22} tone={t.muted}>+</Txt></View>}
            <Txt size={12} lines={1} tone={t.muted}>{name}</Txt>
          </Pressable>
        ))}
      </View>
      <Note>{busy ? "Working on the photo" : "Shown when you pick this colour on a bill or order."}</Note>
      {error ? <Note bad>{error}</Note> : null}
      <ActionSheet visible={!!pick} onClose={() => setPick(null)} title={`${pick?.name ?? ""} photo`} actions={pick ? [
        { label: "Take photo", onPress: () => void add(pick.id, "camera") }, { label: "Choose from gallery", onPress: () => void add(pick.id, "gallery") },
        ...(old ? [{ label: "Remove photo", danger: true, onPress: () => void run(() => api.del(`/images/${old.id}`)) }] : []),
      ] : []} />
    </EditCard>
  );
}

/** Colour x width stock list with SKU and barcode, plus add colour / add width. */
export function VariantsCard({ p, short, onChange }: { p: ProductDetail; short: string; onChange: () => void }) {
  const [sheet, setSheet] = useState<"colour" | "width" | null>(null);
  const [vmenu, setVmenu] = useState<string | null>(null);
  const vs = p.variants.filter((x) => !x.archived), [drop, setDrop] = useState<ProductDetail["variants"][number] | null>(null);
  const low = (stock: number) => p.alertBelow > 0 && stock < p.alertBelow;
  const v = vs.find((x) => x.id === vmenu);
    return (
    <EditCard title={`Colours and sizes (${vs.length})`}>
      {vs.length === 0 ? <Note>No colours or widths yet.</Note> : vs.map((x) => (
        <Pressable key={x.id} accessibilityRole="button" onPress={() => setVmenu(x.id)} style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: t.line}}>
          <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: x.colourHex ?? t.chartBar, borderWidth: 1, borderColor: t.line }} />
          <View style={{ flex: 1 }}>
            <Txt size={14} weight="600">{[x.colour ?? "No colour", x.size].join(" · ")}</Txt>
            <Txt size={11} tone={t.muted}>{x.sku} · {x.ean13}</Txt>
          </View>
          {p.trackStock !== false ? <Txt size={14} weight="700" tone={low(x.stock) ? t.alert : t.ink}>{meters(x.stock).replace(" m", short ? ` ${short}` : "")}{low(x.stock) ? " low" : ""}</Txt> : null}
        </Pressable>
      ))}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Button kind="ghost" label="Add colour" onPress={() => setSheet("colour")} /></View>
        <View style={{ flex: 1 }}><Button kind="ghost" label="Add width" onPress={() => setSheet("width")} /></View>
      </View>
      <ActionSheet visible={!!v} onClose={() => setVmenu(null)} title={v ? `${v.colour ?? ""} ${v.size}`.trim() : ""} actions={v ? [
        ...(p.trackStock !== false ? [{ label: "Adjust stock", onPress: () => go(`/product/adjust?id=${p.id}`) }] : []),
        { label: "Delete", danger: true, onPress: () => setDrop(v) },
      ] : []} />
      <ConfirmSheet visible={!!drop} onClose={() => setDrop(null)} title={`Delete ${[drop?.colour, drop?.size].filter(Boolean).join(" ")}?`} message={toArchive("Old bills keep it.")} confirmLabel="Delete" onConfirm={async () => { await api.del(`/variants/${drop!.id}`); onChange(); }} />
      <AddColour p={p} short={short} visible={sheet === "colour"} onClose={() => setSheet(null)} onDone={onChange} />
      <AddWidth p={p} visible={sheet === "width"} onClose={() => setSheet(null)} onDone={onChange} />
    </EditCard>
  );
}

function AddColour({ p, short, visible, onClose, onDone }: { p: ProductDetail; short: string; visible: boolean; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(""), [code, setCode] = useState("");
  const [open, setOpen] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const widths = [...new Map(p.variants.filter((v) => !v.archived).map((v) => [v.sizeId, v.size])).entries()];
  async function go() {
    if (!name.trim()) return setError("Type the colour name.");
    setBusy(true); setError("");
    try {
      const have = (await api.get<MasterItem[]>("/masters/colours")).find((c) => c.name.toLowerCase() === name.trim().toLowerCase());
      const colourId = have?.id ?? (await api.post<MasterItem>("/masters/colours", { name: name.trim(), hex: colourHex(name) ?? "#2E8B7A" })).id;
      const res = await api.post<ProductDetail>(`/products/${p.id}/matrix`, { colourIds: [colourId], colourCode: code.trim() || undefined });
      const lines = res.variants.filter((v) => v.colourId === colourId && parseAmount(open[v.sizeId] ?? "")).map((v) => ({ variantId: v.id, qty: parseAmount(open[v.sizeId] ?? "")! }));
      if (lines.length) { const g = (await api.get<MasterItem[]>("/masters/godowns")).find((x) => !x.archived); if (g) await api.post("/stock/adjust", { godownId: g.id, note: `Opening stock, ${name.trim()}`, lines }); }
      setName(""); setCode(""); setOpen({}); onClose(); onDone();
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Add a colour" onClose={onClose} footer={<Button label="Add colour" onPress={() => void go()} busy={busy} disabled={!name.trim()} />}>
      <Field label="Colour name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={60} />
      <Field label="Short code (optional)" value={code} onChangeText={setCode} maxLength={10} autoCapitalize="characters" />
      {widths.length > 0 ? <><Txt size={13} weight="600" tone={t.muted}>Opening stock{short ? ` in ${short}` : ""}</Txt>{widths.map(([w, label]) => <Field key={w} label={label} value={open[w] ?? ""} onChangeText={(v) => setOpen({ ...open, [w]: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" />)}</> : null}
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}

function AddWidth({ p, visible, onClose, onDone }: { p: ProductDetail; visible: boolean; onClose: () => void; onDone: () => void }) {
  const sizes = useLoad(() => api.get<MasterItem[]>("/masters/sizes"), [visible]);
  const [pick, setPick] = useState(""), [name, setName] = useState("");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const used = new Set(p.variants.map((v) => v.sizeId));
  async function go() {
    setBusy(true); setError("");
    try {
      const typed = name.trim();
      const id = typed ? ((sizes.data ?? []).find((s) => s.name.toLowerCase() === typed.toLowerCase())?.id ?? (await api.post<MasterItem>("/masters/sizes", { name: typed })).id) : pick;
      if (!id) throw new Error("Choose a width or type a new one.");
      await api.post(`/products/${p.id}/matrix`, { sizeIds: [id] });
      setName(""); setPick(""); onClose(); onDone();
    } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <BottomSheet visible={visible} title="Add a width" onClose={onClose} footer={<Button label="Add width" onPress={() => void go()} busy={busy} disabled={!pick && !name.trim()} />}>
      <Async load={sizes}>{(all) => <MultiChips items={all.filter((s) => !s.archived && !used.has(s.id)).map((s) => ({ value: s.id, label: s.name }))} picked={pick ? [pick] : []} onChange={(v) => { setPick(v[v.length - 1] ?? ""); setName(""); }} />}</Async>
      <Field label="Or a new width" value={name} onChangeText={(v) => { setName(v); setPick(""); }} placeholder="60 inch" />
      <Note>Every colour gets this width, with zero stock.</Note>
      {error ? <Note bad>{error}</Note> : null}
    </BottomSheet>
  );
}

/** Price lists: the price of this product in each list, edited here and saved together. */
export function PriceLists({ id }: { id: string }) {
  const load = useLoad(() => api.get<{ id: string; name: string; priceCode: string; price: number | null }[]>(`/products/${id}/pricelists`), [id]);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState(""), [bad, setBad] = useState(false), [busy, setBusy] = useState(false);
  const canAdd = useAccess().can("products", "create"), [add, setAdd] = useState(false), [name, setName] = useState(""), [code, setCode] = useState("");
  async function create() {
    setBusy(true); setMsg("");
    try { await api.post("/pricelists", { name: name.trim(), priceCode: code.trim() }); setName(""); setCode(""); setAdd(false); setBad(false); setMsg("Price list added. Type this product's price in it."); load.reload(); } catch (x) { setBad(true); setMsg(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <EditCard title="Price lists">
      <Async load={load}>{(lists) => lists.length === 0 ? <Note>No price lists yet. Make one for wholesale parties, agents or a festival offer.</Note> : (
        <>
          {lists.map((l) => <Field key={l.id} label={`${l.name}${l.priceCode ? ` (${l.priceCode})` : ""}`} value={vals[l.id] ?? (l.price === null ? "" : String(l.price))} onChangeText={(v) => setVals({ ...vals, [l.id]: v.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="Not set" />)}
          <Button kind="ghost" label="Save list prices" busy={busy} disabled={!lists.some((l) => vals[l.id] !== undefined && vals[l.id] !== "" && Number(vals[l.id]) !== l.price)} onPress={() => {
            setBusy(true); setMsg("");
            void (async () => { try { for (const l of lists) { const v = vals[l.id]; if (v !== undefined && v !== "" && Number(v) !== l.price) await api.put(`/pricelists/${l.id}/items`, { items: [{ productId: id, price: Number(v) }] }); } setVals({}); setBad(false); setMsg("Prices saved."); load.reload(); } catch (x) { setBad(true); setMsg(friendlyError(x)); } finally { setBusy(false); } })();
          }} />
        </>
      )}</Async>
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      {canAdd ? <Button kind="ghost" icon="plus" label="New price list" onPress={() => { setMsg(""); setAdd(true); }} /> : null}
      <SheetFrame visible={add} title="New price list" onClose={() => setAdd(false)}>
        <Field label="Name" value={name} onChangeText={setName} maxLength={60} autoCapitalize="words" placeholder="Agent rate" />
        <Field label="Label code (optional)" value={code} onChangeText={setCode} maxLength={20} autoCapitalize="characters" />
        <Note>The code is printed on tags instead of the price.</Note>
        {bad && msg ? <Note bad>{msg}</Note> : null}
        <Button label="Add price list" onPress={() => void create()} busy={busy} disabled={!name.trim()} />
      </SheetFrame>
    </EditCard>
  );
}

/** Newest stock movements of this product. */
export function Movements({ id }: { id: string }) {
  const [g, setG] = useState("");
  const [shown, setShown] = useState(false);
  const gl = useLoad(() => (shown ? api.get<MasterItem[]>("/masters/godowns").then((x) => x.filter((y) => !y.archived)) : Promise.resolve([] as MasterItem[])), [shown]);
  const godowns = gl.data ?? [];
  const load = useLoad(() => (shown ? api.get<ProductMoveRow[]>(`/stock/product-moves/${id}${g ? `?godownId=${g}` : ""}`) : Promise.resolve([] as ProductMoveRow[])), [id, g, shown]);
  return (
    <EditCard title="Stock movements">
      {!shown ? <Button kind="ghost" label="Show movements" onPress={() => setShown(true)} /> : (
        <>
          {godowns.length > 1 ? <Select label="Godown" value={g} onChange={setG} options={[{ value: "", label: "All godowns" }, ...godowns.map((x) => ({ value: x.id, label: x.name }))]} /> : null}
          <Async load={load}>{(rows) => rows.length === 0 ? <Note>No movements yet.</Note> : rows.slice(0, 30).map((m) => (
            <View key={m.id} style={{ flexDirection: "row", gap: 10, minHeight: 48, borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 6, alignItems: "center" }}>
              <View style={{ flex: 1 }}><Txt size={13} weight="600">{m.kind.replace("_", " ")}{m.docNo ? ` · ${m.docNo}` : ""}</Txt><Txt size={11} tone={t.muted}>{shortDate(m.at.slice(0, 10), true)} · {m.item} · {m.godown}</Txt></View>
              <View style={{ alignItems: "flex-end" }}><Txt size={14} weight="700" tone={m.qty < 0 ? t.alert : t.ink}>{m.qty > 0 ? "+" : ""}{m.qty}</Txt><Txt size={11} tone={t.muted}>bal {m.balance}</Txt></View>
            </View>
          ))}</Async>
        </>
      )}
    </EditCard>
  );
}
