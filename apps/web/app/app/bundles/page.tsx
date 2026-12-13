"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StockPill } from "../../components/stock-quick";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type RollRow } from "@dhagabook/shared";
import { ApiError, catalog, settings, stock } from "../../lib/api";
import { Btn, Chip, Empty, Ico, Input, LinkBtn, PageHead, SearchBox, Sel, Seg, TabsBar, Tbl, SkelRows, SkelBlock } from "../../components/ds";
import { Photo } from "../../components/photo";
import { Drop, Modal, ModalActions, Pick, RowMenu, downloadCsv, qty } from "../../components/acct-ui";
import { useSession } from "../session";

type Tab = "roll" | "bundle" | "cut";
const fail = (e: unknown, d = "Something went wrong.") => (e instanceof ApiError ? e.message : d);

function AddRoll({ godowns, kind, onClose, onDone }: { godowns: MasterItem[]; kind: "roll" | "cut"; onClose: () => void; onDone: () => void }) {
  const s = useSession();
  const [hit, setHit] = useState<{ variantId: string; label: string } | null>(null);
  const [g, setG] = useState(godowns[0]?.id ?? ""), [len, setLen] = useState(""), [no, setNo] = useState(""), [add, setAdd] = useState(true), [k, setK] = useState(kind);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  async function save() {
    if (!hit) return setError("Choose a product");
    if (!(Number(len) > 0)) return setError("Enter the length in metres");
    setBusy(true); setError(undefined);
    try { await stock.addRoll(s.team.id, { variantId: hit.variantId, godownId: g, length: Number(len), kind: k, number: no.trim() || undefined, addToStock: add }); onDone(); } catch (e) { setError(fail(e)); setBusy(false); }
  }
  return (
    <Modal title={k === "roll" ? "Add roll" : "Add cut piece"} onClose={onClose} footer={<ModalActions onCancel={onClose} save="Save" busy={busy} onSave={save} />}>
      <Pick label="Product" value={hit?.label ?? ""} placeholder="Search a product or colour" load={(q, sig) => stock.variants(s.team.id, q, g, sig)} text={(h) => h.label} onPick={(h) => setHit(h)} />
      <div className="fgrid">
        <Sel label="Type" value={k} onChange={(e) => setK(e.target.value as "roll" | "cut")}><option value="roll">Roll (thaan)</option><option value="cut">Cut piece</option></Sel>
        <Input label="Length (m)" type="number" min={0} step="0.01" value={len} onChange={(e) => setLen(e.target.value)} />
        <Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel>
        <Input label="Roll number" value={no} onChange={(e) => setNo(e.target.value)} hint="Leave empty to number it automatically" />
      </div>
      <label className="chk"><input type="checkbox" checked={add} onChange={(e) => setAdd(e.target.checked)} />Also add this length to the stock</label>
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
    void catalog.get(s.team.id, b.productId).then((p) => setHave(Object.fromEntries(b.items.map((it, n) => { const v = p.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null) && !x.archived); return [String(n), { id: v?.id ?? "", stock: v?.stock ?? 0 }]; }))), () => undefined);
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
  const [tab, setTab] = useState<Tab>("bundle");
  const [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [view, setView] = useState<"grid" | "list">("grid"), [q, setQ] = useState(""), [gf, setGf] = useState(""), [pf, setPf] = useState(""), [free, setFree] = useState(false);
  const [rolls, setRolls] = useState<RollRow[] | null>(null), [bundles, setBundles] = useState<BundleInfo[] | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const [sel, setSel] = useState<string[]>([]), [selecting, setSelecting] = useState(false), [gone, setGone] = useState<BundleInfo[] | null>(null), [busy, setBusy] = useState(false);
  const [addRoll, setAddRoll] = useState(false), [make, setMake] = useState(false), [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null), [promise, setPromise] = useState<RollRow | null>(null), [to, setTo] = useState("");
  const create = s.can("stock", "create"), edit = s.can("stock", "edit");
  useEffect(() => { settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  const load = useCallback(() => {
    stock.rolls(s.team.id, {}).then(setRolls, (e) => setError(fail(e, "Could not load rolls.")));
    stock.bundles(s.team.id).then(setBundles, (e) => setError(fail(e, "Could not load bundles.")));
  }, [s.team.id]);
  useEffect(load, [load]);
  const [prods, setProds] = useState<Record<string, ProductDetail>>({});
  useEffect(() => {
    for (const id of new Set((bundles ?? []).map((b) => b.productId))) if (!prods[id]) void catalog.get(s.team.id, id).then((d) => setProds((x) => ({ ...x, [id]: d })), () => undefined);
  }, [bundles, prods, s.team.id]);
  const pieceOf = (b: BundleInfo, i: BundleInfo["items"][number]) => prods[b.productId]?.variants.find((v) => v.sizeId === i.sizeId && (v.colourId ?? null) === (i.colourId ?? null) && !v.archived);
  const setPiece = (b: BundleInfo, id: string, n: number) => setProds((x) => { const d = x[b.productId]; return d ? { ...x, [b.productId]: { ...d, variants: d.variants.map((v) => (v.id === id ? { ...v, stock: n } : v)) } } : x; });
  const gname = (id: string) => godowns.find((g) => g.id === id)?.name ?? "";
  const kindRows = (rolls ?? []).filter((r) => r.kind === (tab === "cut" ? "cut" : "roll"));
  const products = useMemo(() => [...new Map(kindRows.map((r) => [r.productId, r.name])).entries()], [kindRows]);
  const t = q.trim().toLowerCase();
  const shownRolls = kindRows.filter((r) => (!t || `${r.number} ${r.name} ${r.colour ?? ""}`.toLowerCase().includes(t)) && (!gf || r.godownId === gf) && (!pf || r.productId === pf) && (!free || r.status === "free"));
  const shownBundles = (bundles ?? []).filter((b) => !b.archived && (!t || `${b.name} ${b.designNo}`.toLowerCase().includes(t)) && (!gf || b.onHand.some((o) => o.godownId === gf)));
  const status = (r: RollRow) => r.status === "free" ? <Chip tone="green">Free</Chip> : r.status === "promised" ? <Chip tone="yellow">Promised{r.promisedTo ? ` to ${r.promisedTo}` : ""}</Chip> : <Chip tone="grey">Sold</Chip>;
  const setStatus = (r: RollRow, st: string, p = "") => stock.setRoll(s.team.id, r.id, { status: st, promisedTo: p }).then(load, (e) => setError(fail(e)));
  const exportCsv = () => tab === "bundle"
    ? downloadCsv("bundles.csv", [["Bundle", "Product", "Pieces", "In stock"], ...shownBundles.map((b) => [b.name, b.designNo, b.items.map((i) => `${bundlePart(b, i)}x${i.qty}`).join(" "), b.onHand.reduce((a, o) => a + o.qty, 0)])])
    : downloadCsv("rolls.csv", [["Roll", "Product", "Color", "Length (m)", "Godown", "Status"], ...shownRolls.map((r) => [r.number, r.name, r.colour ?? "", r.length, r.godown, r.status])]);
  const canDel = edit && tab === "bundle";
  const picked = shownBundles.filter((b) => sel.includes(b.id));
  const toggle = (id: string, on: boolean) => setSel((c) => (on ? [...c, id] : c.filter((x) => x !== id)));
  async function confirmDelete() {
    if (!gone) return; setBusy(true); setError(undefined);
    try { for (const b of gone) await stock.archiveBundle(s.team.id, b.id, true); setDone(`Deleted ${gone.length === 1 ? gone[0]!.name : `${gone.length} bundles`}.`); setSel([]); setGone(null); load(); }
    catch (e) { setError(fail(e, "Could not delete.")); setGone(null); load(); } finally { setBusy(false); }
  }
  const gopts = [{ id: "", label: "All godowns" }, ...godowns.map((g) => ({ id: g.id, label: g.name }))];
  return (
    <>
      <PageHead title="Bundles and rolls" sub="Every roll (thaan) and lot with its own label">
        <LinkBtn kind="secondary" icon="print" href="/app/barcode-labels">Print labels</LinkBtn>
        {create && tab !== "bundle" && <Btn kind="secondary" icon="plus" onClick={() => setAddRoll(true)}>{tab === "roll" ? "Add roll" : "Add cut piece"}</Btn>}
        {create && <Btn icon="layers" className={tab === "bundle" ? undefined : "hide-sm"} onClick={() => setMake(true)}>Make bundle</Btn>}
      </PageHead>
      <TabsBar items={[{ id: "bundle", label: "Bundles" }, { id: "roll", label: "Rolls" }, { id: "cut", label: "Cut pieces" }]} value={tab} onChange={(v) => { setTab(v as Tab); setPf(""); }} />
      {done && <p className="ok" role="status">{done}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="stk-bar">
        <div>
          <SearchBox value={q} onChange={setQ} placeholder="Search roll or product" />
          <Drop label="All godowns" value={gf} options={gopts} onChange={setGf} active={!!gf} />
          {tab !== "bundle" && <Drop label="All products" value={pf} options={[{ id: "", label: "All products" }, ...products.map(([id, n]) => ({ id, label: n }))]} onChange={setPf} active={!!pf} />}
          {tab !== "bundle" && <Drop label="Free only" value={free ? "1" : ""} options={[{ id: "", label: "All statuses" }, { id: "1", label: "Free only" }]} onChange={(v) => setFree(v === "1")} active={free} />}
        </div>
        <div style={{ marginInlineStart: "auto" }}>
          {canDel && view === "grid" && shownBundles.length > 0 && <Btn kind="secondary" onClick={() => { setSelecting(!selecting); setSel([]); }}>{selecting ? "Done" : "Select"}</Btn>}
          {tab === "bundle" && <Seg label="View" value={view} onChange={setView} items={[{ id: "grid", label: "Photo grid" }, { id: "list", label: "List" }]} />}
          <Btn kind="secondary" icon="download" onClick={exportCsv}>Export</Btn>
        </div>
      </div>
      {canDel && (selecting || (view === "list" && picked.length > 0)) && shownBundles.length > 0 && <div className="selbar" role="status"><span><b>{picked.length}</b> selected</span><button type="button" className="lnk" onClick={() => setSel(picked.length === shownBundles.length ? [] : shownBundles.map((b) => b.id))}>{picked.length === shownBundles.length ? "Clear selection" : "Select all"}</button><span className="sp" /><Btn kind="danger" disabled={!picked.length} onClick={() => setGone(picked)}>Delete{picked.length ? ` (${picked.length})` : ""}</Btn></div>}
      {tab === "bundle" && view === "grid" ? (
        !bundles ? <div className="card"><SkelBlock /></div> : shownBundles.length === 0 ? <div className="card"><Empty>No bundles yet.</Empty></div> : (
          <div className="pcg">
            {shownBundles.map((b) => { const made = b.onHand.reduce((a, o) => a + o.qty, 0); const per = b.items.reduce((a, i) => a + i.qty, 0); return (
              <div key={b.id} className="pcd" style={sel.includes(b.id) ? { borderColor: "var(--g)", boxShadow: "0 0 0 2px var(--g-t2)" } : undefined}>
                <div className="im">{canDel && selecting && <label className="pcd-chk"><input type="checkbox" aria-label={`Select ${b.name}`} checked={sel.includes(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} /></label>}<Photo src={b.thumbUrl} lqip={b.lqip} alt={`${b.name} photo`} ratio="3 / 2" /></div>
                <div className="pb">
                  <strong>{b.name}</strong>
                  <span className="cd">{b.designNo} · {per} per bundle</span>
                  <span className="cd">{b.items.map((i) => `${bundlePart(b, i)} × ${i.qty}`).join(" · ")}</span>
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
      ) : (
        <Tbl cards min={760} head={[{ label: tab === "roll" ? "Roll" : "Piece" }, { label: "Product" }, { label: "Color" }, { label: "Length (m)", right: true }, { label: "Godown" }, { label: "Status" }, { label: "", w: 56 }]}>
          {!rolls ? <SkelRows cols={7} /> : shownRolls.length === 0 ? <tr><td colSpan={7}><Empty>{tab === "roll" ? "No rolls yet. Add one to give it its own label." : "No cut pieces yet."}</Empty></td></tr> : shownRolls.map((r) => (
            <tr key={r.id}><td className="b">{r.number}</td><td>{r.name}</td><td>{r.colour}</td><td className="r">{qty(r.length)}</td><td>{r.godown}</td><td>{status(r)}</td>
              <td className="act">{edit && <RowMenu items={[...(r.status !== "free" ? [{ label: "Mark as free", onClick: () => void setStatus(r, "free") }] : []), ...(r.status !== "promised" ? [{ label: "Promise to a customer", onClick: () => { setTo(""); setPromise(r); } }] : []), ...(r.status !== "sold" ? [{ label: "Mark as sold", onClick: () => void setStatus(r, "sold") }] : [])]} />}</td></tr>
          ))}
        </Tbl>
      )}
      {addRoll && <AddRoll godowns={godowns} kind={tab === "cut" ? "cut" : "roll"} onClose={() => setAddRoll(false)} onDone={() => { setAddRoll(false); load(); }} />}
      {make && <MakeBundle onClose={() => setMake(false)} onDone={() => { setMake(false); setTab("bundle"); load(); }} />}
      {move && <Move b={move.b} kind={move.kind} godowns={godowns} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setDone(m); setProds({}); load(); }} />}
      {promise && <Modal title={`Promise ${promise.number}`} onClose={() => setPromise(null)} footer={<ModalActions onCancel={() => setPromise(null)} save="Save" onSave={() => { void setStatus(promise, "promised", to.trim()); setPromise(null); }} />}><Input label="Promised to" value={to} maxLength={60} onChange={(e) => setTo(e.target.value)} placeholder="Order number or customer" /></Modal>}
      {gone && <Modal title={gone.length === 1 ? "Delete this bundle?" : `Delete ${gone.length} bundles?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep {gone.length === 1 ? "it" : "them"}</Btn><Btn kind="danger" busy={busy} onClick={() => void confirmDelete()}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>{gone.length === 1 ? gone[0]!.name : `${gone.length} bundles`} will be removed from the list. The pieces already in stock stay as they are.</p>
      </Modal>}
    </>
  );
}
