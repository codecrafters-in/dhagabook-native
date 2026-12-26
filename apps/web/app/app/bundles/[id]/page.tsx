"use client";
import { toArchive } from "../../../lib/archive-words";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { type BundleInfo, type MasterItem, type ProductDetail } from "@dhagabook/shared";
import { catalog, settings, stock } from "../../../lib/api";
import { Btn, Card, Empty, Ico, Input, Kpi, PageHead, SkelBlock, Tbl } from "../../../components/ds";
import { Photo } from "../../../components/photo";
import { Modal } from "../../../components/acct-ui";
import { StockPill } from "../../../components/stock-quick";
import { useSession } from "../../session";
import { Move, bundlePrice, contents, fail } from "../bits";
import { BundleEditor } from "../new-bundle";

/** One bundle, as in Dhagabook: how many are ready and can be made, what is inside with the stock of each piece, then Make or Open. */
export default function BundlePage() {
  const { id } = useParams<{ id: string }>();
  return id === "new" ? <NewBundlePage /> : <BundleView id={id} />;
}

function NewBundlePage() {
  const r = useRouter(), s = useSession();
  return <BundleEditor onClose={() => r.push("/app/bundles")} onDone={(nm) => void stock.bundles(s.team.id).then((l) => { const f = l.find((x) => x.name === nm); r.replace(f ? `/app/bundles/${f.id}` : "/app/bundles"); }, () => r.replace("/app/bundles"))} />;
}

