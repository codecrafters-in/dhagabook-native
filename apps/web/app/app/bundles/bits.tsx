"use client";
import { useEffect, useState } from "react";
import { StockPill } from "../../components/stock-quick";
import { bundlePart, type BundleInfo, type MasterItem } from "@dhagabook/shared";
import { ApiError, catalog, stock } from "../../lib/api";
import { Input, Sel } from "../../components/ds";
import { Modal, ModalActions } from "../../components/acct-ui";
import { useSession } from "../session";

export const fail = (e: unknown, d = "Something went wrong.") => (e instanceof ApiError ? e.message : d);

/** What is inside a bundle, as one line: colours, sizes and the piece count. */
export const contents = (b: BundleInfo): string => {
  const cols = [...new Set(b.items.map((i) => i.colour).filter(Boolean))], sz = [...new Set(b.items.map((i) => i.size))];
  return `${cols.join(", ")}${cols.length ? " · " : ""}${sz.join(", ")} · ${b.items.reduce((a, i) => a + i.qty, 0)} pcs`;
};

/** What one bundle costs a buyer: the price typed on the bundle, or each piece at its list price. */
export const bundlePrice = (b: BundleInfo): number => b.price ?? Math.round((b.items.reduce((a, i) => a + i.price * i.qty, 0) + (b.extra ?? []).reduce((a, x) => a + x.price * x.qty, 0)) * 100) / 100;

/** Make or open bundles of one bundle: how many, which godown, and what stock each piece has. */
export function Move({ b, kind, godowns, onClose, onDone }: { b: BundleInfo; kind: "make" | "open"; godowns: MasterItem[]; onClose: () => void; onDone: (m: string) => void }) {
  const s = useSession();
  const [g, setG] = useState(godowns[0]?.id ?? ""), [n, setN] = useState("1"), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [have, setHave] = useState<Record<string, { id: string; stock: number; free: boolean }>>({});
  useEffect(() => {
    if (kind !== "make") return;
    void Promise.all([...new Set(b.items.map((i) => i.productId))].map((id) => catalog.get(s.team.id, id))).then((ps) => setHave(Object.fromEntries(b.items.map((it, n) => { const v = ps.find((p) => p.id === it.productId)?.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null) && !x.archived); return [String(n), { id: v?.id ?? "", stock: v?.stock ?? 0, free: ps.find((p) => p.id === it.productId)?.trackStock === false }]; }))), () => undefined);
  }, [kind, b, s.team.id]);
  const count = Math.max(1, Math.floor(Number(n)) || 1);
  async function save() { setBusy(true); try { await stock.bundleMove(s.team.id, b.id, kind, { godownId: g, count: Math.floor(Number(n)) }); onDone(`${kind === "make" ? "Made" : "Opened"} ${n} × ${b.name}.`); } catch (e) { setError(fail(e)); setBusy(false); } }
  return (
    <Modal title={`${kind === "make" ? "Make" : "Open"} ${b.name}`} onClose={onClose} footer={<ModalActions onCancel={onClose} save={kind === "make" ? "Make" : "Open"} busy={busy} onSave={save} />}>
      <Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>
      <Input label="Number of bundles" type="number" min={1} value={n} onChange={(e) => setN(e.target.value)} />
      {kind === "make" && b.items.map((it, k) => { const h = have[String(k)]; if (!h?.id || h.free) return null; const need = it.qty * count; return (
        <p key={k} style={{ margin: 0, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span>{bundlePart(b, it)}: needs {need}</span>
          <StockPill variantId={h.id} label={`${b.name} ${bundlePart(b, it)}`} stock={h.stock} onChange={(v) => setHave((x) => ({ ...x, [String(k)]: { ...h, stock: v } }))} />
          {h.stock < need && <span className="err">short by {need - h.stock}</span>}</p>); })}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

