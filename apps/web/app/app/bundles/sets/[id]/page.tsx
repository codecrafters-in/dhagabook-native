"use client";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { type BundleInfo, type MasterItem, type SetInfo } from "@dhagabook/shared";
import { catalog, settings, stock } from "../../../../lib/api";
import { Btn, Card, Empty, Kpi, PageHead, SkelBlock, Swatch, Tbl } from "../../../../components/ds";
import { DropSel } from "../../../../components/ds";
import { Modal, ModalActions, Pick } from "../../../../components/acct-ui";
import { useSession } from "../../../session";
import { Move, contents, fail } from "../../bits";

/** One set: its colours and sizes, its pieces, its bundles (make or open them right here), custom bundle and changes for one colour/size. */
export default function SetPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession(), r = useRouter();
  const [set, setSet] = useState<SetInfo | null | undefined>(undefined), [bundles, setBundles] = useState<BundleInfo[] | null>(null), [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null), [custom, setCustom] = useState(false), [gone, setGone] = useState(false);
  const [msg, setMsg] = useState<string>(), [error, setError] = useState<string>();
  const create = s.can("stock", "create"), edit = s.can("stock", "edit");
  const load = useCallback(() => {
    void stock.sets(s.team.id).then((l) => setSet(l.find((x) => x.id === id) ?? null), (e) => setError(fail(e)));
    void stock.bundles(s.team.id).then((l) => setBundles(l.filter((b) => b.setId === id)), () => undefined);
  }, [s.team.id, id]);
  useEffect(load, [load]);
  useEffect(() => { void settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  if (set === undefined) return <div className="card"><SkelBlock /></div>;
  if (set === null) return <div className="card"><Empty>This set was not found.</Empty></div>;
  const mine = (bundles ?? []).filter((b) => !b.archived);
  const made = mine.reduce((a, b) => a + b.onHand.reduce((x, o) => x + o.qty, 0), 0);
  const perSet = set.pieces.reduce((a, p) => a + p.qty, 0);
  return (
    <>
      <PageHead title={set.name} sub={`Set · ${set.pieces.map((p) => `${p.name}${p.qty > 1 ? ` ×${p.qty}` : ""}`).join(" + ")}`} crumbs={[{ href: "/app/bundles", label: "Sets and bundles" }, { label: set.name }]}
        primary={create && !set.archived ? { label: "Build custom bundle", icon: "plus", onClick: () => setCustom(true) } : undefined}
        more={edit ? [{ label: set.archived ? "Restore set" : "Move to Drafts", onClick: () => { if (set.archived) void stock.archiveSet(s.team.id, set.id, false).then(load, (e) => setError(fail(e))); else setGone(true); } }] : []} />
      {msg && <p className="ok" role="status">{msg}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {set.archived && <p className="muted" role="status">This set is in Drafts. Restore it to use it again.</p>}
      <div className="kpis">
        <Kpi tone="purple" label="Bundles" value={String(mine.length)} note={set.rule === "per_colour" ? "one colour, all sizes" : set.rule === "per_size" ? "one size, all colours" : "made by hand"} />
        <Kpi tone="green" label="Bundles made" value={String(made)} note="ready in stock" />
        <Kpi tone="blue" label="Pieces per set" value={String(perSet)} note={`${set.pieces.length} ${set.pieces.length === 1 ? "piece" : "pieces"}`} />
      </div>
      <div className="two-col">
        <Card title="Pieces in the set">
          <Tbl min={360} head={[{ label: "Piece" }, { label: "Qty per set", right: true }, { label: "Price", right: true }]}>
            {set.pieces.map((p) => <tr key={p.productId}><td className="b">{p.name}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{p.designNo}</small></td><td className="r">{p.qty}</td><td className="r">{p.price ? `₹${p.price.toLocaleString("en-IN")}` : "–"}</td></tr>)}
          </Tbl>
        </Card>
        <Card title="Colors and sizes" sub="Every piece of the set has these.">
          <div className="chips2" style={{ marginBottom: 10 }}>{set.colours.length ? set.colours.map((c) => <span key={c.id} className="chip2" aria-pressed="false"><Swatch hex={c.hex ?? "#DCE8E1"} size={16} />{c.name}</span>) : <span className="muted">No colors</span>}</div>
          <div className="chips2">{set.sizes.length ? set.sizes.map((z) => <span key={z.id} className="chip2" aria-pressed="false">{z.name}</span>) : <span className="muted">No sizes saved</span>}</div>
        </Card>
      </div>
      <Card title="Bundles of this set" sub="Make or open them right here.">
        <Tbl cards min={640} head={[{ label: "Bundle" }, { label: "Contains" }, { label: "Made", right: true }, { label: "", w: 220 }]}>
          {!bundles ? <tr><td colSpan={4}><SkelBlock /></td></tr> : mine.length === 0 ? <tr><td colSpan={4}><Empty>No bundles yet. Build a custom bundle from this set.</Empty></td></tr> : mine.map((b) => (
            <tr key={b.id}><td className="b">{b.name}</td><td>{contents(b)}</td><td className="r">{b.onHand.reduce((a, o) => a + o.qty, 0)}</td>
              <td className="r">{create && <><Btn kind="soft" className="sm" onClick={() => setMove({ b, kind: "make" })}>Make</Btn> <Btn kind="secondary" className="sm" onClick={() => setMove({ b, kind: "open" })}>Open</Btn></>}</td></tr>))}
        </Tbl>
      </Card>
      <Changes set={set} tid={s.team.id} canEdit={edit} reload={load} setMsg={setMsg} setError={setError} />
      {move && <Move b={move.b} kind={move.kind} godowns={godowns} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setMsg(m); load(); }} />}
      {custom && <Custom set={set} tid={s.team.id} onClose={() => setCustom(false)} onDone={(m) => { setCustom(false); setMsg(m); load(); }} />}
      {gone && <Modal title="Move this set to Drafts?" onClose={() => setGone(false)} footer={<><Btn kind="secondary" onClick={() => setGone(false)}>Keep it</Btn><Btn kind="danger" onClick={() => void stock.archiveSet(s.team.id, set.id, true).then(() => r.replace("/app/bundles"), (e) => { setError(fail(e)); setGone(false); })}>Move to Drafts</Btn></>}>
        <p style={{ margin: 0 }}>{set.name} and its bundles move to Drafts. You can restore them from the Drafts tab. Stock stays as it is.</p>
      </Modal>}
    </>
  );
}

