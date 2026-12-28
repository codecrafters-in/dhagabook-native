import { ArchiveRows } from "../lib/archive-list";
import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type SetInfo } from "@dhagabook/shared";
import { toArchive } from "../lib/archive-words";
import { api } from "../lib/client";
import { useDebounced, useLoad } from "../lib/hooks";
import { friendlyError } from "../lib/errors";
import { useAccess } from "../lib/access";
import { inr } from "../lib/format";
import { bundleContents, bundlePrice, piecesPrice } from "../lib/set-logic";
import { pickPhotos, uploadPhotoTo } from "../lib/product-photos";
import { ActionSheet, ConfirmSheet } from "../lib/sheets";
import { Select, SheetFrame, Stepper } from "../lib/ui-forms";
import { SearchBar, Thumb } from "../lib/ui-items";
import { Async, Badge, Button, Chips, Empty, Field, IconButton, Note, Row, Screen, Txt, go, t } from "../lib/ui";

type Tab = "set" | "bundle";
/** Sets (the pieces of a design set, with the bundles made from them) and bundles (pieces packed and sold as one), as on the web Sets and bundles page. */
export default function Bundles() {
  const p = useLocalSearchParams<{ tab?: string; q?: string }>(), a = useAccess(), create = a.can("stock", "create"), edit = a.can("stock", "edit");
  const [tab, setTab] = useState<Tab>(p.tab === "bundle" ? "bundle" : "set");
  const [away, setAway] = useState(false);
  const [q, setQ] = useState(p.q ?? ""); const dq = useDebounced(q).trim().toLowerCase();
  const [gf, setGf] = useState("");
  const godowns = useLoad(() => api.get<MasterItem[]>("/masters/godowns").then((g) => g.filter((x) => !x.archived)));
  const data = useLoad(async () => ({ sets: await api.get<SetInfo[]>("/sets"), bundles: await api.get<BundleInfo[]>("/bundles") }));
  const [price, setPrice] = useState<BundleInfo | null>(null);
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
    <Screen title="Sets and bundles" refresh={data} right={create ? <IconButton glyph="plus" label={tab === "set" ? "New set" : "New bundle"} onPress={() => go(tab === "set" ? "/bundles/new-set" : "/bundles/new")} /> : undefined} top={<>
      <Chips<Tab | "away"> value={away ? "away" : tab} onChange={(v) => { setAway(v === "away"); if (v !== "away") setTab(v); }} items={[{ value: "set", label: "Sets" }, { value: "bundle", label: "Bundles" }, { value: "away", label: "Archived" }]} />
      <SearchBar value={q} onChange={setQ} placeholder={tab === "set" ? "Search set or piece" : "Search bundle or design"} />
    </>}>
      {!away && tab === "bundle" && gl.length > 1 ? <Select label="Godown" value={gf} onChange={setGf} allowEmpty emptyLabel="All godowns" placeholder="All godowns" options={gl.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      {msg ? <Note bad={bad}>{msg}</Note> : null}
      {away ? <ArchiveRows kinds="set,bundle" q={q} onChange={data.reload} /> : <Async load={data}>{({ sets, bundles }) => {
        if (tab === "set") {
          const rows = sets.filter((x) => !x.archived && (!dq || `${x.name} ${x.pieces.map((p) => p.name).join(" ")}`.toLowerCase().includes(dq)));
          return rows.length === 0 ? <Empty title="No sets yet" hint="Pick its pieces, colours and sizes, and its bundles are made for you." action={create ? { label: "New set", href: "/bundles/new-set" } : undefined} /> : rows.map((x, i) => (
            <Row key={x.id} first={i === 0} onPress={() => setMenuS(x)} title={x.name} sub={x.pieces.map((p) => `${p.name}${p.qty > 1 ? ` x${p.qty}` : ""}`).join(" + ")}
              right={x.rule === "none" ? "No bundle" : `${x.bundles} ${x.bundles === 1 ? "bundle" : "bundles"}`} rightSub={`${x.made} made · ₹${inr(x.pieces.reduce((a, p) => a + p.price * p.qty, 0))} a set`} />
          ));
        }
        const rows = bundles.filter((b) => !b.archived && (!dq || `${b.name} ${b.designNo}`.toLowerCase().includes(dq)) && (!gf || b.onHand.some((o) => o.godownId === gf)));
        return rows.length === 0 ? <Empty title="No bundles yet" hint="Make a set and its bundles are made for you, or make a bundle by hand." action={create ? { label: "New bundle", href: "/bundles/new" } : undefined} /> : rows.map((b, i) => {
          const made = b.onHand.reduce((a, o) => a + o.qty, 0);
          return <Row key={b.id} first={i === 0} onPress={() => setMenuB(b)} lead={<Thumb uri={b.thumbUrl} size={48} />} title={b.name} sub={bundleContents(b)} right={`${made} ready`} rightSub={`₹${inr(bundlePrice(b))}`} />;
        });
      }}</Async>}

      <ActionSheet visible={!!menuB} onClose={() => setMenuB(null)} title={menuB?.name} actions={menuB ? [
        ...(create ? [{ label: "Make bundles", onPress: () => setMove({ b: menuB, kind: "make" }) }, { label: "Open bundles", onPress: () => setMove({ b: menuB, kind: "open" }) }] : []),
        ...(edit ? [{ label: "Change price", onPress: () => setPrice(menuB) }, { label: menuB.imageUrl ? "Change photo" : "Add photo", onPress: () => void photo(menuB) }, { label: "Delete", danger: true, onPress: () => setGone(menuB) }] : []),
      ] : []} />
      <ActionSheet visible={!!menuS} onClose={() => setMenuS(null)} title={menuS?.name} actions={menuS ? [
        { label: "Open the set", onPress: () => go(`/bundles/set/${menuS.id}`) },
        ...(menuS.bundles > 0 ? [{ label: "See its bundles", onPress: () => { setQ(menuS.name); setTab("bundle"); } }] : []), ...(edit ? [{ label: "Delete", danger: true, onPress: () => setGoneS(menuS) }] : []),
      ] : []} />
      <ConfirmSheet visible={!!goneS} onClose={() => setGoneS(null)} title={`Delete ${goneS?.name ?? ""}?`} message={toArchive("Its bundles go with it. Stock stays as it is.")} confirmLabel="Delete" onConfirm={async () => { await api.patch(`/sets/${goneS!.id}`, { archived: true }).then(data.reload, fail); }} />
      <ConfirmSheet visible={!!gone} onClose={() => setGone(null)} title={`Delete ${gone?.name ?? ""}?`} message={toArchive("Stock stays as it is.")} confirmLabel="Delete" onConfirm={async () => { await api.patch(`/bundles/${gone!.id}`, { archived: true }); data.reload(); }} />
      {price ? <PriceSheet b={price} onClose={() => setPrice(null)} onDone={() => { setPrice(null); setBad(false); setMsg("Price saved."); data.reload(); }} /> : null}
      <Move m={move} godowns={gl} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setBad(false); setMsg(m); data.reload(); }} />
    </Screen>
  );
}

