import { useState } from "react";
import { View } from "react-native";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type ProductPage, type SetInfo } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { inr } from "../lib/format";
import { pickPhotos, uploadPhotoTo } from "../lib/product-photos";
import { ActionSheet, ConfirmSheet } from "../lib/sheets";
import { Select, SheetFrame, Stepper } from "../lib/ui-forms";
import { SearchBar, Thumb } from "../lib/ui-items";
import { Async, Badge, Button, Chips, Empty, Field, IconButton, Note, Row, Screen, Txt, t } from "../lib/ui";

type Tab = "set" | "bundle";
/** What one bundle costs: the price typed on it, or its pieces at their price (custom pieces included). */
const priceOf = (b: BundleInfo): number => b.price ?? Math.round((b.items.reduce((a, i) => a + i.price * i.qty, 0) + (b.extra ?? []).reduce((a, x) => a + x.price * x.qty, 0)) * 100) / 100;
const contentsOf = (b: BundleInfo): string => { const cols = [...new Set(b.items.map((i) => i.colour).filter(Boolean))], sz = [...new Set(b.items.map((i) => i.size))]; return `${cols.join(", ")}${cols.length ? " · " : ""}${sz.join(", ")} · ${b.items.reduce((a, i) => a + i.qty, 0)} pcs`; };

