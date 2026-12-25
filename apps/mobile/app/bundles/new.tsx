import { useState } from "react";
import { View } from "react-native";
import { router, type Href } from "expo-router";
import type { ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { DesignPick } from "../../lib/design-pick";
import { friendlyError } from "../../lib/errors";
import { inr } from "../../lib/format";
import { whole } from "../../lib/set-logic";
import { Select } from "../../lib/ui-items";
import { ActionBar, Button, Card, Field, Note, Screen, t } from "../../lib/ui";

interface Line { key: number; prod: ProductDetail | null; colourId: string; sizeId: string; qty: string }
const blank = (key: number): Line => ({ key, prod: null, colourId: "", sizeId: "", qty: "1" });
const live = (l: Line) => (l.prod?.variants ?? []).filter((v) => !v.archived);
const firstSize = (l: Line, colourId: string) => live(l).find((v) => (v.colourId ?? "") === colourId)?.sizeId ?? "";

/** New bundle by hand, the same as on the web: a name, an optional price, and pieces from any design. */
export default function NewBundle() {
  const [name, setName] = useState(""), [price, setPrice] = useState(""), [lines, setLines] = useState<Line[]>([blank(1), blank(2)]);
  const [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const patch = (k: number, p: Partial<Line>) => setLines((o) => o.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const colours = (l: Line) => [...new Map(live(l).map((v) => [v.colourId ?? "", v.colour ?? "No colour"]))].map(([value, label]) => ({ value, label }));
  const done = lines.filter((l) => l.prod && l.sizeId);
  const sum = done.reduce((a, l) => a + (l.prod?.mrp ?? 0) * whole(l.qty), 0), per = done.reduce((a, l) => a + whole(l.qty), 0);
  async function save() {
    if (!name.trim()) return setErr("Enter the bundle name.");
    if (!done.length) return setErr("Add at least one piece.");
    setBusy(true); setErr("");
    try {
      await api.post("/bundles", { name: name.trim(), price: price.trim() === "" ? null : Number(price), items: done.map((l) => ({ productId: l.prod!.id, sizeId: l.sizeId, colourId: l.colourId || null, qty: whole(l.qty) })) });
      router.replace("/bundles?tab=bundle" as Href);
    } catch (x) { setErr(friendlyError(x)); setBusy(false); }
  }
  return (
    <Screen title="New bundle" back="/bundles" bar={false} bottom={<ActionBar>{err ? <Note bad>{err}</Note> : null}<Button label="Create bundle" onPress={() => void save()} busy={busy} /></ActionBar>}>
      <Card title="Bundle" sub="Pack pieces together and sell them as one.">
        <Field label="Bundle name" value={name} onChangeText={setName} maxLength={80} autoCapitalize="words" />
        <Field label="Price (optional)" value={price} onChangeText={(v) => setPrice(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder={sum ? `₹${inr(sum)} from the pieces` : "The pieces added up"} />
      </Card>
      <Card title="Pieces in the bundle" sub="Choose the design, then its colour and size.">
        {lines.map((l, i) => {
          const cols = colours(l);
          return (
            <View key={l.key} style={{ gap: 10, paddingTop: i ? 12 : 0, borderTopWidth: i ? 1 : 0, borderTopColor: t.line }}>
              <DesignPick label={`Piece ${i + 1}`} value={l.prod ? `${l.prod.designNo} · ${l.prod.name}` : ""} onPick={(d) => { const f = d.variants.find((v) => !v.archived); patch(l.key, { prod: d, colourId: f?.colourId ?? "", sizeId: f?.sizeId ?? "" }); }} />
              {l.prod && cols.some((c) => c.value) ? <Select label={`Colour of piece ${i + 1}`} value={l.colourId} options={cols} onChange={(v) => patch(l.key, { colourId: v, sizeId: firstSize(l, v) })} /> : null}
              {l.prod ? <Select label={`Size of piece ${i + 1}`} value={l.sizeId} options={live(l).filter((v) => (v.colourId ?? "") === l.colourId).map((v) => ({ value: v.sizeId, label: v.size }))} onChange={(sizeId) => patch(l.key, { sizeId })} /> : null}
              <Field label="Qty" value={l.qty} onChangeText={(qty) => patch(l.key, { qty: qty.replace(/\D/g, "") })} keyboardType="number-pad" />
              {lines.length > 1 ? <Button kind="ghost" label={`Remove piece ${i + 1}`} onPress={() => setLines((o) => o.filter((x) => x.key !== l.key))} /> : null}
            </View>
          );
        })}
        {lines.length < 40 ? <Button kind="ghost" icon="plus" label="Add another piece" onPress={() => setLines((o) => [...o, blank(Math.max(...o.map((x) => x.key)) + 1)])} /> : null}
      </Card>
      {done.length ? <Note>{per} {per === 1 ? "piece" : "pieces"} in one bundle.</Note> : null}
    </Screen>
  );
}