/** The price of one bundle. Empty means the pieces added up. */
function PriceSheet({ b, onClose, onDone }: { b: BundleInfo; onClose: () => void; onDone: () => void }) {
  const [v, setV] = useState(b.price === null ? "" : String(b.price)), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function save() { setBusy(true); setErr(""); try { await api.patch(`/bundles/${b.id}`, { price: v.trim() === "" ? null : Number(v) }); onDone(); } catch (x) { setErr(friendlyError(x)); setBusy(false); } }
  return (
    <SheetFrame visible title={`Price of ${b.name}`} onClose={onClose}>
      <Field label="Price" value={v} onChangeText={(x) => setV(x.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder={`₹${inr(piecesPrice(b))} from the pieces`} />
      <Note>Type your own price, or leave it empty to add up the pieces.</Note>
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save price" onPress={() => void save()} busy={busy} />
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
        return <View key={k} style={{ flexDirection: "row", justifyContent: "space-between" }}><Txt size={13}>{bundlePart(m.b, it)}: needs {need}</Txt>{v && prod.data!.find((d) => d.id === it.productId)?.trackStock ? <Badge tone={v.stock < need ? "warn" : "good"} label={v.stock < need ? `short by ${need - v.stock}` : `${v.stock} in stock`} /> : null}</View>;
      }) : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label={m?.kind === "make" ? "Make" : "Open"} onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