/** Sets (the pieces of a design set, with the bundles made from them) and bundles (pieces packed and sold as one), as on the web Sets and bundles page. */
export default function Bundles() {
  const [tab, setTab] = useState<Tab>("set");
  const [q, setQ] = useState(""); const dq = useDebounced(q).trim().toLowerCase();
  const [gf, setGf] = useState("");
  const godowns = useLoad(() => api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)));
  const data = useLoad(async () => ({ sets: await api.get<SetInfo[]>("/sets"), bundles: await api.get<BundleInfo[]>("/bundles") }));
  const [make, setMake] = useState(false);
  const [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null);
  const [menuB, setMenuB] = useState<BundleInfo | null>(null); const [menuS, setMenuS] = useState<SetInfo | null>(null); const [goneS, setGoneS] = useState<SetInfo | null>(null);
  const [gone, setGone] = useState<BundleInfo | null>(null);
  const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  const gl = godowns.data ?? [];
  const fail = (x: unknown) => { setBad(true); setMsg(friendlyError(x)); };

  async function photo(b: BundleInfo) {
    try { const r = await pickPhotos("gallery"); if (r?.[0]) { await uploadPhotoTo(`/bundles/${b.id}/image`, r[0]); data.reload(); } } catch (x) { fail(x); }
  }

  return (
    <Screen title="Sets and bundles" back="/menu" refresh={data} right={tab === "bundle" ? <IconButton glyph="plus" label="New bundle" onPress={() => setMake(true)} /> : undefined}>
      <Chips value={tab} onChange={setTab} items={[{ value: "set", label: "Sets" }, { value: "bundle", label: "Bundles" }]} />
      <SearchBar value={q} onChange={setQ} placeholder={tab === "set" ? "Search set or piece" : "Search bundle or design"} />
      {tab === "bundle" && gl.length > 1 ? <Select label="Godown" value={gf} onChange={setGf} allowEmpty emptyLabel="All godowns" placeholder="All godowns" options={gl.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      <Async load={data}>{({ sets, bundles }) => {
        if (tab === "set") {
          const rows = sets.filter((x) => !x.archived && (!dq || `${x.name} ${x.pieces.map((p) => p.name).join(" ")}`.toLowerCase().includes(dq)));
          return rows.length === 0 ? <Empty title="No sets yet" hint="Make a set on the web: pick its pieces, colors and sizes, and its bundles are made for you." /> : rows.map((x, i) => (
            <Row key={x.id} first={i === 0} onPress={() => setMenuS(x)} title={x.name} sub={x.pieces.map((p) => `${p.name}${p.qty > 1 ? ` x${p.qty}` : ""}`).join(" + ")}
              right={x.rule === "none" ? "No bundle" : `${x.bundles} ${x.bundles === 1 ? "bundle" : "bundles"}`} rightSub={`${x.made} made · ₹${inr(x.pieces.reduce((a, p) => a + p.price * p.qty, 0))} a set`} />
          ));
        }
        const rows = bundles.filter((b) => !b.archived && (!dq || `${b.name} ${b.designNo}`.toLowerCase().includes(dq)) && (!gf || b.onHand.some((o) => o.godownId === gf)));
        return rows.length === 0 ? <Empty title="No bundles yet" hint="Make a set and its bundles are made for you." /> : rows.map((b, i) => {
          const made = b.onHand.reduce((a, o) => a + o.qty, 0);
          return <Row key={b.id} first={i === 0} onPress={() => setMenuB(b)} lead={<Thumb uri={b.thumbUrl} size={48} />} title={b.name} sub={contentsOf(b)} right={`${made} ready`} rightSub={`₹${inr(priceOf(b))}`} />;
        });
      }}</Async>

      <ActionSheet visible={!!menuB} onClose={() => setMenuB(null)} title={menuB?.name} actions={menuB ? [
        { label: "Make bundles", onPress: () => setMove({ b: menuB, kind: "make" }) }, { label: "Open bundles", onPress: () => setMove({ b: menuB, kind: "open" }) },
        { label: menuB.imageUrl ? "Change photo" : "Add photo", onPress: () => void photo(menuB) }, { label: "Move to Drafts", danger: true, onPress: () => setGone(menuB) },
      ] : []} />
      <ActionSheet visible={!!menuS} onClose={() => setMenuS(null)} title={menuS?.name} actions={menuS ? [
        ...(menuS.bundles > 0 ? [{ label: "See its bundles", onPress: () => { setQ(menuS.name); setTab("bundle"); } }] : []), { label: "Move to Drafts", danger: true, onPress: () => setGoneS(menuS) },
      ] : []} />
      <ConfirmSheet visible={!!goneS} onClose={() => setGoneS(null)} title={`Move ${goneS?.name ?? ""} to Drafts?`} message="The set and its bundles go to Drafts on the web, where you can restore them. Stock stays as it is." confirmLabel="Move to Drafts" onConfirm={async () => { await api.patch(`/sets/${goneS!.id}`, { archived: true }).then(data.reload, fail); }} />
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Move ${gone?.name ?? ""} to Drafts?`} message="It goes to Drafts on the web, where you can restore it. Pieces already in stock stay as they are." confirmLabel="Move to Drafts" onConfirm={async () => { await api.patch(`/bundles/${gone!.id}`, { archived: true }); data.reload(); }} />
      <MakeBundle visible={make} onClose={() => setMake(false)} onDone={() => { setMake(false); setTab("bundle"); data.reload(); }} />
      <Move m={move} godowns={gl} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setBad(false); setMsg(m); data.reload(); }} />
    </Screen>
  );
}

type BKind = "colour" | "size" | "mix";
function MakeBundle({ visible, onClose, onDone }: { visible: boolean; onClose: () => void; onDone: () => void }) {
  const [name, setName] = useState(""); const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [prod, setProd] = useState<ProductDetail | null>(null); const [kind, setKind] = useState<BKind>("colour"); const [fixed, setFixed] = useState("");
  const [qty, setQty] = useState<Record<string, number>>({});
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const found = useLoad(() => (visible && !prod && dq ? api.get<ProductPage>("/products", { q: dq, limit: 8 }).then((p) => p.items) : Promise.resolve([])), [dq, prod, visible]);
  const live = (prod?.variants ?? []).filter((v) => !v.archived);
  const colours = [...new Map(live.map((v) => [v.colourId ?? "", v.colour ?? "No colour"]))];
  const sizes = [...new Map(live.map((v) => [v.sizeId, v.size]))];
  const rows = live.filter((v) => (kind === "mix" ? true : kind === "colour" ? (v.colourId ?? "") === fixed : v.sizeId === fixed));
  const key = (v: (typeof live)[number]) => (kind === "colour" ? v.sizeId : kind === "size" ? v.colourId ?? "" : `${v.colourId ?? ""}|${v.sizeId}`);
  const lab = (v: (typeof live)[number]) => (kind === "colour" ? v.size : kind === "size" ? v.colour ?? "No colour" : `${v.colour ?? "No colour"} ${v.size}`);
  const pick = (k: BKind, d: ProductDetail | null = prod) => { setKind(k); setQty({}); const l = (d?.variants ?? []).filter((v) => !v.archived)[0]; setFixed(k === "mix" ? "" : k === "colour" ? l?.colourId ?? "" : l?.sizeId ?? ""); };
  const total = rows.reduce((a, v) => a + (qty[key(v)] ?? 0), 0);
  async function save() {
    const items = rows.filter((v) => (qty[key(v)] ?? 0) > 0).map((v) => ({ sizeId: v.sizeId, colourId: kind === "colour" ? null : v.colourId ?? null, qty: Math.floor(qty[key(v)]!) }));
    if (!prod || !name.trim()) return setErr("Enter a name and choose a design.");
    if (!items.length) return setErr("Add the pieces for at least one line.");
    setBusy(true); setErr("");
    try { await api.post("/bundles", { name: name.trim(), productId: prod.id, colourId: kind === "colour" ? fixed || null : null, items }); setName(""); setProd(null); setQty({}); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title="Make bundle" onClose={onClose}>
      <Field label="Bundle name" value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" />
      {prod ? <Row first title={`${prod.designNo} · ${prod.name}`} sub="Tap to change design" onPress={() => { setProd(null); setQty({}); }} /> : <>
        <SearchBar value={q} onChange={setQ} placeholder="Search a design" />
        {(found.data ?? []).map((p) => <Row key={p.id} title={`${p.designNo} · ${p.name}`} onPress={() => { void api.get<ProductDetail>(`/products/${p.id}`).then((d) => { setProd(d); pick(kind, d); }, (x) => setErr(friendlyError(x))); }} />)}
      </>}
      {prod ? <Chips<BKind> value={kind} onChange={(k) => pick(k)} items={[{ value: "colour", label: "One colour, all sizes" }, { value: "size", label: "One size, all colours" }, { value: "mix", label: "Mix" }]} /> : null}
      {prod && kind === "colour" ? <Select label="Colour" value={fixed} onChange={(v) => { setFixed(v); setQty({}); }} options={colours.map(([id, n]) => ({ value: id, label: n }))} /> : null}
      {prod && kind === "size" ? <Select label="Size" value={fixed} onChange={(v) => { setFixed(v); setQty({}); }} options={sizes.map(([id, n]) => ({ value: id, label: n }))} /> : null}
      {rows.map((v) => <View key={key(v)} style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}><Txt size={14} weight="600" style={{ flexShrink: 1 }}>{lab(v)}</Txt><Stepper value={qty[key(v)] ?? 0} onChange={(n) => setQty({ ...qty, [key(v)]: Math.floor(n) })} /></View>)}
      {rows.length > 0 ? <Note>{total} pieces in one bundle. Leave a line at 0 to skip it. When you sell, you only type how many bundles.</Note> : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Create bundle" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}

function Move({ m, godowns, onClose, onDone }: { m: { b: BundleInfo; kind: "make" | "open" } | null; godowns: MasterItem[]; onClose: () => void; onDone: (msg: string) => void }) {
  const [g, setG] = useState(""); const [n, setN] = useState(1); const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const gid = g || godowns[0]?.id || "";
  const prod = useLoad(() => (m && m.kind === "make" ? Promise.all([...new Set(m.b.items.map((i) => i.productId))].map((id) => api.get<ProductDetail>(`/products/${id}`))) : Promise.resolve(null)), [m?.b.id, m?.kind]);
  async function save() {
    setBusy(true); setErr("");
    try { await api.post(`/bundles/${m!.b.id}/${m!.kind}`, { godownId: gid, count: Math.floor(n) }); onDone(`${m!.kind === "make" ? "Made" : "Opened"} ${n} x ${m!.b.name}.`); setN(1); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={!!m} title={m ? `${m.kind === "make" ? "Make" : "Open"} ${m.b.name}` : ""} onClose={onClose}>
      {godowns.length > 1 ? <Select label="Godown" value={gid} onChange={setG} options={godowns.map((x) => ({ value: x.id, label: x.name }))} /> : null}
      <Txt size={13} weight="600" tone={t.muted}>Number of bundles</Txt>
      <Stepper value={n} onChange={(v) => setN(Math.max(1, Math.floor(v)))} min={1} />
      {m?.kind === "make" && prod.data ? m.b.items.map((it, k) => {
        const v = prod.data!.find((d) => d.id === it.productId)?.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null) && !x.archived);
        const need = it.qty * n;
        return <View key={k} style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt size={13}>{bundlePart(m.b, it)}: needs {need}</Txt>{v ? <Badge tone={v.stock < need ? "warn" : "good"} label={v.stock < need ? `short by ${need - v.stock}` : `${v.stock} in stock`} /> : null}</View>;
      }) : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label={m?.kind === "make" ? "Make" : "Open"} onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
