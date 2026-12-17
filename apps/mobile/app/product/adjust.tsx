import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import type { MasterItem, ProductDetail } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { parseAmount } from "../../lib/forms";
import { meters } from "../../lib/format";
import { Async, Button, Chips, Field, Label, Note, Screen, Txt, t } from "../../lib/ui";

type Dir = "add" | "remove";
const REASONS = ["Counting correction", "Damage", "Sample given", "Opening stock", "Other"] as const;

/** Add to or take from the stock of one product. */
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
  const [dir, setDir] = useState<Dir>("add");
  const [qty, setQty] = useState("");
  const [gid, setGid] = useState(godowns.find((g) => g.id === godown)?.id ?? godowns[0]?.id ?? "");
  const [reason, setReason] = useState<(typeof REASONS)[number]>("Counting correction");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const n = parseAmount(qty);
  const cur = variants.find((v) => v.id === vid);

  async function save() {
    if (!n || !vid || !gid) return;
    setBusy(true); setError("");
    try {
      await api.post("/stock/adjust", { godownId: gid, reason, note: reason, lines: [{ variantId: vid, qty: dir === "add" ? n : -n }] });
      router.replace(`/product/${p.id}`);
    } catch (x) { setError((x as Error).message); setBusy(false); }
  }

  return (
    <>
      <Txt size={18} weight="700">{`${p.designNo} ${p.name}`.trim()}</Txt>
      <Txt size={13} tone={t.muted}>On hand {meters(cur?.stock ?? p.stock)}</Txt>
      {variants.length > 1 ? <Chips value={vid} onChange={setVid} items={variants.map((v) => ({ value: v.id, label: [v.colour, v.size].filter(Boolean).join(" · ") || v.sku }))} /> : null}
      <Chips value={dir} onChange={setDir} items={[{ value: "add", label: "Add stock" }, { value: "remove", label: "Remove stock" }]} />
      <Field label="Quantity" value={qty} onChangeText={setQty} keyboardType="decimal-pad" autoFocus />
      {godowns.length > 1 ? <><Label>Place</Label><Chips value={gid} onChange={setGid} items={godowns.map((g) => ({ value: g.id, label: g.name }))} /></> : null}
      <Label>Reason</Label>
      <Chips value={reason} onChange={setReason} items={REASONS.map((r) => ({ value: r, label: r }))} />
      {error ? <Note bad>{error}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} disabled={!n || !vid || !gid} />
    </>
  );
}
