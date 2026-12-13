import { useState } from "react";
import { View } from "react-native";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type ProductPage, type RollRow, type StockVariantHit } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { parseAmount } from "../lib/forms";
import { inr } from "../lib/format";
import { pickPhotos, uploadPhotoTo } from "../lib/product-photos";
import { ActionSheet, ConfirmSheet } from "../lib/sheets";
import { Select, SheetFrame, Stepper } from "../lib/ui-forms";
import { SearchBar, Thumb, Toggle } from "../lib/ui-items";
import { Async, Badge, Button, Chips, Empty, Field, IconButton, Note, Row, Screen, Txt, t } from "../lib/ui";

type Tab = "bundle" | "roll" | "cut";

/** Bundles (a set of pieces sold as one), rolls (thaan) and cut pieces, as on the web Bundles and rolls page. */
export default function Bundles() {
  const [tab, setTab] = useState<Tab>("bundle");
  const [q, setQ] = useState(""); const dq = useDebounced(q).trim().toLowerCase();
  const [gf, setGf] = useState(""); const [free, setFree] = useState(false);
  const godowns = useLoad(() => api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)));
  const data = useLoad(async () => ({ rolls: await api.get<RollRow[]>("/rolls"), bundles: await api.get<BundleInfo[]>("/bundles") }));
  const [make, setMake] = useState(false); const [addRoll, setAddRoll] = useState(false);
  const [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null);
  const [menuB, setMenuB] = useState<BundleInfo | null>(null); const [menuR, setMenuR] = useState<RollRow | null>(null);
  const [gone, setGone] = useState<BundleInfo | null>(null); const [promise, setPromise] = useState<RollRow | null>(null);
  const [msg, setMsg] = useState(""); const [bad, setBad] = useState(false);
  const gl = godowns.data ?? [];
  const fail = (x: unknown) => { setBad(true); setMsg(friendlyError(x)); };
  const setStatus = (r: RollRow, status: string, promisedTo = "") => api.patch(`/rolls/${r.id}`, { status, promisedTo }).then(data.reload, fail);

  async function photo(b: BundleInfo) {
    try { const r = await pickPhotos("gallery"); if (r?.[0]) { await uploadPhotoTo(`/bundles/${b.id}/image`, r[0]); data.reload(); } } catch (x) { fail(x); }
  }

  return (
    <Screen title="Bundles and rolls" back="/menu" refresh={data} right={<IconButton glyph="plus" label={tab === "bundle" ? "Make bundle" : tab === "roll" ? "Add roll" : "Add cut piece"} onPress={() => (tab === "bundle" ? setMake(true) : setAddRoll(true))} />}>
      <Chips value={tab} onChange={setTab} items={[{ value: "bundle", label: "Bundles" }, { value: "roll", label: "Rolls" }, { value: "cut", label: "Cut pieces" }]} />
      <SearchBar value={q} onChange={setQ} placeholder="Search roll, bundle or product" />
      {gl.length > 1 ? <Select label="Godown" value={gf} onChange={setGf} allowEmpty emptyLabel="All godowns" placeholder="All godowns" options={gl.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      {tab !== "bundle" ? <Toggle label="Free only" hint="Hide promised and sold rolls" value={free} onChange={setFree} /> : null}
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      <Async load={data}>{({ rolls, bundles }) => {
        if (tab === "bundle") {
          const rows = bundles.filter((b) => !b.archived && (!dq || `${b.name} ${b.designNo}`.toLowerCase().includes(dq)) && (!gf || b.onHand.some((o) => o.godownId === gf)));
          return rows.length === 0 ? <Empty title="No bundles yet" hint="Make a set of pieces you sell as one." action={undefined} /> : rows.map((b, i) => {
            const made = b.onHand.reduce((a, o) => a + o.qty, 0);
            return <Row key={b.id} first={i === 0} onPress={() => setMenuB(b)} lead={<Thumb uri={b.thumbUrl} size={48} />} title={b.name} sub={`${b.designNo} · ${b.items.map((it) => `${bundlePart(b, it)} x ${it.qty}`).join(", ")}`} right={`${made}`} rightSub="made" />;
          });
        }
        const rows = rolls.filter((r) => r.kind === tab && (!dq || `${r.number} ${r.name} ${r.colour ?? ""}`.toLowerCase().includes(dq)) && (!gf || r.godownId === gf) && (!free || r.status === "free"));
        return rows.length === 0 ? <Empty title={tab === "roll" ? "No rolls yet" : "No cut pieces yet"} hint="Add one to give it its own label." /> : rows.map((r, i) => (
          <Row key={r.id} first={i === 0} onPress={() => setMenuR(r)} title={`${r.number} · ${r.name}`} sub={`${r.colour ?? ""} ${r.size} · ${r.godown}`.trim()}
            right={`${inr(r.length)} m`} rightSub={r.status === "free" ? "Free" : r.status === "promised" ? `Promised${r.promisedTo ? ` to ${r.promisedTo}` : ""}` : "Sold"} />
        ));
      }}</Async>

      <ActionSheet visible={!!menuB} onClose={() => setMenuB(null)} title={menuB?.name} actions={menuB ? [
        { label: "Make bundles", onPress: () => setMove({ b: menuB, kind: "make" }) }, { label: "Open bundles", onPress: () => setMove({ b: menuB, kind: "open" }) },
        { label: menuB.imageUrl ? "Change photo" : "Add photo", onPress: () => void photo(menuB) }, { label: "Delete", danger: true, onPress: () => setGone(menuB) },
      ] : []} />
      <ActionSheet visible={!!menuR} onClose={() => setMenuR(null)} title={menuR?.number} actions={menuR ? [
        ...(menuR.status !== "free" ? [{ label: "Mark as free", onPress: () => void setStatus(menuR, "free") }] : []),
        ...(menuR.status !== "promised" ? [{ label: "Promise to a customer", onPress: () => setPromise(menuR) }] : []),
        ...(menuR.status !== "sold" ? [{ label: "Mark as sold", onPress: () => void setStatus(menuR, "sold") }] : []),
      ] : []} />
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.name ?? ""}?`} message="It is removed from the list. Pieces already in stock stay as they are." confirmLabel="Delete" onConfirm={async () => { await api.patch(`/bundles/${gone!.id}`, { archived: true }); data.reload(); }} />
      <PromiseSheet r={promise} onClose={() => setPromise(null)} onSave={(to) => { void setStatus(promise!, "promised", to); setPromise(null); }} />
      <AddRoll visible={addRoll} kind={tab === "cut" ? "cut" : "roll"} godowns={gl} onClose={() => setAddRoll(false)} onDone={() => { setAddRoll(false); data.reload(); }} />
      <MakeBundle visible={make} onClose={() => setMake(false)} onDone={() => { setMake(false); setTab("bundle"); data.reload(); }} />
      <Move m={move} godowns={gl} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setBad(false); setMsg(m); data.reload(); }} />
    </Screen>
  );
}

function PromiseSheet({ r, onClose, onSave }: { r: RollRow | null; onClose: () => void; onSave: (to: string) => void }) {
  const [to, setTo] = useState("");
  return <SheetFrame visible={!!r} title={`Promise ${r?.number ?? ""}`} onClose={onClose}><Field label="Promised to" value={to} onChangeText={setTo} maxLength={60} autoCapitalize="words" /><Button label="Save" onPress={() => onSave(to.trim())} /></SheetFrame>;
}

function AddRoll({ visible, kind, godowns, onClose, onDone }: { visible: boolean; kind: "roll" | "cut"; godowns: MasterItem[]; onClose: () => void; onDone: () => void }) {
  const [q, setQ] = useState(""); const dq = useDebounced(q);
  const [hit, setHit] = useState<StockVariantHit | null>(null);
  const [g, setG] = useState(""); const [len, setLen] = useState(""); const [no, setNo] = useState(""); const [add, setAdd] = useState(true); const [k, setK] = useState(kind);
  const [err, setErr] = useState(""); const [busy, setBusy] = useState(false);
  const gid = g || godowns[0]?.id || "";
  const hits = useLoad(() => (visible && dq.length > 0 ? api.get<StockVariantHit[]>("/stock/variants", { q: dq, godownId: gid }) : Promise.resolve([] as StockVariantHit[])), [dq, gid, visible]);
  async function save() {
    if (!hit) return setErr("Choose a product.");
    const n = parseAmount(len); if (!n) return setErr("Enter the length in metres.");
    setBusy(true); setErr("");
    try { await api.post("/rolls", { variantId: hit.variantId, godownId: gid, length: n, kind: k, number: no.trim() || undefined, addToStock: add }); setHit(null); setLen(""); setNo(""); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={visible} title={k === "roll" ? "Add roll" : "Add cut piece"} onClose={onClose}>
      {hit ? <Row first title={hit.label} sub="Tap to change" onPress={() => setHit(null)} /> : <>
        <SearchBar value={q} onChange={setQ} placeholder="Search a product or colour" />
        {(hits.data ?? []).slice(0, 6).map((h) => <Row key={h.variantId} title={h.label} sub={`${h.qty} ${h.unit}`} onPress={() => setHit(h)} />)}
      </>}
      <Chips value={k} onChange={setK} items={[{ value: "roll", label: "Roll (thaan)" }, { value: "cut", label: "Cut piece" }]} />
      <Field label="Length (m)" value={len} onChangeText={(v) => setLen(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" />
      {godowns.length > 1 ? <Select label="Godown" value={gid} onChange={setG} options={godowns.map((x) => ({ value: x.id, label: x.name }))} /> : null}
      <Field label="Roll number (empty = automatic)" value={no} onChangeText={setNo} />
      <Toggle label="Also add this length to the stock" value={add} onChange={setAdd} />
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </SheetFrame>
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
  const prod = useLoad(() => (m && m.kind === "make" ? api.get<ProductDetail>(`/products/${m.b.productId}`) : Promise.resolve(null)), [m?.b.id, m?.kind]);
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
        const v = prod.data!.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null) && !x.archived);
        const need = it.qty * n;
        return <View key={k} style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt size={13}>{bundlePart(m.b, it)}: needs {need}</Txt>{v ? <Badge tone={v.stock < need ? "warn" : "good"} label={v.stock < need ? `short by ${need - v.stock}` : `${v.stock} in stock`} /> : null}</View>;
      }) : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label={m?.kind === "make" ? "Make" : "Open"} onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
