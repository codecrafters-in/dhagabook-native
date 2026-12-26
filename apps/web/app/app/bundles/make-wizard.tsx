"use client";
import { useEffect, useMemo, useState } from "react";
import { type BundleInfo, type MasterItem, type ProductDetail, type SetInfo } from "@dhagabook/shared";
import { catalog, stock } from "../../lib/api";
import { Btn, DropSel } from "../../components/ds";
import { Modal, ModalActions } from "../../components/acct-ui";
import { useSession } from "../session";
import { fail } from "./bits";

/**
 * Make or open bundles, the Dhagabook way: pick a set or a bundle, type how many of each bundle, see the pieces needed against the pieces you have,
 * then one button. "Make what I can" fills every line with the most the stock allows.
 */
export function MakeWizard({ kind, sets, bundles, godowns, start, onClose, onDone }: { kind: "make" | "open"; sets: SetInfo[]; bundles: BundleInfo[]; godowns: MasterItem[]; start?: string; onClose: () => void; onDone: (m: string) => void }) {
  const s = useSession();
  const live = bundles.filter((b) => !b.archived);
  const sources = useMemo(() => [
    ...sets.filter((x) => !x.archived && live.some((b) => b.setId === x.id)).map((x) => ({ id: `s:${x.id}`, label: `Set · ${x.name}` })),
    ...live.filter((b) => !b.setId).map((b) => ({ id: `b:${b.id}`, label: `Bundle · ${b.name}` })),
  ], [sets, live]);
  const [src, setSrc] = useState(start ?? sources[0]?.id ?? ""), [g, setG] = useState(godowns[0]?.id ?? ""), [q, setQ] = useState<Record<string, string>>({});
  const [prods, setProds] = useState<Record<string, ProductDetail>>({}), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const lines = live.filter((b) => (src.startsWith("s:") ? b.setId === src.slice(2) : b.id === src.slice(2)));
  useEffect(() => {
    for (const pid of new Set(lines.flatMap((b) => b.items.map((i) => i.productId)))) if (!prods[pid]) void catalog.get(s.team.id, pid).then((d) => setProds((x) => ({ ...x, [pid]: d })), () => undefined);
  }, [src, bundles]);
  const variant = (i: BundleInfo["items"][number]) => prods[i.productId]?.variants.find((v) => v.sizeId === i.sizeId && (v.colourId ?? null) === (i.colourId ?? null) && !v.archived);
  const ready = (b: BundleInfo) => b.onHand.reduce((a, o) => a + o.qty, 0);
  const can = (b: BundleInfo): number => (kind === "open" ? ready(b) : b.items.every(variant) ? Math.max(0, Math.min(...b.items.map((i) => (prods[i.productId]?.trackStock === false ? 9999 : Math.floor((variant(i)?.stock ?? 0) / i.qty))))) : 0);
  const n = (b: BundleInfo) => Math.max(0, Math.floor(Number(q[b.id])) || 0);
  // pieces needed by everything typed, so two bundles that share a piece are counted together
  const parts = useMemo(() => {
    const m = new Map<string, { label: string; need: number; have: number }>();
    for (const b of lines) for (const i of b.items) { const v = variant(i), k = `${i.productId}|${i.sizeId}|${i.colourId ?? ""}`; const o = m.get(k) ?? { label: `${i.piece} ${[i.colour, i.size].filter(Boolean).join(" ")}`, need: 0, have: prods[i.productId]?.trackStock === false ? Infinity : v?.stock ?? 0 }; o.need += i.qty * n(b); m.set(k, o); }
    return [...m.values()].filter((p) => p.need > 0);
  }, [lines, q, prods]);
  const total = lines.reduce((a, b) => a + n(b), 0);
  async function save() {
    if (!total) return setError(kind === "make" ? "Type how many to make" : "Type how many to open");
    if (!g) return setError("Choose a godown");
    setBusy(true); setError(undefined);
    try { for (const b of lines) if (n(b) > 0) await stock.bundleMove(s.team.id, b.id, kind, { godownId: g, count: n(b) }); onDone(`${kind === "make" ? "Made" : "Opened"} ${total} ${total === 1 ? "bundle" : "bundles"}.`); } catch (e) { setError(fail(e)); setBusy(false); }
  }
  return (
    <Modal title={kind === "make" ? "Make bundles" : "Open bundles"} wide onClose={onClose} footer={<ModalActions onCancel={onClose} save={kind === "make" ? "Make" : "Open"} busy={busy} onSave={save} />}>
      {sources.length === 0 ? <p className="muted" style={{ margin: 0 }}>No sets or bundles yet. Make a set first and its bundles are made for you.</p> : <>
        <div className="fgrid">
          <DropSel label="Set or bundle" value={src} onChange={(v) => { setSrc(v); setQ({}); }} options={sources} />
          {godowns.length > 0 && <DropSel label="Godown" value={g} onChange={setG} options={godowns.map((x) => ({ id: x.id, label: x.name }))} />}
        </div>
        <div className="bs-wrap"><table className="tb bs-tb">
          <thead><tr><th>Bundle</th><th className="r">Ready</th>{kind === "make" && <th className="r">Can make</th>}<th className="r">{kind === "make" ? "Make" : "Open"}</th></tr></thead>
          <tbody>{lines.map((b) => <tr key={b.id}><td><b>{b.name}</b></td><td className="r">{ready(b)}</td>{kind === "make" && <td className="r">{can(b)}</td>}
            <td className="r"><input className="bs-in" inputMode="numeric" placeholder="0" aria-label={`${b.name} to ${kind}`} onFocus={(e) => e.currentTarget.select()} value={q[b.id] ?? ""} onChange={(e) => setQ((o) => ({ ...o, [b.id]: e.target.value.replace(/\D/g, "") }))} /></td></tr>)}</tbody>
        </table></div>
        <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Btn kind="soft" className="sm" onClick={() => setQ(Object.fromEntries(lines.map((b) => [b.id, String(can(b))])))}>{kind === "make" ? "Make what I can" : "Open all"}</Btn>
          <Btn kind="secondary" className="sm" onClick={() => setQ({})}>Clear</Btn>
        </p>
        {kind === "make" && parts.length > 0 && (
          <div className="bs-wrap"><table className="tb bs-tb">
            <thead><tr><th>Pieces needed</th><th className="r">Needed</th><th className="r">You have</th><th className="r">Short</th></tr></thead>
            <tbody>{parts.map((p, k) => <tr key={k}><td>{p.label}</td><td className="r">{p.need}</td><td className="r">{p.have === Infinity ? "Not counted" : p.have}</td><td className="r">{p.have < p.need ? <b className="err">{p.need - p.have}</b> : "–"}</td></tr>)}</tbody>
          </table></div>)}
        {error && <p className="err" role="alert">{error}</p>}
      </>}
    </Modal>
  );
}
