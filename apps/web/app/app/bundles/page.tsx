"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StockPill } from "../../components/stock-quick";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type SetInfo } from "@dhagabook/shared";
import { ApiError, catalog, settings, stock } from "../../lib/api";
import { Btn, Empty, Ico, Input, PageHead, Sel, Seg, TabsBar, Tbl, SkelRows, SkelBlock, ListToolbar, exportItems } from "../../components/ds";
import { Photo } from "../../components/photo";
import { Drop, Modal, ModalActions, Pick, RowMenu, downloadCsv } from "../../components/acct-ui";
import { useSession } from "../session";

type Tab = "set" | "bundle" | "drafts";
const fail = (e: unknown, d = "Something went wrong.") => (e instanceof ApiError ? e.message : d);

type PieceRow = { key: number; prod: ProductDetail | null; qty: string; price: string };
/** A set is its pieces (kurta, bottom, dupatta...) with a quantity each. One step: pieces, how bundles are made, done. */
function NewSet({ onClose, onDone }: { onClose: () => void; onDone: (m: string, setName: string) => void }) {
  const s = useSession();
  const [name, setName] = useState(""), [rule, setRule] = useState<"per_colour" | "per_size" | "none">("per_colour"), [each, setEach] = useState("1");
  const [rows, setRows] = useState<PieceRow[]>([{ key: 1, prod: null, qty: "1", price: "" }, { key: 2, prod: null, qty: "1", price: "" }]);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const patch = (k: number, p: Partial<PieceRow>) => setRows((o) => o.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const picked = rows.filter((r) => r.prod);
  const first = (picked[0]?.prod?.variants ?? []).filter((v) => !v.archived);
  const nCol = new Set(first.map((v) => v.colourId ?? "")).size, nSize = new Set(first.map((v) => v.sizeId)).size;
  const n = Math.max(1, Math.floor(Number(each)) || 1);
  const perSet = picked.reduce((a, r) => a + Math.max(1, Math.floor(Number(r.qty)) || 1), 0);
  const made = rule === "per_colour" ? nCol : rule === "per_size" ? nSize : 0;
  const per = rule === "per_colour" ? nSize * perSet * n : rule === "per_size" ? nCol * perSet * n : 0;
  async function save() {
    if (!name.trim()) return setError("Enter the set name");
    if (!picked.length) return setError("Choose at least one piece");
    setBusy(true); setError(undefined);
    try {
      await stock.createSet(s.team.id, { name: name.trim(), rule, qtyEach: n, pieces: picked.map((r) => ({ productId: r.prod!.id, qty: Math.max(1, Math.floor(Number(r.qty)) || 1), price: Number(r.price) || 0 })) });
      onDone(rule === "none" ? `Set ${name.trim()} added.` : `Set ${name.trim()} added with ${made} ${made === 1 ? "bundle" : "bundles"}.`, name.trim());
    } catch (e) { setError(fail(e)); setBusy(false); }
  }
  return (
    <Modal title="New set" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Create set and bundles" busy={busy} onSave={save} />}>
      <Input label="Set name" value={name} maxLength={70} autoFocus onChange={(e) => setName(e.target.value)} />
      <div className="nsp">
        <strong>Pieces in the set</strong>
        {rows.map((r, i) => (
          <div className="nsp-r" key={r.key}>
            <Pick label={`Piece ${i + 1}`} value={r.prod ? `${r.prod.designNo} · ${r.prod.name}` : ""} placeholder="Search kurta, bottom, dupatta…" load={async (t, sig) => (await catalog.list(s.team.id, { q: t.trim() }, sig)).items.filter((x) => !rows.some((o) => o.prod?.id === x.id)).slice(0, 8)} text={(p) => `${p.designNo} · ${p.name}`}
              onPick={async (p) => { const d = await catalog.get(s.team.id, p.id); patch(r.key, { prod: d, price: r.price || String(d.mrp || d.priceWholesale || "") }); if (!name.trim() && i === 0) setName(`Set ${d.designNo}`); }} />
            <Input label="Qty per set" type="number" min={1} value={r.qty} onChange={(e) => patch(r.key, { qty: e.target.value })} />
            <Input label="Price" type="number" min={0} value={r.price} onChange={(e) => patch(r.key, { price: e.target.value })} />
            {rows.length > 1 && <button type="button" className="iconbtn nsp-x" aria-label={`Remove piece ${i + 1}`} onClick={() => setRows((o) => o.filter((x) => x.key !== r.key))}><Ico n="close" size={18} /></button>}
          </div>))}
        {rows.length < 12 && <button type="button" className="lnk" onClick={() => setRows((o) => [...o, { key: Math.max(...o.map((x) => x.key)) + 1, prod: null, qty: "1", price: "" }])}>+ Add another piece</button>}
      </div>
      <div className="pills" role="group" aria-label="Bundles of this set">
        <button type="button" aria-pressed={rule === "per_colour"} onClick={() => setRule("per_colour")}>One colour, all sizes</button>
        <button type="button" aria-pressed={rule === "per_size"} onClick={() => setRule("per_size")}>One size, all colours</button>
        <button type="button" aria-pressed={rule === "none"} onClick={() => setRule("none")}>No bundle</button>
      </div>
      {rule !== "none" && <Input label="Sets of each in one bundle" type="number" min={1} value={each} onChange={(e) => setEach(e.target.value)} />}
      {picked.length > 0 && <p className="muted" style={{ margin: 0 }}>{rule === "none" ? "No bundles will be made now. You can make a bundle by hand later." : `Makes ${made} ${made === 1 ? "bundle" : "bundles"}, each with ${per} pieces (${picked.length} ${picked.length === 1 ? "piece" : "pieces"} × ${rule === "per_colour" ? `${nSize} sizes` : `${nCol} colours`} × ${n} ${n === 1 ? "set" : "sets"}).`}</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

type BKind = "colour" | "size" | "mix";
function MakeBundle({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [name, setName] = useState(""), [prod, setProd] = useState<ProductDetail | null>(null), [kind, setKind] = useState<BKind>("colour"), [fixed, setFixed] = useState("");
  const [q, setQ] = useState<Record<string, string>>({}), [fillAll, setFillAll] = useState("1");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const live = (prod?.variants ?? []).filter((v) => !v.archived);
  const colours = useMemo(() => [...new Map(live.map((v) => [v.colourId ?? "", v.colour ?? "No colour"]))], [live]);
  const sizes = useMemo(() => [...new Map(live.map((v) => [v.sizeId, v.size]))], [live]);
  // "colour": one colour, a quantity per size. "size": one size, a quantity per colour.
  const rows = live.filter((v) => (kind === "mix" ? true : kind === "colour" ? (v.colourId ?? "") === fixed : v.sizeId === fixed));
  const key = (v: (typeof live)[number]) => (kind === "colour" ? v.sizeId : kind === "size" ? v.colourId ?? "" : `${v.colourId ?? ""}|${v.sizeId}`);
  const label = (v: (typeof live)[number]) => (kind === "colour" ? v.size : kind === "size" ? v.colour ?? "No colour" : `${v.colour ?? "No colour"} ${v.size}`);
  const pick = (k: BKind, d: ProductDetail | null = prod) => { setKind(k); setQ({}); const l = (d?.variants ?? []).filter((v) => !v.archived)[0]; setFixed(k === "mix" ? "" : k === "colour" ? l?.colourId ?? "" : l?.sizeId ?? ""); };
  async function save() {
    const items = rows.filter((v) => Number(q[key(v)]) > 0).map((v) => ({ sizeId: v.sizeId, colourId: kind === "colour" ? null : v.colourId ?? null, qty: Math.floor(Number(q[key(v)])) }));
    if (!prod || !name.trim()) return setError("Enter a name and choose a design");
    if (!items.length) return setError("Add the pieces for at least one line");
    setBusy(true); setError(undefined);
    try { await stock.createBundle(s.team.id, { name: name.trim(), productId: prod.id, colourId: kind === "colour" ? fixed || null : null, items }); onDone(); } catch (e) { setError(fail(e)); setBusy(false); }
  }
  const total = rows.reduce((a, v) => a + (Math.floor(Number(q[key(v)])) || 0), 0);
  return (
    <Modal title="Make bundle" onClose={onClose} footer={<ModalActions onCancel={onClose} save="Create bundle" busy={busy} onSave={save} />}>
      <Input label="Bundle name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
      <Pick label="Design" value={prod ? `${prod.designNo} · ${prod.name}` : ""} placeholder="Search a design" load={async (t, sig) => (await catalog.list(s.team.id, { q: t.trim() }, sig)).items.slice(0, 8)} text={(p) => `${p.designNo} · ${p.name}`}
        onPick={async (p) => { const d = await catalog.get(s.team.id, p.id); setProd(d); pick(kind, d); }} />
      {prod && (
        <div className="pills" role="group" aria-label="Bundle type">
          <button type="button" aria-pressed={kind === "colour"} onClick={() => pick("colour")}>One colour, all sizes</button>
          <button type="button" aria-pressed={kind === "size"} onClick={() => pick("size")}>One size, all colours</button>
          <button type="button" aria-pressed={kind === "mix"} onClick={() => pick("mix")}>Mix: any colours and sizes</button>
        </div>)}
      {prod && kind === "colour" && <Sel label="Colour" value={fixed} onChange={(e) => { setFixed(e.target.value); setQ({}); }}>{colours.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Sel>}
      {prod && kind === "size" && <Sel label="Size" value={fixed} onChange={(e) => { setFixed(e.target.value); setQ({}); }}>{sizes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</Sel>}
      {prod && kind === "mix" && <p style={{ margin: 0, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span className="muted">Same pieces for every colour and size:</span><input type="number" min={1} aria-label="Same pieces for all" style={{ width: 80 }} value={fillAll} onChange={(e) => setFillAll(e.target.value)} /><Btn kind="secondary" onClick={() => setQ(Object.fromEntries(rows.map((v) => [key(v), fillAll])))}>Fill all</Btn><Btn kind="secondary" onClick={() => setQ({})}>Clear</Btn></p>}
      {rows.length > 0 && <div className="fgrid c3">{rows.map((v) => <Input key={key(v)} label={`Pieces of ${label(v)}`} type="number" min={0} value={q[key(v)] ?? ""} onChange={(e) => setQ((x) => ({ ...x, [key(v)]: e.target.value }))} />)}</div>}
      {rows.length > 0 && <p className="muted" style={{ margin: 0 }}>{total} pieces in one bundle. Leave a line empty to skip it. When you sell, you only type how many bundles.</p>}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

function Move({ b, kind, godowns, onClose, onDone }: { b: BundleInfo; kind: "make" | "open"; godowns: MasterItem[]; onClose: () => void; onDone: (m: string) => void }) {
  const s = useSession();
  const [g, setG] = useState(godowns[0]?.id ?? ""), [n, setN] = useState("1"), [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [have, setHave] = useState<Record<string, { id: string; stock: number }>>({});
  useEffect(() => {
    if (kind !== "make") return;
    void Promise.all([...new Set(b.items.map((i) => i.productId))].map((id) => catalog.get(s.team.id, id))).then((ps) => setHave(Object.fromEntries(b.items.map((it, n) => { const v = ps.find((p) => p.id === it.productId)?.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null) && !x.archived); return [String(n), { id: v?.id ?? "", stock: v?.stock ?? 0 }]; }))), () => undefined);
  }, [kind, b, s.team.id]);
  const count = Math.max(1, Math.floor(Number(n)) || 1);
  async function save() { setBusy(true); try { await stock.bundleMove(s.team.id, b.id, kind, { godownId: g, count: Math.floor(Number(n)) }); onDone(`${kind === "make" ? "Made" : "Opened"} ${n} × ${b.name}.`); } catch (e) { setError(fail(e)); setBusy(false); } }
  return (
    <Modal title={`${kind === "make" ? "Make" : "Open"} ${b.name}`} onClose={onClose} footer={<ModalActions onCancel={onClose} save={kind === "make" ? "Make" : "Open"} busy={busy} onSave={save} />}>
      <Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>
      <Input label="Number of bundles" type="number" min={1} value={n} onChange={(e) => setN(e.target.value)} />
      {kind === "make" && b.items.map((it, k) => { const h = have[String(k)]; if (!h?.id) return null; const need = it.qty * count; return (
        <p key={k} style={{ margin: 0, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}><span>{bundlePart(b, it)}: needs {need}</span>
          <StockPill variantId={h.id} label={`${b.name} ${bundlePart(b, it)}`} stock={h.stock} onChange={(v) => setHave((x) => ({ ...x, [String(k)]: { id: h.id, stock: v } }))} />
          {h.stock < need && <span className="err">short by {need - h.stock}</span>}</p>); })}
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

export default function Bundles() {
  const s = useSession();
  const [tab, setTab] = useState<Tab>("set");
  const [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [view, setView] = useState<"grid" | "list">("grid"), [q, setQ] = useState(""), [gf, setGf] = useState("");
  const [sets, setSets] = useState<SetInfo[] | null>(null), [bundles, setBundles] = useState<BundleInfo[] | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const [sel, setSel] = useState<string[]>([]), [selecting, setSelecting] = useState(false), [gone, setGone] = useState<BundleInfo[] | null>(null), [busy, setBusy] = useState(false);
  const [newSet, setNewSet] = useState(false), [goneSet, setGoneSet] = useState<SetInfo | null>(null), [make, setMake] = useState(false), [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null);
  const create = s.can("stock", "create"), edit = s.can("stock", "edit");
  useEffect(() => { settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  const load = useCallback(() => {
    stock.sets(s.team.id).then(setSets, (e) => setError(fail(e, "Could not load sets.")));
    stock.bundles(s.team.id).then(setBundles, (e) => setError(fail(e, "Could not load bundles.")));
  }, [s.team.id]);
  useEffect(load, [load]);
  const [prods, setProds] = useState<Record<string, ProductDetail>>({});
  useEffect(() => {
    for (const id of new Set((bundles ?? []).flatMap((b) => b.items.map((i) => i.productId)))) if (!prods[id]) void catalog.get(s.team.id, id).then((d) => setProds((x) => ({ ...x, [id]: d })), () => undefined);
  }, [bundles, prods, s.team.id]);
  const pieceOf = (_b: BundleInfo, i: BundleInfo["items"][number]) => prods[i.productId]?.variants.find((v) => v.sizeId === i.sizeId && (v.colourId ?? null) === (i.colourId ?? null) && !v.archived);
  const setPiece = (_b: BundleInfo, id: string, n: number) => setProds((x) => Object.fromEntries(Object.entries(x).map(([k, d]) => [k, d.variants.some((v) => v.id === id) ? { ...d, variants: d.variants.map((v) => (v.id === id ? { ...v, stock: n } : v)) } : d])));
  const contents = (b: BundleInfo) => { const cols = [...new Set(b.items.map((i) => i.colour).filter(Boolean))], sz = [...new Set(b.items.map((i) => i.size))]; return `${cols.join(", ")}${cols.length ? " · " : ""}${sz.join(", ")} · ${b.items.reduce((a, i) => a + i.qty, 0)} pcs`; };
  const gname = (id: string) => godowns.find((g) => g.id === id)?.name ?? "";
  const t = q.trim().toLowerCase();
  const shownBundles = (bundles ?? []).filter((b) => !b.archived && tab !== "drafts" && (!t || `${b.name} ${b.designNo}`.toLowerCase().includes(t)) && (!gf || b.onHand.some((o) => o.godownId === gf)));
  const exportCsv = () => tab === "bundle"
    ? downloadCsv("bundles.csv", [["Bundle", "Product", "Pieces", "In stock"], ...shownBundles.map((b) => [b.name, b.designNo, b.items.map((i) => `${bundlePart(b, i)}x${i.qty}`).join(" "), b.onHand.reduce((a, o) => a + o.qty, 0)])])
    : downloadCsv("sets.csv", [["Set", "Pieces", "Bundles", "Sets of each", "Made"], ...shownSets.map((x) => [x.name, x.pieces.map((p) => `${p.name} x${p.qty}`).join(" + "), x.bundles, x.qtyEach, x.made])]);
  const draftSets = (sets ?? []).filter((x) => x.archived);
  const draftBundles = (bundles ?? []).filter((b) => b.archived && !b.setId);
  const restore = (fn: () => Promise<unknown>, m: string) => fn().then(() => { setDone(m); load(); }, (e) => setError(fail(e)));
  const shownSets = (sets ?? []).filter((x) => !x.archived && (!t || `${x.name} ${x.pieces.map((p) => p.designNo + " " + p.name).join(" ")}`.toLowerCase().includes(t)));
  const canDel = edit && tab === "bundle";
  const picked = shownBundles.filter((b) => sel.includes(b.id));
  const toggle = (id: string, on: boolean) => setSel((c) => (on ? [...c, id] : c.filter((x) => x !== id)));
  async function confirmDelete() {
    if (!gone) return; setBusy(true); setError(undefined);
    try { for (const b of gone) await stock.archiveBundle(s.team.id, b.id, true); setDone(`${gone.length === 1 ? gone[0]!.name : `${gone.length} bundles`} moved to Drafts.`); setSel([]); setGone(null); load(); }
    catch (e) { setError(fail(e, "Could not delete.")); setGone(null); load(); } finally { setBusy(false); }
  }
  const gopts = [{ id: "", label: "All godowns" }, ...godowns.map((g) => ({ id: g.id, label: g.name }))];
  return (
    <>
      <PageHead title="Sets and bundles" sub="Make a set once and its bundles are made for you" primary={tab === "bundle" ? { label: "Make bundle", icon: "layers", onClick: () => setMake(true), hidden: !create } : { label: "New set", icon: "plus", onClick: () => setNewSet(true), hidden: !create }}
        more={[{ label: "Print labels", icon: "barcode", href: "/app/barcode-labels", keep: true }, ...(tab === "set" ? [{ label: "Make bundle by hand", icon: "layers" as const, onClick: () => setMake(true), hidden: !create }] : []), { label: selecting ? "Done selecting" : "Select", onClick: () => { setSelecting(!selecting); setSel([]); }, hidden: !(canDel && view === "grid" && shownBundles.length > 0) }, ...exportItems(exportCsv)]} />
      <TabsBar items={[{ id: "set", label: `Sets${sets ? ` (${sets.filter((x) => !x.archived).length})` : ""}` }, { id: "bundle", label: `Bundles${bundles ? ` (${bundles.filter((b) => !b.archived).length})` : ""}` }, ...(draftSets.length + draftBundles.length > 0 ? [{ id: "drafts", label: `Drafts (${draftSets.length + draftBundles.length})` }] : [])]} value={tab} onChange={(v) => { setTab(v as Tab); setSel([]); setSelecting(false); }} />
      {done && <p className="ok" role="status">{done}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: tab === "set" ? "Search set or design" : "Search bundle or design" }} active={gf ? 1 : 0} onClear={() => setGf("")}
        filters={<>
          {tab === "bundle" && <Drop label="All godowns" value={gf} options={gopts} onChange={setGf} active={!!gf} />}
          {tab === "bundle" && <Seg label="View" value={view} onChange={setView} items={[{ id: "grid", label: "Photo grid" }, { id: "list", label: "List" }]} />}
        </>} />
      {canDel && (selecting || (view === "list" && picked.length > 0)) && shownBundles.length > 0 && <div className="selbar" role="status"><span><b>{picked.length}</b> selected</span><button type="button" className="lnk" onClick={() => setSel(picked.length === shownBundles.length ? [] : shownBundles.map((b) => b.id))}>{picked.length === shownBundles.length ? "Clear selection" : "Select all"}</button><span className="sp" /><Btn kind="danger" disabled={!picked.length} onClick={() => setGone(picked)}>Delete{picked.length ? ` (${picked.length})` : ""}</Btn></div>}
      {tab === "drafts" ? (
        <Tbl cards min={560} head={[{ label: "Deleted" }, { label: "What" }, { label: "", w: 120 }]}>
          {draftSets.map((x) => <tr key={`s${x.id}`}><td className="b">{x.name}</td><td>Set · {x.pieces.map((p) => `${p.name} ×${p.qty}`).join(" + ")} · {x.bundles} {x.bundles === 1 ? "bundle" : "bundles"}</td><td className="act">{edit && <Btn kind="secondary" className="sm" onClick={() => void restore(() => stock.archiveSet(s.team.id, x.id, false), `Restored ${x.name}.`)}>Restore</Btn>}</td></tr>)}
          {draftBundles.map((b) => <tr key={`b${b.id}`}><td className="b">{b.name}</td><td>Bundle · {contents(b)}</td><td className="act">{edit && <Btn kind="secondary" className="sm" onClick={() => void restore(() => stock.archiveBundle(s.team.id, b.id, false), `Restored ${b.name}.`)}>Restore</Btn>}</td></tr>)}
          {draftSets.length + draftBundles.length === 0 && <tr><td colSpan={3}><Empty>Nothing in Drafts.</Empty></td></tr>}
        </Tbl>
      ) : tab === "set" ? (
        <Tbl cards min={640} head={[{ label: "Set" }, { label: "Pieces" }, { label: "Bundles" }, { label: "Made", right: true }, { label: "", w: 56 }]}>
          {!sets ? <SkelRows cols={5} /> : shownSets.length === 0 ? <tr><td colSpan={5}><Empty>No sets yet. Press New set: add the pieces and the bundles are made for you.</Empty></td></tr> : shownSets.map((x) => (
            <tr key={x.id} style={x.bundles > 0 ? { cursor: "pointer" } : undefined} onClick={(e) => { if (x.bundles > 0 && !(e.target as HTMLElement).closest("button,a")) { setQ(x.name); setTab("bundle"); } }}><td className="b">{x.name}</td>
              <td>{x.pieces.map((p) => `${p.name}${p.qty > 1 ? ` ×${p.qty}` : ""}`).join(" + ")}</td>
              <td>{x.rule === "per_colour" ? `${x.bundles} · one colour, all sizes` : x.rule === "per_size" ? `${x.bundles} · one size, all colours` : "No bundle"}{x.rule !== "none" && x.qtyEach > 1 ? ` · ${x.qtyEach} sets each` : ""}</td>
              <td className="r">{x.made}</td>
              <td className="act">{(create || edit) && <RowMenu items={[...(x.bundles > 0 ? [{ label: "See bundles", onClick: () => { setQ(x.name); setTab("bundle"); } }] : []), ...(edit ? [{ label: "Move to Drafts", danger: true, onClick: () => setGoneSet(x) }] : [])]} />}</td></tr>
          ))}
        </Tbl>
      ) : tab === "bundle" && view === "grid" ? (
        !bundles ? <div className="card"><SkelBlock /></div> : shownBundles.length === 0 ? <div className="card"><Empty>No bundles yet.</Empty></div> : (
          <div className="pcg">
            {shownBundles.map((b) => { const made = b.onHand.reduce((a, o) => a + o.qty, 0); return (
              <div key={b.id} className="pcd" style={sel.includes(b.id) ? { borderColor: "var(--g)", boxShadow: "0 0 0 2px var(--g-t2)" } : undefined}>
                <div className="im">{canDel && selecting && <label className="pcd-chk"><input type="checkbox" aria-label={`Select ${b.name}`} checked={sel.includes(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} /></label>}<Photo src={b.thumbUrl} lqip={b.lqip} alt={`${b.name} photo`} ratio="3 / 2" /></div>
                <div className="pb">
                  <strong>{b.name}</strong>
                  <span className="cd">{contents(b)}</span>
                  <span className="cd">{[...new Set(b.items.map((i) => i.piece))].join(" + ")}</span>
                  <div className="pr"><span className="pq">{made > 0 ? `${made} made` : "None made yet"}</span></div>
                  <div className="bactions">
                    {create && <Btn kind="secondary" onClick={() => setMove({ b, kind: "make" })}>Make bundles</Btn>}
                    {create && <Btn kind="secondary" onClick={() => setMove({ b, kind: "open" })}>Open bundles</Btn>}
                    {edit && <label className="btn soft"><Ico n="image" size={18} />{b.imageUrl ? "Change photo" : "Add photo"}<input type="file" accept="image/*" hidden aria-label={`${b.imageUrl ? "Change" : "Add"} photo for ${b.name}`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void stock.uploadBundleImage(s.team.id, b.id, f).then(load, (x) => setError(fail(x, "Could not upload the photo."))); }} /></label>}
                    {edit && <Btn kind="ghost" onClick={() => setGone([b])}>Delete</Btn>}
                  </div>
                </div>
              </div>); })}
          </div>)
      ) : tab === "bundle" ? (
        <Tbl cards min={760} head={[...(canDel ? [{ label: <input type="checkbox" aria-label="Select all" checked={shownBundles.length > 0 && picked.length === shownBundles.length} onChange={(e) => setSel(e.target.checked ? shownBundles.map((b) => b.id) : [])} />, w: 44 }] : []), { label: "Bundle" }, { label: "Product" }, { label: "Pieces and their stock" }, { label: "Bundles made", right: true }, { label: "Godown" }, { label: "", w: 56 }]}>
          {!bundles ? <SkelRows cols={7} /> : shownBundles.length === 0 ? <tr><td colSpan={7}><Empty>No bundles yet.</Empty></td></tr> : shownBundles.map((b) => (
            <tr key={b.id}>{canDel && <td className="chkc"><input type="checkbox" aria-label={`Select ${b.name}`} checked={sel.includes(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} /></td>}<td className="b">{b.name}</td><td>{b.designNo}</td><td><span style={{ display: "flex", flexWrap: "wrap", gap: "4px 14px" }}>{b.items.map((i, k) => { const v = pieceOf(b, i); return <span key={k}>{bundlePart(b, i)} x {i.qty}{v && <> · stock <StockPill bare variantId={v.id} label={`${b.name} ${bundlePart(b, i)}`} stock={v.stock} onChange={(n) => setPiece(b, v.id, n)} /></>}</span>; })}</span></td><td className="r">{b.onHand.reduce((a, o) => a + o.qty, 0)}{create && <> <Btn kind="secondary" className="sm" aria-label={`Make bundles of ${b.name}`} onClick={() => setMove({ b, kind: "make" })}>Make</Btn></>}</td><td>{b.onHand.map((o) => `${o.qty} in ${gname(o.godownId)}`).join(", ")}</td>
              <td className="act">{(create || edit) && <RowMenu items={[...(create ? [{ label: "Make bundles", onClick: () => setMove({ b, kind: "make" }) }, { label: "Open bundles", onClick: () => setMove({ b, kind: "open" }) }] : []), ...(edit ? [{ label: "Delete", danger: true, onClick: () => setGone([b]) }] : [])]} />}</td></tr>
          ))}
        </Tbl>
      ) : null}
      {newSet && <NewSet onClose={() => setNewSet(false)} onDone={(m, nm) => { setNewSet(false); setDone(m); setQ(nm); setTab(sets !== null ? "bundle" : "set"); load(); }} />}
      {goneSet && <Modal title="Move this set to Drafts?" onClose={() => setGoneSet(null)} footer={<><Btn kind="secondary" onClick={() => setGoneSet(null)}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => { setBusy(true); void stock.archiveSet(s.team.id, goneSet.id, true).then(() => { setDone(`${goneSet.name} moved to Drafts.`); setGoneSet(null); load(); }, (e) => { setError(fail(e)); setGoneSet(null); }).finally(() => setBusy(false)); }}>Delete</Btn></>}><p style={{ margin: 0 }}>{goneSet.name} and its {goneSet.bundles} {goneSet.bundles === 1 ? "bundle" : "bundles"} will move to Drafts. You can restore them from the Drafts tab. The pieces already in stock stay as they are.</p></Modal>}
      {make && <MakeBundle onClose={() => setMake(false)} onDone={() => { setMake(false); setTab("bundle"); load(); }} />}
      {move && <Move b={move.b} kind={move.kind} godowns={godowns} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setDone(m); setProds({}); load(); }} />}
      {gone && <Modal title={gone.length === 1 ? "Delete this bundle?" : `Delete ${gone.length} bundles?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep {gone.length === 1 ? "it" : "them"}</Btn><Btn kind="danger" busy={busy} onClick={() => void confirmDelete()}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>{gone.length === 1 ? gone[0]!.name : `${gone.length} bundles`} will move to Drafts. You can restore {gone.length === 1 ? "it" : "them"} from the Drafts tab. The pieces already in stock stay as they are.</p>
      </Modal>}
    </>
  );
}
