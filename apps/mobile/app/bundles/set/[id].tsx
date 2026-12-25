import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import type { BundleInfo, SetInfo } from "@dhagabook/shared";
import { useAccess } from "../../../lib/access";
import { api } from "../../../lib/client";
import { DesignPick } from "../../../lib/design-pick";
import { friendlyError } from "../../../lib/errors";
import { inr } from "../../../lib/format";
import { useLoad } from "../../../lib/hooks";
import { bundleContents, bundlePrice, whole } from "../../../lib/set-logic";
import { ConfirmSheet } from "../../../lib/sheets";
import { Stats } from "../../../lib/list";
import { SheetFrame } from "../../../lib/ui-forms";
import { Select } from "../../../lib/ui-items";
import { Async, Badge, Button, Card, Empty, Field, Note, Row, Screen, Txt, go, t } from "../../../lib/ui";

/** One set: its pieces, colours and sizes, its bundles, and changes for one colour or size, as on the web. */
export default function SetPage() {
  const { id } = useLocalSearchParams<{ id: string }>(), a = useAccess();
  const create = a.can("stock", "create"), edit = a.can("stock", "edit");
  const load = useLoad(async () => {
    const [sets, bundles] = await Promise.all([api.get<SetInfo[]>("/sets"), api.get<BundleInfo[]>("/bundles")]);
    return { set: sets.find((x) => x.id === id), bundles: bundles.filter((b) => b.setId === id && !b.archived) };
  }, [id]);
  const [custom, setCustom] = useState(false), [change, setChange] = useState(false), [drop, setDrop] = useState<{ id: string; text: string } | null>(null), [msg, setMsg] = useState("");
  const done = (m: string) => { setMsg(m); load.reload(); };
  return (
    <Screen title={load.data?.set?.name ?? "Set"} back="/bundles" refresh={load}>
      <Async load={load}>{({ set, bundles }) => !set ? <Empty title="This set was not found" /> : (
        <>
          {msg ? <Note>{msg}</Note> : null}
          <Stats items={[{ label: "Price of one set", value: `₹${inr(set.pieces.reduce((n, p) => n + p.price * p.qty, 0))}`, note: "pieces added up" }, { label: "Bundles made", value: String(bundles.reduce((n, b) => n + b.onHand.reduce((x, o) => x + o.qty, 0), 0)), note: `${bundles.length} ${bundles.length === 1 ? "bundle" : "bundles"}` }]} />
          <Card title="Pieces in the set">{set.pieces.map((p, i) => <Row key={i} first={i === 0} title={p.name} sub={p.custom ? "Custom piece, no stock" : p.designNo} right={`x ${p.qty}`} rightSub={p.price ? `₹${inr(p.price)}` : undefined} />)}</Card>
          <Card title="Colours and sizes" sub="Every piece of the set has these.">
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{[...set.colours, ...set.sizes].map((x) => <Badge key={x.id} label={x.name} />)}</View>
          </Card>
          <Card title="Bundles of this set">
            {bundles.length ? bundles.map((b, i) => <Row key={b.id} first={i === 0} title={b.name} sub={bundleContents(b)} right={`${b.onHand.reduce((n, o) => n + o.qty, 0)} ready`} rightSub={`₹${inr(bundlePrice(b))}`} onPress={() => go(`/bundles?tab=bundle&q=${encodeURIComponent(b.name)}`)} />) : <Note>No bundles yet. Build a custom bundle from this set.</Note>}
            {create ? <Button kind="ghost" icon="plus" label="Build custom bundle" onPress={() => setCustom(true)} /> : null}
          </Card>
          <Card title="Changes for one colour or size" sub="Use another piece for one colour and size, for example a different dupatta for Red L.">
            {set.overrides.length ? set.overrides.map((o, i) => <Row key={o.id} first={i === 0} title={`${o.piece} to ${o.use}`} sub={[o.colour, o.size].filter(Boolean).join(" · ")} right={edit ? "Remove" : undefined} onPress={edit ? () => setDrop({ id: o.id, text: `${o.piece} is used again for ${[o.colour, o.size].filter(Boolean).join(" ")}.` }) : undefined} />) : <Note>No changes.</Note>}
            {edit ? <Button kind="ghost" icon="plus" label="Add a change" onPress={() => setChange(true)} /> : null}
          </Card>
          {custom ? <CustomSheet set={set} onClose={() => setCustom(false)} onDone={(m) => { setCustom(false); done(m); }} /> : null}
          {change ? <ChangeSheet set={set} onClose={() => setChange(false)} onDone={() => { setChange(false); done("Change saved. Bundles of this set use it."); }} /> : null}
          <ConfirmSheet visible={!!drop} onClose={() => setDrop(null)} title="Remove this change?" message={drop?.text} confirmLabel="Remove" onConfirm={async () => { await api.del(`/sets/${set.id}/overrides/${drop!.id}`); done("Change removed."); }} />
        </>
      )}</Async>
    </Screen>
  );
}