function BundleView({ id }: { id: string }) {
  const s = useSession(), r = useRouter();
  const [b, setB] = useState<BundleInfo | null | undefined>(undefined), [prods, setProds] = useState<Record<string, ProductDetail>>({}), [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [move, setMove] = useState<"make" | "open" | null>(null), [gone, setGone] = useState(false), [msg, setMsg] = useState<string>(), [error, setError] = useState<string>();
  const create = s.can("stock", "create"), edit = s.can("stock", "edit");
  const load = useCallback(() => { void stock.bundles(s.team.id).then((l) => setB(l.find((x) => x.id === id) ?? null), (e) => setError(fail(e))); }, [s.team.id, id]);
  useEffect(load, [load]);
  useEffect(() => { void settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  useEffect(() => {
    if (!b) return;
    for (const pid of new Set(b.items.map((i) => i.productId))) void catalog.get(s.team.id, pid).then((d) => setProds((x) => ({ ...x, [pid]: d })), () => undefined);
  }, [b, s.team.id]);
  if (b === undefined) return <div className="card"><SkelBlock /></div>;
  if (b === null) return <div className="card"><Empty>This bundle was not found.</Empty></div>;
  const piece = (i: BundleInfo["items"][number]) => prods[i.productId]?.variants.find((v) => v.sizeId === i.sizeId && (v.colourId ?? null) === (i.colourId ?? null) && !v.archived);
  const setStock = (vid: string, n: number) => setProds((x) => Object.fromEntries(Object.entries(x).map(([k, d]) => [k, { ...d, variants: d.variants.map((v) => (v.id === vid ? { ...v, stock: n } : v)) }])));
  const tracked = (i: BundleInfo["items"][number]) => prods[i.productId]?.trackStock !== false;
  const can = b.items.every((i) => piece(i)) ? Math.max(0, Math.min(...b.items.map((i) => (tracked(i) ? Math.floor((piece(i)?.stock ?? 0) / i.qty) : Infinity)))) : null;
  const ready = b.onHand.reduce((a, o) => a + o.qty, 0), per = b.items.reduce((a, i) => a + i.qty, 0);
  return (
    <>
      <PageHead title={b.name} sub={contents(b)} crumbs={[{ href: "/app/bundles", label: "Sets and bundles" }, ...(b.setId ? [{ href: `/app/bundles/sets/${b.setId}`, label: "Set" }] : []), { label: b.name }]}
        primary={create && !b.archived ? { label: "Make bundles", icon: "layers", onClick: () => setMove("make") } : undefined}
        more={[...(create && !b.archived ? [{ label: "Open bundles", icon: "box" as const, onClick: () => setMove("open"), keep: true }] : []), { label: "Print labels", icon: "barcode" as const, href: "/app/barcode-labels" }, ...(edit ? [{ label: b.archived ? "Restore bundle" : "Delete bundle", onClick: () => { if (b.archived) void stock.archiveBundle(s.team.id, b.id, false).then(load, (e) => setError(fail(e))); else setGone(true); } }] : [])]} />
      {msg && <p className="ok" role="status">{msg}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {b.archived && <p className="muted" role="status">This bundle is in the Archive. Restore it to use it again.</p>}
      <div className="kpis">
        <Kpi tone="green" label="Ready" value={String(ready)} note="bundles in stock" />
        <Kpi tone="purple" label="Can make" value={can === null ? "…" : String(can)} note="from the pieces in stock" />
        <Kpi tone="blue" label="Pieces" value={String(per)} note="in one bundle" />
        <Kpi tone="orange" label="Price" value={`₹${bundlePrice(b).toLocaleString("en-IN")}`} note={b.price !== null ? "price you set" : "pieces at their price"} />
      </div>
      {edit && <PriceBox b={b} tid={s.team.id} reload={load} setError={setError} setMsg={setMsg} />}
      <div className="two-col">
        <Card title="What is inside" sub="Stock is what you have loose. Touch a number to change it.">
          <Tbl min={440} head={[{ label: "Piece" }, { label: "Qty", right: true }, { label: "In stock", right: true }, { label: "Price", right: true }]}>
            {b.items.map((i, k) => { const v = piece(i); return (
              <tr key={k}><td className="b">{i.piece}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{[i.colour, i.size].filter(Boolean).join(" · ")}</small></td><td className="r">{i.qty}</td>
                <td className="r">{v && !tracked(i) ? "Not counted" : v ? <StockPill variantId={v.id} label={`${i.piece} ${i.colour} ${i.size}`} stock={v.stock} onChange={(n) => setStock(v.id, n)} /> : "…"}{v && tracked(i) && v.stock < i.qty && <small className="err" style={{ display: "block" }}>short by {i.qty - v.stock}</small>}</td>
                <td className="r">₹{(i.price * i.qty).toLocaleString("en-IN")}</td></tr>); })}
            {(b.extra ?? []).map((x, k) => <tr key={`x${k}`}><td className="b">{x.name}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>Custom piece, no stock</small></td><td className="r">{x.qty}</td><td className="r">–</td><td className="r">₹{(x.price * x.qty).toLocaleString("en-IN")}</td></tr>)}
          </Tbl>
        </Card>
        <Card title="Photo">
          <Photo src={b.imageUrl ?? b.thumbUrl} lqip={b.lqip} alt={`${b.name} photo`} ratio="3 / 2" />
          {edit && <div className="ph-a"><label className="btn soft"><Ico n="image" size={18} />{b.imageUrl ? "Change photo" : "Add photo"}<input type="file" accept="image/*" hidden aria-label={`${b.imageUrl ? "Change" : "Add"} photo`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void stock.uploadBundleImage(s.team.id, b.id, f).then(load, (x) => setError(fail(x))); }} /></label></div>}
        </Card>
      </div>
      {move && <Move b={b} kind={move} godowns={godowns} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setMsg(m); setProds({}); load(); }} />}
      {gone && <Modal title={`Delete ${b.name}?`} onClose={() => setGone(false)} footer={<><Btn kind="secondary" onClick={() => setGone(false)}>Keep it</Btn><Btn kind="danger" onClick={() => void stock.archiveBundle(s.team.id, b.id, true).then(() => r.replace("/app/bundles"), (e) => { setError(fail(e)); setGone(false); })}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>{toArchive("Stock stays as it is.")}</p>
      </Modal>}
    </>
  );
}

/** The price of this bundle. Empty means the pieces added up. */
function PriceBox({ b, tid, reload, setError, setMsg }: { b: BundleInfo; tid: string; reload: () => void; setError: (m: string | undefined) => void; setMsg: (m: string) => void }) {
  const [v, setV] = useState(b.price === null ? "" : String(b.price)), [busy, setBusy] = useState(false);
  useEffect(() => { setV(b.price === null ? "" : String(b.price)); }, [b.price]);
  const same = (b.price === null ? "" : String(b.price)) === v.trim();
  async function save() {
    setBusy(true); setError(undefined);
    try { await stock.setBundlePrice(tid, b.id, v.trim() === "" ? null : Number(v)); setMsg(v.trim() === "" ? "Price back to the pieces added up." : "Price saved."); reload(); } catch (e) { setError(fail(e)); } finally { setBusy(false); }
  }
  return (
    <Card title="Price of this bundle" sub="Type your own price, or leave empty to add up the pieces.">
      <div className="fld-row flex">
        <Input label="Price" type="number" min={0} value={v} placeholder={`₹${bundlePrice({ ...b, price: null }).toLocaleString("en-IN")} from pieces`} onChange={(e) => setV(e.target.value)} />
        <Btn busy={busy} disabled={same} onClick={() => void save()}>Save price</Btn>
        {b.price !== null && <Btn kind="secondary" onClick={() => setV("")}>Use pieces price</Btn>}
      </div>
    </Card>
  );
}
