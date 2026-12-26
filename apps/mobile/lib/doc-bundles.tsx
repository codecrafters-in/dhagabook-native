import { useEffect, useState } from "react";
import { View } from "react-native";
import type { BundleInfo, ProductDetail, SalesItem } from "@dhagabook/shared";
import { api } from "./client";
import { expandBundles, type AddedBundles } from "./doc-bundle-logic";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { bundleContents } from "./set-logic";
import { SheetFrame } from "./ui-forms";
import { SearchBar } from "./ui-items";
import { Qty } from "./ui-sales";
import { Async, Button, Note, Txt, t } from "./ui";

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
        <View key={b.id} style={{ flexDirection: "row", alignItems: "center", gap: 10, borderTopWidth: 1, borderTopColor: t.line, paddingTop: 10 }}>
          <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
            <Txt size={15} weight="600" lines={1}>{b.name}</Txt>
            <Txt size={12} tone={t.muted} lines={1}>{bundleContents(b)}</Txt>
            <Txt size={12} tone={t.muted} lines={1}>{`${b.onHand.reduce((a, o) => a + o.qty, 0)} made`}</Txt>
          </View>
          <Qty compact value={n[b.id] ?? 0} onChange={(v) => setN((o) => ({ ...o, [b.id]: Math.floor(v) }))} />
        </View>
      ))}</>}</Async>
    </SheetFrame>
  );
}
