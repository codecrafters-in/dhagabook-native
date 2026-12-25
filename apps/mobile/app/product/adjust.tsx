import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { roundQty, type MasterItem, type ProductDetail, type StockVariantHit } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { friendlyError } from "../../lib/errors";
import { inr } from "../../lib/format";
import { KV, Select } from "../../lib/ui-items";
import { Async, Button, Card, Chips, Field, Label, Note, Screen, Txt } from "../../lib/ui";

type Dir = "count" | "add" | "remove";
const REASONS = ["Counting correction", "Damage", "Sample given", "Opening stock", "Other"] as const;

/** Correct the stock of one colour and size: type what you counted (as on web), or add to it or take from it. */
export default function Adjust() {
  const { id, variantId, godown } = useLocalSearchParams<{ id: string; variantId?: string; godown?: string }>();
  const load = useLoad(async () => {
    const [p, godowns] = await Promise.all([api.get<ProductDetail>(`/products/${id}`), api.get<MasterItem[]>("/masters/godowns")]);
    return { p, godowns: godowns.filter((g) => !g.archived) };
  }, [id]);
  return (
    <Screen title="Adjust stock" back={`/product/${id}`}>
      <Async load={load}>{({ p, godowns }) => <Form p={p} godowns={godowns} variantId={variantId} godown={godown} />}</Async>
    </Screen>
  );
}

function Form({ p, godowns, variantId, godown }: { p: ProductDetail; godowns: MasterItem[]; variantId?: string; godown?: string }) {
  const variants = p.variants.filter((v) => !v.archived);
  const [vid, setVid] = useState(variants.find((v) => v.id === variantId)?.id ?? variants[0]?.id ?? "");
  const [dir, setDir] = useState<Dir>("count"), [qty, setQty] = useState(""), [note, setNote] = useState("");
  const [gid, setGid] = useState(godowns.find((g) => g.id === godown)?.id ?? godowns[0]?.id ?? "");
  const [reason, setReason] = useState<(typeof REASONS)[number]>("Counting correction");
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  // The stock of the chosen godown, never the total of all of them.
  const here = useLoad(() => (vid && gid ? api.get<StockVariantHit[]>("/stock/variants", { q: "", godownId: gid, variantId: vid }).then((r) => r.find((x) => x.variantId === vid) ?? null) : Promise.resolve(null)), [vid, gid]);
  const sys = here.loading ? null : here.data?.qty ?? 0, unit = p.unitCode ?? p.unitName ?? "", q = (n: number) => `${inr(n)}${unit ? ` ${unit}` : ""}`;
  const typed = qty.trim() === "" ? null : Number(qty), n = typed == null || !Number.isFinite(typed) ? null : typed;
  const diff = n == null || sys == null ? 0 : roundQty(dir === "count" ? n - sys : dir === "add" ? n : -n);

  async function save() {
    if (!diff || !vid || !gid) return;
    setBusy(true); setError("");
    try {
      await api.post("/stock/adjust", { godownId: gid, reason, note: note.trim() || reason, lines: [{ variantId: vid, qty: diff }] });
      router.replace(`/product/${p.id}`);
    } catch (x) { setError(friendlyError(x)); setBusy(false); }
  }

  return (
    <>
      <Txt size={18} weight="700">{`${p.designNo} ${p.name}`.trim()}</Txt>
      {variants.length > 1 ? <Select label="Colour and size" value={vid} onChange={(v) => { setVid(v); setQty(""); }} options={variants.map((v) => ({ value: v.id, label: [v.colour, v.size].filter(Boolean).join(" · ") || v.sku }))} /> : null}
      {godowns.length > 1 ? <Select label="Godown" value={gid} onChange={(v) => { setGid(v); setQty(""); }} options={godowns.map((g) => ({ value: g.id, label: g.name }))} /> : null}
      <Card title="Stock">
        <KV k={`System stock in ${godowns.find((g) => g.id === gid)?.name ?? "this godown"}`} v={sys == null ? "..." : q(sys)} />
        <Chips value={dir} onChange={(d) => { setDir(d); setQty(""); }} items={[{ value: "count", label: "I counted it" }, { value: "add", label: "Add stock" }, { value: "remove", label: "Remove stock" }]} />
        <Field label={dir === "count" ? "Counted stock" : dir === "add" ? "Quantity to add" : "Quantity to remove"} value={qty} onChangeText={(v) => setQty(v.replace(/[^\d.]/g, ""))} keyboardType="decimal-pad" placeholder="0" />
        {n != null && sys != null ? <KV k="Difference" v={`${diff > 0 ? "+" : ""}${q(diff)}`} /> : null}
        {n != null && sys != null && dir === "count" && diff === 0 ? <Note>Counted stock is the same as the system stock.</Note> : null}
      </Card>
      <Label>Reason</Label>
      <Chips value={reason} onChange={setReason} items={REASONS.map((r) => ({ value: r, label: r }))} />
      <Field label="Note (optional)" value={note} onChangeText={setNote} maxLength={300} autoCapitalize="sentences" placeholder="Found one roll end in rack 4" />
      {error ? <Note bad>{error}</Note> : null}
      {here.error ? <Note bad>{here.error.message}</Note> : null}
      <Button label="Save adjustment" onPress={() => void save()} busy={busy} disabled={!diff || !vid || !gid} />
    </>
  );
}