/** Any mix of the set's colours and sizes packed as one bundle. */
function CustomSheet({ set, onClose, onDone }: { set: SetInfo; onClose: () => void; onDone: (m: string) => void }) {
  const cols = set.colours.length ? set.colours : [{ id: "", name: "", hex: null }];
  const [name, setName] = useState(`${set.name} - custom`), [q, setQ] = useState<Record<string, string>>({}), [all, setAll] = useState("1"), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const rows = cols.flatMap((c) => set.sizes.map((z) => ({ key: `${c.id}|${z.id}`, colourId: c.id || null, sizeId: z.id, label: [c.name, z.name].filter(Boolean).join(" · ") })));
  const cells = rows.map((r) => ({ colourId: r.colourId, sizeId: r.sizeId, sets: Math.floor(Number(q[r.key])) || 0 })).filter((x) => x.sets > 0), total = cells.reduce((n, x) => n + x.sets, 0);
  async function save() {
    if (!name.trim()) return setErr("Enter the bundle name.");
    if (!cells.length) return setErr("Type how many sets for at least one colour and size.");
    setBusy(true); setErr("");
    try { await api.post(`/sets/${set.id}/custom`, { name: name.trim(), cells }); onDone(`${name.trim()} built. Open Bundles and press Make to pack it.`); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }
  return (
    <SheetFrame visible title="Build custom bundle" onClose={onClose} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label="Build bundle" onPress={() => void save()} busy={busy} /></View>}>
      <Field label="Bundle name" value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" />
      <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
        <View style={{ flex: 1 }}><Field label="Same number for all" value={all} onChangeText={(v) => setAll(v.replace(/\D/g, ""))} keyboardType="number-pad" /></View>
        <View style={{ width: 96 }}><Button kind="ghost" label="Fill all" onPress={() => setQ(Object.fromEntries(rows.map((r) => [r.key, String(whole(all))])))} /></View>
      </View>
      {rows.map((r) => <View key={r.key} style={{ flexDirection: "row", alignItems: "center", gap: 10 }}><Txt size={14} weight="600" style={{ flex: 1 }}>{r.label}</Txt><View style={{ width: 90 }}><Field accessibilityLabel={`Sets of ${r.label}`} value={q[r.key] ?? ""} onChangeText={(v) => setQ({ ...q, [r.key]: v.replace(/\D/g, "") })} keyboardType="number-pad" placeholder="0" /></View></View>)}
      <Txt size={13} tone={t.muted}>{total ? `${total} ${total === 1 ? "set" : "sets"} = ${total * set.pieces.reduce((n, p) => n + p.qty, 0)} pieces in one bundle.` : "Leave a box empty to skip it."}</Txt>
    </SheetFrame>
  );
}

function ChangeSheet({ set, onClose, onDone }: { set: SetInfo; onClose: () => void; onDone: () => void }) {
  const mine = set.pieces.filter((p) => p.productId);
  const [c, setC] = useState(set.colours[0]?.id ?? ""), [z, setZ] = useState(set.sizes[0]?.id ?? ""), [piece, setPiece] = useState<string>(mine[0]?.productId ?? ""), [use, setUse] = useState<{ id: string; label: string } | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  async function save() {
    if (!use || !z || !piece) return setErr("Choose the size, the piece and the piece to use instead.");
    setBusy(true); setErr("");
    try { await api.post(`/sets/${set.id}/overrides`, { colourId: c || null, sizeId: z, pieceProductId: piece, useProductId: use.id }); onDone(); } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }
  return (
    <SheetFrame visible title="Add a change" onClose={onClose} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label="Add change" onPress={() => void save()} busy={busy} /></View>}>
      {set.colours.length ? <Select label="Colour" value={c} onChange={setC} options={set.colours.map((x) => ({ value: x.id, label: x.name }))} /> : null}
      <Select label="Size" value={z} onChange={setZ} options={set.sizes.map((x) => ({ value: x.id, label: x.name }))} />
      <Select label="Piece" value={piece} onChange={setPiece} options={mine.map((p) => ({ value: p.productId!, label: p.name }))} />
      <DesignPick label="Use instead" value={use?.label ?? ""} hide={[piece]} onPick={(d) => setUse({ id: d.id, label: `${d.designNo} · ${d.name}` })} />
    </SheetFrame>
  );
}
