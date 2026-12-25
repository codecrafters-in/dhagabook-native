import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { bundledQty, roundQty, type BundleInfo, type DocBundle, type ProductDetail, type SalesItem } from "@dhagabook/shared";
import { api } from "./client";
import { expandBundles, type AddedBundles } from "./doc-bundle-logic";
import { friendlyError } from "./errors";
import { inr } from "./format";
import { useLoad } from "./hooks";
import { Ico } from "./icons";
import { bundleContents } from "./set-logic";
import { SheetFrame, Stepper } from "./ui-forms";
import { SearchBar } from "./ui-items";
import { Async, Button, Card, Note, Txt, t } from "./ui";

/** "Add from bundle": how many of each bundle go on the bill. Everything is looked up first, so a failed lookup leaves the bill as it was. */
export function BundleSheet({ visible, partyId, purchase, onClose, onAdd }: { visible: boolean; partyId?: string; purchase?: boolean; onClose: () => void; onAdd: (r: AddedBundles) => void }) {
  const list = useLoad(() => (visible ? api.get<BundleInfo[]>("/bundles").then((l) => l.filter((b) => !b.archived)) : Promise.resolve([] as BundleInfo[])), [visible]);
  const [n, setN] = useState<Record<string, number>>({}), [q, setQ] = useState(""), [busy, setBusy] = useState(false), [err, setErr] = useState("");
  useEffect(() => { if (visible) { setN({}); setQ(""); setErr(""); } }, [visible]);
  const picked = (list.data ?? []).map((b) => ({ b, n: n[b.id] ?? 0 })).filter((x) => x.n > 0), total = picked.reduce((a, x) => a + x.n, 0);
  async function add() {
    setBusy(true); setErr("");
    try {
      const src = new Map<string, { p: ProductDetail; items: SalesItem[] }>();
      await Promise.all([...new Set(picked.flatMap((x) => x.b.items.map((i) => i.productId)))].map(async (id) => {
        const p = await api.get<ProductDetail>(`/products/${id}`);
        src.set(id, { p, items: await api.get<SalesItem[]>("/sales/items", { q: p.designNo, partyId, purchase: purchase ? "1" : undefined }) });
      }));
      onAdd(expandBundles(picked, src)); onClose();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  const w = q.trim().toLowerCase();
  return (
    <SheetFrame visible={visible} title="Add from bundle" onClose={onClose} footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label={total ? `Add ${total} ${total === 1 ? "bundle" : "bundles"}` : "Add bundles"} onPress={() => void add()} busy={busy} disabled={!total} /></View>}>
      {(list.data?.length ?? 0) > 6 ? <SearchBar value={q} onChange={setQ} placeholder="Search bundle" /> : null}
      <Async load={list}>{(l) => l.length === 0 ? <Note>No bundles yet. Make one under Sets and bundles.</Note> : <>{l.filter((b) => !w || b.name.toLowerCase().includes(w)).map((b) => (
        <View key={b.id} style={{ gap: 6, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}>
          <Txt size={15} weight="600">{b.name}</Txt>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Txt size={12} tone={t.muted} style={{ flex: 1 }}>{`${bundleContents(b)} · ${b.onHand.reduce((a, o) => a + o.qty, 0)} made`}</Txt>
            <Stepper value={n[b.id] ?? 0} onChange={(v) => setN({ ...n, [b.id]: Math.floor(v) })} />
          </View>
        </View>
      ))}</>}</Async>
    </SheetFrame>
  );
}

/** The bundles on this bill, one row each: change how many, or take one off. Their sizes are on the lines below. */
export function BundleRows({ bundles, onCount }: { bundles: DocBundle[]; onCount: (i: number, n: number) => void }) {
  if (!bundles.length) return null;
  return (
    <Card title="Bundles" sub="The sizes inside are counted in the items below.">
      {bundles.map((b, i) => {
        const per = roundQty([...bundledQty([{ ...b, count: 1 }]).values()].reduce((a, x) => a + x, 0));
        return (
          <View key={`${b.id}${i}`} style={{ gap: 6, borderTopWidth: i ? 1 : 0, borderTopColor: t.line, paddingTop: i ? 10 : 0 }}>
            <View style={{ flexDirection: "row", alignItems: "center" }}>
              <View style={{ flex: 1 }}><Txt size={15} weight="600">{b.name}</Txt><Txt size={12} tone={t.muted}>{`Bundle of ${inr(per)} · ${inr(roundQty(per * b.count))} in all`}</Txt></View>
              <Pressable accessibilityRole="button" accessibilityLabel={`Remove ${b.name}`} onPress={() => onCount(i, 0)} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }}><Ico n="close" size={18} color={t.muted} /></Pressable>
            </View>
            <Stepper value={b.count} min={1} onChange={(v) => onCount(i, Math.max(1, Math.floor(v)))} />
          </View>
        );
      })}
    </Card>
  );
}
