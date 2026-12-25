import { useState } from "react";
import { View } from "react-native";
import { router, type Href } from "expo-router";
import type { MasterItem, ProductDetail, SetInfo } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { DesignPick, MasterPick } from "../../lib/design-pick";
import { friendlyError } from "../../lib/errors";
import { inr } from "../../lib/format";
import { useLoad } from "../../lib/hooks";
import { Pair } from "../../lib/party-place-fields";
import { SET_RULES, filledPieces, needsMatrix, setProblem, setSummary, whole, type SetPiece, type SetRule } from "../../lib/set-logic";
import { ActionBar, Async, Button, Card, Chips, Field, Note, Screen, Txt, t } from "../../lib/ui";

const blank = (key: number): SetPiece => ({ key, custom: false, prod: null, text: "", qty: "1", price: "" });

/** New set, the same as on the web: pieces, colours and sizes; the bundles are made by themselves. */
export default function NewSet() {
  const load = useLoad(async () => {
    const [sizes, colours] = await Promise.all([api.get<MasterItem[]>("/masters/sizes"), api.get<MasterItem[]>("/masters/colours")]);
    return { sizes: sizes.filter((x) => !x.archived), colours: colours.filter((x) => !x.archived) };
  });
  if (load.data) return <Form start={load.data} />;
  return <Screen title="New set" back="/bundles" bar={false}><Async load={load}>{() => null}</Async></Screen>;
}

function Form({ start }: { start: { sizes: MasterItem[]; colours: MasterItem[] } }) {
  const [sizes, setSizes] = useState(start.sizes), [colours, setColours] = useState(start.colours);
  const [name, setName] = useState(""), [rule, setRule] = useState<SetRule>("per_colour"), [each, setEach] = useState("1");
  const [pickW, setPickW] = useState<string[]>([]), [pickC, setPickC] = useState<string[]>([]);
  const [rows, setRows] = useState<SetPiece[]>([blank(1), blank(2)]);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const patch = (k: number, p: Partial<SetPiece>) => setRows((o) => o.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const used = filledPieces(rows), sum = setSummary(rows, rule, each, pickW.length, pickC.length);

  async function save() {
    const bad = setProblem(name, rows, pickW); if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try {
      const pieces: { productId?: string; customName?: string; qty: number; price: number }[] = [];
      for (const r of used) {
        const qty = whole(r.qty), price = Number(r.price) || 0;
        if (r.custom || !r.prod) { pieces.push({ customName: r.text.trim(), qty, price }); continue; }
        // A design gets the colours and sizes of the set that it does not have yet.
        if (needsMatrix(r.prod, pickC, pickW)) await api.post(`/products/${r.prod.id}/matrix`, { colourIds: pickC, sizeIds: pickW });
        if (price > 0 && price !== r.prod.mrp) await api.patch(`/products/${r.prod.id}`, { mrp: price }).catch(() => undefined);
        pieces.push({ productId: r.prod.id, qty, price });
      }
      await api.post("/sets", { name: name.trim(), rule, qtyEach: whole(each), colourIds: pickC, sizeIds: pickW, pieces });
      const made = await api.get<SetInfo[]>("/sets").then((l) => l.find((x) => x.name === name.trim()), () => undefined);
      router.replace((made ? `/bundles/set/${made.id}` : "/bundles") as Href);
    } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }

  return (
    <Screen title="New set" back="/bundles" bar={false} bottom={<ActionBar>{err ? <Note bad>{err}</Note> : null}<Button label="Create set and bundles" onPress={() => void save()} busy={busy} /></ActionBar>}>
      <Card title="Set">
        <Field label="Set name" value={name} onChangeText={setName} maxLength={70} autoCapitalize="words" />
        <Txt size={13} weight="600" tone={t.muted}>Bundles of this set</Txt>
        <Chips<SetRule> value={rule} onChange={setRule} items={SET_RULES} />
        {rule !== "none" ? <Field label="Sets of each in one bundle" value={each} onChangeText={(v) => setEach(v.replace(/\D/g, ""))} keyboardType="number-pad" /> : null}
      </Card>
      <Card title="Pieces in the set" sub="Pick designs you have. A custom piece (lace, packing) is only a name: it has no stock.">
        {rows.map((r, i) => (
          <View key={r.key} style={{ gap: 10, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
            {r.custom
              ? <Field label={`Piece ${i + 1} (custom, no stock)`} value={r.text} onChangeText={(text) => patch(r.key, { text })} maxLength={60} placeholder="Lace, packing" autoCapitalize="words" />
              : <DesignPick label={`Piece ${i + 1}`} value={r.prod ? `${r.prod.designNo} · ${r.prod.name}` : ""} hide={rows.flatMap((o) => (o.prod ? [o.prod.id] : []))} onCustom={() => patch(r.key, { custom: true, prod: null, text: "" })}
                  onPick={(d: ProductDetail) => patch(r.key, { prod: d, price: r.price || String(d.mrp || d.priceWholesale || "") })} />}
            <Pair a={<Field label="Qty per set" value={r.qty} onChangeText={(qty) => patch(r.key, { qty: qty.replace(/\D/g, "") })} keyboardType="number-pad" />} b={<Field label="Price" value={r.price} onChangeText={(price) => patch(r.key, { price: price.replace(/[^\d.]/g, "") })} keyboardType="decimal-pad" placeholder="0" />} />
            {r.custom ? <Button kind="ghost" label="Choose a design instead" onPress={() => patch(r.key, { custom: false, prod: null, text: "" })} /> : null}
            {rows.length > 1 ? <Button kind="ghost" label={`Remove piece ${i + 1}`} onPress={() => setRows((o) => o.filter((x) => x.key !== r.key))} /> : null}
          </View>
        ))}
        {rows.length < 12 ? <Button kind="ghost" icon="plus" label="Add another piece" onPress={() => setRows((o) => [...o, blank(Math.max(...o.map((x) => x.key)) + 1)])} /> : null}
      </Card>
      <Card title="Colours and sizes" sub="Every piece of the set gets these.">
        <MasterPick kind="sizes" label="Sizes" items={sizes} picked={pickW} onPicked={setPickW} onItems={setSizes} />
        <MasterPick kind="colours" label="Colours (optional)" items={colours} picked={pickC} onPicked={setPickC} onItems={setColours} />
      </Card>
      {used.length ? <Note>{`Price of one set: ₹${inr(sum.price)}. ${pickW.length ? (rule === "none" ? "No bundles are made now. You can build a custom bundle from the set later." : `Makes ${sum.bundles} ${sum.bundles === 1 ? "bundle" : "bundles"}, each with ${sum.per} pieces.`) : "Pick the sizes to see the bundles."}`}</Note> : null}
    </Screen>
  );
}
