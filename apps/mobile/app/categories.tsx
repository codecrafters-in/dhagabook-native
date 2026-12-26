import { ArchiveFold } from "../lib/archive-list";
import { useState } from "react";
import { Pressable, View } from "react-native";
import type { CategoryRow, MasterItem, OptionGroup } from "@dhagabook/shared";
import { toArchive } from "../lib/archive-words";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { colourHex } from "../lib/product-colours";
import { Select, SheetFrame } from "../lib/ui-forms";
import { Async, Button, Card, Chips, Field, IconButton, Note, Row, Screen, Txt, go, t } from "../lib/ui";

const SHADES = ["#C62828", "#E91E63", "#F48FB1", "#EF6C00", "#F9A825", "#FFF59D", "#2E7D32", "#2E8B7A", "#00ACC1", "#1565C0", "#1A237E", "#6A1B9A", "#6D4C41", "#C8B08A", "#FFFFFF", "#9E9E9E", "#212121"];

/** Categories (with default GST and HSN) and the choices products can have: colours, widths, extra options. Same calls as the web page. */
export default function Categories() {
  const load = useLoad(async () => {
    const [cats, colours, sizes, groups, taxes] = await Promise.all([api.get<CategoryRow[]>("/categories"), api.get<MasterItem[]>("/masters/colours"), api.get<MasterItem[]>("/masters/sizes"), api.get<OptionGroup[]>("/option-groups"), api.get<MasterItem[]>("/masters/taxes").catch(() => [] as MasterItem[])]);
    return { cats: cats.filter((c) => !c.archived), colours: colours.filter((c) => !c.archived), sizes: sizes.filter((c) => !c.archived), groups, taxes: taxes.filter((x) => !x.archived) };
  });
  const [tab, setTab] = useState<"cats" | "opts">("cats");
  const [edit, setEdit] = useState<CategoryRow | "new" | null>(null);
  const [newOpt, setNewOpt] = useState<{ kind: "colours" | "sizes" | string; title: string } | null>(null);
  const [msg, setMsg] = useState("");
  const guard = async (fn: () => Promise<unknown>) => { setMsg(""); try { await fn(); load.reload(); } catch (x) { setMsg(friendlyError(x)); } };

  return (
    <Screen title="Categories and options" refresh={load} right={<IconButton glyph="plus" label="New category" onPress={() => setEdit("new")} />}>
      <Chips value={tab} onChange={setTab} items={[{ value: "cats", label: "Categories" }, { value: "opts", label: "Colours, widths, options" }]} />
      {msg ? <Note bad>{msg}</Note> : null}
      <Async load={load}>{(d) => {
        const tree = d.cats.filter((c) => !c.parentId);
        const kids = (id: string) => d.cats.filter((c) => c.parentId === id);
        const rate = (id: string | null) => { const x = d.taxes.find((y) => y.id === id); return x ? (x.rate !== undefined ? `${x.rate}%` : x.name) : ""; };
        const catRow = (c: CategoryRow, depth: number, first: boolean): React.ReactNode => (
          <View key={c.id}>
            <Row first={first && depth === 0} title={`${depth ? "- " : ""}${c.name}`} sub={[`${c.products} product${c.products === 1 ? "" : "s"}`, c.defaultHsn && `HSN ${c.defaultHsn}`, rate(c.defaultTaxRateId) && `GST ${rate(c.defaultTaxRateId)}`].filter(Boolean).join(" · ")} onPress={() => setEdit(c)} right="Edit" />
            {kids(c.id).map((k) => catRow(k, depth + 1, false))}
          </View>
        );
        return tab === "cats" ? (
          <>
            <Button label="New category" onPress={() => setEdit("new")} />
            {tree.length === 0 ? <Note>No categories yet.</Note> : <Card>{tree.map((c, i) => catRow(c, 0, i === 0))}</Card>}
            <CatSheet cat={edit} cats={d.cats} taxes={d.taxes} onClose={() => setEdit(null)} onDone={load.reload} />
          </>
        ) : (
          <>
            <OptCard title="Colour" hint="Used by almost every product" items={d.colours.map((c) => ({ id: c.id, name: c.name, hex: c.hex as string | null }))} onAdd={() => setNewOpt({ kind: "colours", title: "Colour" })} onRemove={(id) => void guard(() => api.del(`/masters/colours/${id}`))} />
            <OptCard title="Width" hint="Fabric width or size" items={d.sizes} onAdd={() => setNewOpt({ kind: "sizes", title: "Width" })} onRemove={(id) => void guard(() => api.del(`/masters/sizes/${id}`))} />
            {d.groups.map((g) => <OptCard key={g.id} title={g.name} hint={g.hint} items={g.values} onAdd={() => setNewOpt({ kind: g.id, title: g.name })} onRemove={(id) => void guard(() => api.del(`/option-values/${id}`))} />)}
            <NewOption open={!!newOpt} spec={newOpt} onClose={() => setNewOpt(null)} onDone={load.reload} />
            <NewGroup onDone={load.reload} />
          </>
        );
      }}</Async>
      <ArchiveFold key={tab} kinds={tab === "cats" ? "category" : "colour,size,option,option_value"} onChange={load.reload} />
    </Screen>
  );
}