/** Pack any mix of this set's colours and sizes as one bundle, e.g. leftover colours and sizes. */
function Custom({ set, tid, onClose, onDone }: { set: SetInfo; tid: string; onClose: () => void; onDone: (m: string) => void }) {
  const cols = set.colours.length ? set.colours : [{ id: "", name: "All", hex: null as string | null }];
  const [name, setName] = useState(`${set.name} - custom`), [q, setQ] = useState<Record<string, string>>({}), [all, setAll] = useState("1");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = (c: string, z: string) => `${c}|${z}`;
  const cells = cols.flatMap((c) => set.sizes.map((z) => ({ colourId: c.id || null, sizeId: z.id, sets: Math.floor(Number(q[key(c.id, z.id)])) || 0 }))).filter((x) => x.sets > 0);
  const total = cells.reduce((a, x) => a + x.sets, 0);
  async function save() {
    if (!name.trim()) return setError("Enter the bundle name");
    if (!cells.length) return setError("Type how many sets for at least one colour and size");
    setBusy(true); setError(undefined);
    try { await stock.customBundle(tid, set.id, { name: name.trim(), cells }); onDone(`${name.trim()} built. Press Make to pack it.`); } catch (e) { setError(fail(e)); setBusy(false); }
  }
  const fill = () => { const v = String(Math.max(1, Math.floor(Number(all)) || 1)); setQ(Object.fromEntries(cols.flatMap((c) => set.sizes.map((z) => [key(c.id, z.id), v])))); };
  return (
    <Modal title="Build custom bundle" wide onClose={onClose} footer={<ModalActions onCancel={onClose} save="Build bundle" busy={busy} onSave={save} />}>
      <p className="sub" style={{ margin: 0 }}>Pack any mix of this set into one bundle: type how many sets of each colour and size.</p>
      <label className="fld">Bundle name<input value={name} maxLength={80} onChange={(e) => setName(e.target.value)} aria-label="Bundle name" /></label>
      <div className="bs-fill">
        <label className="fld">Same number for all<input inputMode="numeric" value={all} onChange={(e) => setAll(e.target.value.replace(/\D/g, ""))} aria-label="Same number for all" /></label>
        <Btn kind="soft" onClick={fill}>Fill all</Btn><Btn kind="secondary" onClick={() => setQ({})}>Clear</Btn>
      </div>
      <div className="bs-wrap"><table className="tb bs-tb">
        <thead><tr><th>Color</th>{set.sizes.map((z) => <th key={z.id} className="r">{z.name}</th>)}</tr></thead>
        <tbody>{cols.map((c) => <tr key={c.id}><td><span className="cellp">{c.id && <Swatch hex={c.hex ?? "#DCE8E1"} size={28} />}<b>{c.name}</b></span></td>
          {set.sizes.map((z) => <td key={z.id} className="r"><input className="bs-in" inputMode="numeric" placeholder="0" aria-label={`${c.name} ${z.name} sets`} onFocus={(e) => e.currentTarget.select()} value={q[key(c.id, z.id)] ?? ""} onChange={(e) => setQ((o) => ({ ...o, [key(c.id, z.id)]: e.target.value.replace(/\D/g, "") }))} /></td>)}</tr>)}</tbody>
      </table></div>
      <p className="muted" style={{ margin: 0 }}>{total ? `${total} ${total === 1 ? "set" : "sets"} = ${total * set.pieces.reduce((a, p) => a + p.qty, 0)} pieces in one bundle.` : "Leave a box empty to skip it."}</p>
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

/** "Changes for one colour/size": use another piece in one colour and size of the set. */
function Changes({ set, tid, canEdit, reload, setMsg, setError }: { set: SetInfo; tid: string; canEdit: boolean; reload: () => void; setMsg: (m: string) => void; setError: (m: string | undefined) => void }) {
  const [c, setC] = useState(set.colours[0]?.id ?? ""), [z, setZ] = useState(set.sizes[0]?.id ?? ""), [piece, setPiece] = useState(set.pieces[0]?.productId ?? "");
  const [use, setUse] = useState<{ id: string; label: string } | null>(null), [busy, setBusy] = useState(false);
  async function add() {
    if (!use || !z || !piece) return setError("Choose the colour, size, piece and the piece to use instead");
    setBusy(true); setError(undefined);
    try { await stock.addSetOverride(tid, set.id, { colourId: c || null, sizeId: z, pieceProductId: piece, useProductId: use.id }); setMsg("Change saved. Bundles of this set use it."); setUse(null); reload(); } catch (e) { setError(fail(e)); } finally { setBusy(false); }
  }
  return (
    <Card title="Changes for one colour or size" sub="Use another piece for one colour and size of this set, e.g. a different dupatta for Red L.">
      {set.overrides.length === 0 ? <p className="muted" style={{ margin: 0 }}>No changes.</p> : (
        <Tbl min={480} head={[{ label: "Colour and size" }, { label: "Piece" }, { label: "Use instead" }, { label: "", w: 90 }]}>
          {set.overrides.map((o) => <tr key={o.id}><td>{[o.colour, o.size].filter(Boolean).join(" · ")}</td><td>{o.piece}</td><td>{o.use}</td><td className="r">{canEdit && <Btn kind="ghost" className="sm" onClick={() => void stock.removeSetOverride(tid, set.id, o.id).then(reload, (e) => setError(fail(e)))}>Remove</Btn>}</td></tr>)}
        </Tbl>)}
      {canEdit && !set.archived && (
        <div className="nsp-o">
          {set.colours.length > 0 && <DropSel label="Colour" value={c} onChange={setC} options={set.colours.map((x) => ({ id: x.id, label: x.name }))} />}
          <DropSel label="Size" value={z} onChange={setZ} options={set.sizes.map((x) => ({ id: x.id, label: x.name }))} />
          <DropSel label="Piece" value={piece} onChange={setPiece} options={set.pieces.map((p) => ({ id: p.productId, label: p.name }))} />
          <Pick label="Use instead" value={use?.label ?? ""} placeholder="Search a design" load={async (t, sig) => (await catalog.list(tid, { q: t.trim() }, sig)).items.slice(0, 8)} text={(p) => `${p.designNo} · ${p.name}`} onPick={(p) => setUse({ id: p.id, label: `${p.designNo} · ${p.name}` })} />
          <Btn kind="secondary" busy={busy} onClick={() => void add()}>Add change</Btn>
        </div>)}
    </Card>
  );
}
