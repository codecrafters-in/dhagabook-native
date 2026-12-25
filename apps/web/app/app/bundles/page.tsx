"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { bundlePart, type BundleInfo, type MasterItem, type ProductDetail, type SetInfo } from "@dhagabook/shared";
import { catalog, settings, stock } from "../../lib/api";
import { Btn, Empty, Ico, PageHead, Seg, TabsBar, Tbl, SkelRows, SkelBlock, ListToolbar, exportItems } from "../../components/ds";
import { Photo } from "../../components/photo";
import { Drop, Modal, RowMenu, downloadCsv } from "../../components/acct-ui";
import { useSession } from "../session";
import { Move, bundlePrice, contents, fail } from "./bits";
import { CustomBundle } from "./custom-bundle";
import { MakeWizard } from "./make-wizard";

type Tab = "set" | "bundle" | "drafts";

export default function Bundles() {
  const s = useSession(), router = useRouter();
  const [tab, setTab] = useState<Tab>("set");
  const [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [view, setView] = useState<"grid" | "list">("list"), [q, setQ] = useState(""), [gf, setGf] = useState("");
  const [sets, setSets] = useState<SetInfo[] | null>(null), [bundles, setBundles] = useState<BundleInfo[] | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const [sel, setSel] = useState<string[]>([]), [selecting, setSelecting] = useState(false), [gone, setGone] = useState<BundleInfo[] | null>(null), [busy, setBusy] = useState(false);
  const [goneSet, setGoneSet] = useState<SetInfo | null>(null), [cust, setCust] = useState<SetInfo | "pick" | null>(null), [wiz, setWiz] = useState<"make" | "open" | null>(null), [move, setMove] = useState<{ b: BundleInfo; kind: "make" | "open" } | null>(null);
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
  /** How many bundles the loose pieces in stock can make. */
  const canMake = (b: BundleInfo): number | null => { let n = Infinity; for (const i of b.items) { const v = pieceOf(b, i); if (!v) return null; n = Math.min(n, Math.floor(v.stock / i.qty)); } return Number.isFinite(n) ? Math.max(0, n) : 0; };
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
      <PageHead title="Sets and bundles" sub="Make a set once and its bundles are made for you" primary={tab === "set" ? { label: "New set", icon: "plus", onClick: () => router.push("/app/bundles/sets/new"), hidden: !create } : { label: "Make bundles", icon: "layers", onClick: () => setWiz("make"), hidden: !create }}
        more={[{ label: "Open bundles", icon: "box" as const, onClick: () => setWiz("open"), keep: true, hidden: !create }, { label: "Custom bundle from a set", icon: "layers" as const, onClick: () => setCust("pick"), keep: true, hidden: !create }, { label: "New bundle by hand", icon: "plus" as const, onClick: () => router.push("/app/bundles/new"), hidden: !create }, ...(tab === "bundle" ? [{ label: "New set", icon: "plus" as const, onClick: () => router.push("/app/bundles/sets/new"), hidden: !create }] : []), { label: "Print labels", icon: "barcode" as const, href: "/app/barcode-labels", keep: true }, { label: selecting ? "Done selecting" : "Select", onClick: () => { setSelecting(!selecting); setSel([]); }, hidden: !(canDel && view === "grid" && shownBundles.length > 0) }, ...exportItems(exportCsv)]} />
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
          {!sets ? <SkelRows cols={5} /> : shownSets.length === 0 ? <tr><td colSpan={5}><Empty icon="layers" add={{ label: "Make a set", onClick: () => router.push("/app/bundles/sets/new"), hidden: !!t || !create }}>{t ? "Nothing matches this search." : "No sets yet. Add the pieces and the bundles are made for you."}</Empty></td></tr> : shownSets.map((x) => (
            <tr key={x.id} className="clk" style={{ cursor: "pointer" }} onClick={(e) => { if (!(e.target as HTMLElement).closest("button,a")) router.push(`/app/bundles/sets/${x.id}`); }}><td className="b">{x.name}</td>
              <td>{x.pieces.map((p) => `${p.name}${p.qty > 1 ? ` ×${p.qty}` : ""}`).join(" + ")}</td>
              <td>{x.rule === "per_colour" ? `${x.bundles} · one colour, all sizes` : x.rule === "per_size" ? `${x.bundles} · one size, all colours` : "No bundle"}{x.rule !== "none" && x.qtyEach > 1 ? ` · ${x.qtyEach} sets each` : ""}</td>
              <td className="r">{x.made}</td>
              <td className="act">{(create || edit) && <RowMenu items={[{ label: "Open set", onClick: () => router.push(`/app/bundles/sets/${x.id}`) }, ...(x.bundles > 0 ? [{ label: "See its bundles", onClick: () => { setQ(x.name); setTab("bundle"); } }] : []), ...(edit ? [{ label: "Move to Drafts", danger: true, onClick: () => setGoneSet(x) }] : [])]} />}</td></tr>
          ))}
        </Tbl>
      ) : tab === "bundle" && view === "grid" ? (
        !bundles ? <div className="card"><SkelBlock /></div> : shownBundles.length === 0 ? <div className="card"><Empty>No bundles yet.</Empty></div> : (
          <div className="pcg">
            {shownBundles.map((b) => { const made = b.onHand.reduce((a, o) => a + o.qty, 0); return (
              <div key={b.id} className="pcd" role="link" tabIndex={0} aria-label={`Open ${b.name}`} style={{ cursor: "pointer", ...(sel.includes(b.id) ? { borderColor: "var(--g)", boxShadow: "0 0 0 2px var(--g-t2)" } : {}) }} onClick={(e) => { if (!(e.target as HTMLElement).closest("button,a,input,label")) router.push(`/app/bundles/${b.id}`); }} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) router.push(`/app/bundles/${b.id}`); }}>
                <div className="im">{canDel && selecting && <label className="pcd-chk"><input type="checkbox" aria-label={`Select ${b.name}`} checked={sel.includes(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} /></label>}<Photo src={b.thumbUrl} lqip={b.lqip} alt={`${b.name} photo`} ratio="3 / 2" /></div>
                <div className="pb">
                  <strong>{b.name}</strong>
                  <span className="cd">{contents(b)}</span>
                  <span className="cd"><b>₹{bundlePrice(b).toLocaleString("en-IN")}</b></span>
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
        <Tbl cards min={760} head={[...(canDel ? [{ label: <input type="checkbox" aria-label="Select all" checked={shownBundles.length > 0 && picked.length === shownBundles.length} onChange={(e) => setSel(e.target.checked ? shownBundles.map((b) => b.id) : [])} />, w: 44 }] : []), { label: "Bundle" }, { label: "Contains" }, { label: "Ready", right: true }, { label: "Can make", right: true }, { label: "Price", right: true }, { label: "", w: 190 }]}>
          {!bundles ? <SkelRows cols={7} /> : shownBundles.length === 0 ? <tr><td colSpan={7}><Empty>No bundles yet. Make a set and its bundles are made for you.</Empty></td></tr> : shownBundles.map((b) => (
            <tr key={b.id} className="clk" style={{ cursor: "pointer" }} onClick={(e) => { if (!(e.target as HTMLElement).closest("button,a,input,label")) router.push(`/app/bundles/${b.id}`); }}>
              {canDel && <td className="chkc"><input type="checkbox" aria-label={`Select ${b.name}`} checked={sel.includes(b.id)} onChange={(e) => toggle(b.id, e.target.checked)} /></td>}
              <td className="b">{b.name}<small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{[...new Set(b.items.map((i) => i.piece))].join(" + ")}</small></td>
              <td>{contents(b)}</td>
              <td className="r">{b.onHand.reduce((a, o) => a + o.qty, 0)}</td>
              <td className="r">{canMake(b) ?? "…"}</td>
              <td className="r">₹{bundlePrice(b).toLocaleString("en-IN")}</td>
              <td className="r">{create && <><Btn kind="soft" className="sm" onClick={() => setMove({ b, kind: "make" })}>Make</Btn> <Btn kind="secondary" className="sm" onClick={() => setMove({ b, kind: "open" })}>Open</Btn></>}{edit && <RowMenu items={[{ label: "Move to Drafts", danger: true, onClick: () => setGone([b]) }]} />}</td></tr>
          ))}
        </Tbl>
      ) : null}
      {goneSet && <Modal title="Move this set to Drafts?" onClose={() => setGoneSet(null)} footer={<><Btn kind="secondary" onClick={() => setGoneSet(null)}>Keep it</Btn><Btn kind="danger" busy={busy} onClick={() => { setBusy(true); void stock.archiveSet(s.team.id, goneSet.id, true).then(() => { setDone(`${goneSet.name} moved to Drafts.`); setGoneSet(null); load(); }, (e) => { setError(fail(e)); setGoneSet(null); }).finally(() => setBusy(false)); }}>Delete</Btn></>}><p style={{ margin: 0 }}>{goneSet.name} and its {goneSet.bundles} {goneSet.bundles === 1 ? "bundle" : "bundles"} will move to Drafts. You can restore them from the Drafts tab. The pieces already in stock stay as they are.</p></Modal>}
      {wiz && <MakeWizard kind={wiz} sets={sets ?? []} bundles={bundles ?? []} godowns={godowns} onClose={() => setWiz(null)} onDone={(m) => { setWiz(null); setDone(m); setProds({}); load(); }} />}
      {cust === "pick" && <Modal title="Custom bundle" onClose={() => setCust(null)}>
        {(sets ?? []).filter((x) => !x.archived).length === 0
          ? <div className="empty-pick"><p style={{ margin: 0 }}>A custom bundle is packed from a set, and you have no set yet.</p><Btn onClick={() => router.push("/app/bundles/sets/new")}>Make a set first</Btn></div>
          : <><p className="sub" style={{ margin: 0 }}>Which set do you want to pack from?</p><div className="cb-list">{(sets ?? []).filter((x) => !x.archived).map((x) => <button key={x.id} type="button" className="cb-card" onClick={() => setCust(x)}><b>{x.name}</b><span>{x.pieces.map((p) => p.name).join(" + ")}</span></button>)}</div></>}
      </Modal>}
      {cust && cust !== "pick" && <CustomBundle set={cust} tid={s.team.id} onClose={() => setCust(null)} onDone={(m) => { setCust(null); setDone(m); setTab("bundle"); load(); }} />}
      {move && <Move b={move.b} kind={move.kind} godowns={godowns} onClose={() => setMove(null)} onDone={(m) => { setMove(null); setDone(m); setProds({}); load(); }} />}
      {gone && <Modal title={gone.length === 1 ? "Delete this bundle?" : `Delete ${gone.length} bundles?`} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep {gone.length === 1 ? "it" : "them"}</Btn><Btn kind="danger" busy={busy} onClick={() => void confirmDelete()}>Delete</Btn></>}>
        <p style={{ margin: 0 }}>{gone.length === 1 ? gone[0]!.name : `${gone.length} bundles`} will move to Drafts. You can restore {gone.length === 1 ? "it" : "them"} from the Drafts tab. The pieces already in stock stay as they are.</p>
      </Modal>}
    </>
  );
}