function OptCard({ title, hint, items, onAdd, onRemove }: { title: string; hint: string; items: { id: string; name: string; hex?: string | null }[]; onAdd: () => void; onRemove: (id: string) => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <Card title={title}>
      {hint ? <Txt size={12} tone={t.muted}>{hint}</Txt> : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {items.map((i) => (
          <Pressable key={i.id} accessibilityRole="button" accessibilityLabel={editing ? `Delete ${i.name}` : i.name} onPress={() => editing && onRemove(i.id)} style={{ minHeight: 40, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1, borderColor: editing ? t.alert : t.line, flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: t.surface }}>
            {i.hex ? <View style={{ width: 14, height: 14, borderRadius: 7, backgroundColor: i.hex, borderWidth: 1, borderColor: t.line }} /> : null}
            <Txt size={13} weight="600" tone={editing ? t.alert : t.ink}>{i.name}{editing ? "  x" : ""}</Txt>
          </Pressable>
        ))}
      </View>
      {editing ? <Note>{`Tap one to delete it. ${toArchive("Products that use it keep it.")}`}</Note> : null}
      <View style={{ flexDirection: "row", gap: 8 }}>
        <View style={{ flex: 1 }}><Button kind="ghost" label={`Add ${title.toLowerCase()}`} onPress={onAdd} /></View>
        {items.length > 0 ? <View style={{ flex: 1 }}><Button kind="ghost" label={editing ? "Done" : "Delete"} onPress={() => setEditing(!editing)} /></View> : null}
      </View>
    </Card>
  );
}

function NewOption({ open, spec, onClose, onDone }: { open: boolean; spec: { kind: string; title: string } | null; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const [hex, setHex] = useState(""), shade = hex || colourHex(name) || "#2E8B7A";
  async function save() {
    if (!spec || !name.trim()) return;
    setBusy(true); setErr("");
    try {
      if (spec.kind === "colours") await api.post("/masters/colours", { name: name.trim(), hex: shade });
      else if (spec.kind === "sizes") await api.post("/masters/sizes", { name: name.trim() });
      else await api.post(`/option-groups/${spec.kind}/values`, { name: name.trim() });
      setName(""); setHex(""); onClose(); onDone();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={open} title={`New ${spec?.title.toLowerCase() ?? ""}`} onClose={onClose}>
      <Field label="Name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={40} autoFocus onSubmitEditing={() => void save()} />
      {spec?.kind === "colours" ? <Swatches value={shade} onChange={setHex} /> : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Add" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
    </SheetFrame>
  );
}

/** The shade shown next to a colour name: guessed from the name, or tapped here. */
function Swatches({ value, onChange }: { value: string; onChange: (hex: string) => void }) {
  const list = SHADES.some((x) => x.toLowerCase() === value.toLowerCase()) ? SHADES : [value, ...SHADES];
  return (
    <View style={{ gap: 8 }}>
      <Txt size={13} weight="600" tone={t.muted}>Shade</Txt>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {list.map((h) => { const on = h.toLowerCase() === value.toLowerCase(); return <Pressable key={h} accessibilityRole="button" accessibilityLabel={`Shade ${h}`} accessibilityState={{ selected: on }} onPress={() => onChange(h)} style={{ width: 44, height: 44, borderRadius: 22, borderWidth: on ? 3 : 1, borderColor: on ? t.primary : t.line, backgroundColor: h }} />; })}
      </View>
    </View>
  );
}

function NewGroup({ onDone }: { onDone: () => void }) {
  const [open, setOpen] = useState(false); const [name, setName] = useState(""); const [hint, setHint] = useState(""); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(""); try { await api.post("/option-groups", { name: name.trim(), hint: hint.trim() }); setName(""); setHint(""); setOpen(false); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); } }
  return (
    <>
      <Button kind="ghost" label="New option (like Shrinkage)" onPress={() => setOpen(true)} />
      <SheetFrame visible={open} title="New option" onClose={() => setOpen(false)}>
        <Field label="Option name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={40} placeholder="Shrinkage" />
        <Field label="Short note" value={hint} onChangeText={setHint} maxLength={80} />
        <Note>Add the choices after creating it. Products pick from them under Extra details.</Note>
        {err ? <Note bad>{err}</Note> : null}
        <Button label="Add option" onPress={() => void save()} busy={busy} disabled={!name.trim()} />
      </SheetFrame>
    </>
  );
}

function CatSheet({ cat, cats, taxes, onClose, onDone }: { cat: CategoryRow | "new" | null; cats: CategoryRow[]; taxes: MasterItem[]; onClose: () => void; onDone: () => void }) {
  const isNew = cat === "new";
  const c = cat && cat !== "new" ? cat : null;
  const [seen, setSeen] = useState<unknown>(null);
  const [name, setName] = useState(""); const [parent, setParent] = useState(""); const [tax, setTax] = useState(""); const [hsn, setHsn] = useState("");
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  if (cat !== seen) { setSeen(cat); setName(c?.name ?? ""); setParent(c?.parentId ?? ""); setTax(c?.defaultTaxRateId ?? ""); setHsn(c?.defaultHsn ?? ""); setErr(""); }
  async function save() {
    if (!name.trim()) return setErr("Type the category name.");
    setBusy(true); setErr("");
    try {
      if (c) await api.patch(`/categories/${c.id}`, { name: name.trim(), defaultTaxRateId: tax || null, defaultHsn: hsn });
      else await api.post("/categories", { name: name.trim(), parentId: parent || null, defaultTaxRateId: tax || null, defaultHsn: hsn });
      onClose(); onDone();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  async function remove() {
    if (!c) return;
    setBusy(true); setErr("");
    try { await api.del(`/masters/categories/${c.id}`); onClose(); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const blocked = !!c && cats.some((k) => k.parentId === c.id);
  return (
    <SheetFrame visible={!!cat} title={isNew ? "New category" : `Edit ${c?.name ?? ""}`} onClose={onClose}>
      <Field label="Category name" value={name} onChangeText={setName} autoCapitalize="words" maxLength={60} />
      {isNew ? <Select label="Inside" value={parent} onChange={setParent} allowEmpty emptyLabel="Nothing, a main category" options={cats.filter((k) => !k.parentId).map((k) => ({ value: k.id, label: k.name }))} placeholder="Nothing, a main category" /> : null}
      <Select label="Default GST rate" value={tax} onChange={setTax} allowEmpty options={taxes.map((x) => ({ value: x.id, label: x.rate !== undefined ? `${x.rate}%` : x.name }))} placeholder="None" />
      <Field label="Default HSN" value={hsn} onChangeText={(v) => setHsn(v.replace(/\D/g, ""))} keyboardType="number-pad" maxLength={8} />
      <Note>New products in this category start with these. Existing products are not changed.</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label={isNew ? "Create category" : "Save"} onPress={() => void save()} busy={busy} />
      {c ? <><Button kind="ghost" label="Show its products" onPress={() => { onClose(); go(`/catalog?cat=${c.id}`); }} /><Button kind="danger" label="Delete category" onPress={() => void remove()} disabled={blocked} /><Note>{blocked ? "Delete the categories inside it first." : toArchive("Its products stay.")}</Note></> : null}
    </SheetFrame>
  );
}
