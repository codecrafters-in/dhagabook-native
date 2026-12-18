"use client";
import { useEffect, useState } from "react";
import { type MasterItem, type ProductDetail } from "@dhagabook/shared";
import { catalog, settings, stock } from "../../lib/api";
import { Btn, Card, Input, PageHead } from "../../components/ds";
import { Pick } from "../../components/acct-ui";
import { Chips } from "../products/product-form";
import { useSession } from "../session";
import { fail } from "./bits";

type PieceHit = Awaited<ReturnType<typeof catalog.list>>["items"][number] | { custom: true; id: string };
const CUSTOM: PieceHit = { custom: true, id: "__custom" };
type Row = { key: number; custom: boolean; prod: ProductDetail | null; text: string; qty: string; price: string };

/**
 * A set like in Dhagabook: its colours and sizes (given to every piece), then the pieces (an existing design, or just type a new name
 * and it is made with those colours and sizes), then how the bundles are made. One step, bundles come out by themselves.
 */
export function SetEditor({ onClose, onDone }: { onClose: () => void; onDone: (setName: string) => void }) {
  const s = useSession();
  const [name, setName] = useState(""), [rule, setRule] = useState<"per_colour" | "per_size" | "none">("per_colour"), [each, setEach] = useState("1");
  const [sizes, setSizes] = useState<MasterItem[]>([]), [colours, setColours] = useState<MasterItem[]>([]), [pickW, setPickW] = useState<string[]>([]), [pickC, setPickC] = useState<string[]>([]);
  const [rows, setRows] = useState<Row[]>([{ key: 1, custom: false, prod: null, text: "", qty: "1", price: "" }, { key: 2, custom: false, prod: null, text: "", qty: "1", price: "" }]);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void settings.masters(s.team.id, "sizes").then(setSizes, () => undefined); void settings.masters(s.team.id, "colours").then(setColours, () => undefined); }, [s.team.id]);
  const patch = (k: number, p: Partial<Row>) => setRows((o) => o.map((r) => (r.key === k ? { ...r, ...p } : r)));
  const addMaster = async (kind: "sizes" | "colours", n: string, hex: string) => {
    const list = kind === "sizes" ? sizes : colours;
    const have = list.find((x) => x.name.toLowerCase() === n.toLowerCase());
    const it = have ?? (await settings.addMaster(s.team.id, kind, kind === "colours" ? { name: n, hex } : { name: n }));
    if (kind === "sizes") { if (!have) setSizes((o) => [...o, it]); setPickW((o) => (o.includes(it.id) ? o : [...o, it.id])); } else { if (!have) setColours((o) => [...o, it]); setPickC((o) => (o.includes(it.id) ? o : [...o, it.id])); }
  };
  const used = rows.filter((r) => (r.custom ? r.text.trim() : r.prod));
  const designs = used.filter((r) => !r.custom);
  const nC = Math.max(1, pickC.length), nS = pickW.length;
  const n = Math.max(1, Math.floor(Number(each)) || 1);
  const perSet = designs.reduce((a, r) => a + Math.max(1, Math.floor(Number(r.qty)) || 1), 0);
  const setPrice = used.reduce((a, r) => a + (Number(r.price) || 0) * Math.max(1, Math.floor(Number(r.qty)) || 1), 0);
  const made = rule === "per_colour" ? nC : rule === "per_size" ? nS : 0;
  const per = rule === "per_colour" ? nS * perSet * n : rule === "per_size" ? nC * perSet * n : 0;
  async function save() {
    if (!name.trim()) return setError("Enter the set name");
    if (!pickW.length) return setError("Pick at least one size (or width) for the set");
    if (!designs.length) return setError("Add at least one design as a piece. A custom piece alone has no stock");
    setBusy(true); setError(undefined);
    try {
      const pieces: { productId?: string; customName?: string; qty: number; price: number }[] = [];
      for (const r of used) {
        const qty = Math.max(1, Math.floor(Number(r.qty)) || 1), price = Number(r.price) || 0;
        if (r.custom) { pieces.push({ customName: r.text.trim(), qty, price }); continue; }
        const d = r.prod!; // a design you have gets the set's colours and sizes it does not have yet
        const have = new Set(d.variants.filter((v) => !v.archived).map((v) => `${v.colourId ?? ""}|${v.sizeId}`));
        if (pickW.some((w) => (pickC.length ? pickC : [""]).some((c) => !have.has(`${c}|${w}`)))) await catalog.addToMatrix(s.team.id, d.id, { colourIds: pickC, sizeIds: pickW });
        if (price > 0 && price !== d.mrp) await catalog.update(s.team.id, d.id, { mrp: price }).catch(() => undefined);
        pieces.push({ productId: d.id, qty, price });
      }
      await stock.createSet(s.team.id, { name: name.trim(), rule, qtyEach: n, colourIds: pickC, sizeIds: pickW, pieces });
      onDone(name.trim());
    } catch (e) { setError(fail(e)); setBusy(false); }
  }
  return (
    <>
      <PageHead title="New set" sub="Pieces, colors and sizes. The bundles are made for you." crumbs={[{ href: "/app/bundles", label: "Sets and bundles" }, { label: "New set" }]} />
      <Card title="Set">
        <div className="fgrid">
          <Input label="Set name" value={name} maxLength={70} autoFocus onChange={(e) => setName(e.target.value)} />
          <Input label="Price of one set" value={setPrice ? `₹${setPrice.toLocaleString("en-IN")}` : ""} readOnly hint="Added up from the pieces" />
        </div>
        <div className="pills" role="group" aria-label="Bundles of this set">
          <button type="button" aria-pressed={rule === "per_colour"} onClick={() => setRule("per_colour")}>One colour, all sizes</button>
          <button type="button" aria-pressed={rule === "per_size"} onClick={() => setRule("per_size")}>One size, all colours</button>
          <button type="button" aria-pressed={rule === "none"} onClick={() => setRule("none")}>No bundle</button>
        </div>
        {rule !== "none" && <Input label="Sets of each in one bundle" type="number" min={1} value={each} onChange={(e) => setEach(e.target.value)} />}
      </Card>
      <div className="two-col">
        <Card title="Pieces in the set" sub="Pick designs you have. A custom piece (lace, packing) is only a name, quantity and price: it makes no product and has no stock.">
          <div className="nsp">
            {rows.map((r, i) => (
              <div className="nsp-r" key={r.key}>
                {r.custom
                  ? <Input label={`Piece ${i + 1} · custom, no stock`} value={r.text} maxLength={60} autoFocus placeholder="Lace, Packing, Dupatta set…" onChange={(e) => patch(r.key, { text: e.target.value })} hint={<button type="button" className="lnk" onClick={() => patch(r.key, { custom: false, prod: null, text: "" })}>Choose a design instead</button>} />
                  : <Pick<PieceHit> label={`Piece ${i + 1}`} value={r.prod ? `${r.prod.designNo} · ${r.prod.name}` : ""} placeholder="Search a design, or choose Custom piece"
                      load={async (t, sig) => [CUSTOM, ...(await catalog.list(s.team.id, { q: t.trim() }, sig)).items.filter((x) => !rows.some((o) => o.prod?.id === x.id)).slice(0, 8)]} text={(p) => ("custom" in p ? <b>+ Custom piece (not a product, no stock)</b> : `${p.designNo} · ${p.name}`)}
                      onPick={async (p) => { if ("custom" in p) { patch(r.key, { custom: true, prod: null, text: "" }); return; } const d = await catalog.get(s.team.id, p.id); patch(r.key, { prod: d, price: r.price || String(d.mrp || d.priceWholesale || "") }); }} />}
                <Input label="Qty per set" type="number" min={1} value={r.qty} onChange={(e) => patch(r.key, { qty: e.target.value })} />
                <Input label="Price" type="number" min={0} value={r.price} onChange={(e) => patch(r.key, { price: e.target.value })} />
                {rows.length > 1 && <button type="button" className="iconbtn nsp-x" aria-label={`Remove piece ${i + 1}`} onClick={() => setRows((o) => o.filter((x) => x.key !== r.key))}>×</button>}
              </div>))}
            {rows.length < 12 && <button type="button" className="lnk" onClick={() => setRows((o) => [...o, { key: Math.max(...o.map((x) => x.key)) + 1, custom: false, prod: null, text: "", qty: "1", price: "" }])}>+ Add another piece</button>}
          </div>
        </Card>
        <Card title="Colors and sizes" sub="Every piece of the set gets these.">
          <Chips label="Sizes" items={sizes} picked={pickW} onChange={setPickW} onAdd={(t) => addMaster("sizes", t, "")} />
          <Chips label="Colors (optional)" items={colours} picked={pickC} onChange={setPickC} swatch onAdd={(t, h) => addMaster("colours", t, h)} />
        </Card>
      </div>
      {used.length > 0 && pickW.length > 0 && <p className="muted" style={{ margin: 0 }}>{rule === "none" ? "No bundles will be made now. You can build a custom bundle from the set later." : `Makes ${made} ${made === 1 ? "bundle" : "bundles"}, each with ${per} pieces (${used.length} ${used.length === 1 ? "piece" : "pieces"} × ${rule === "per_colour" ? `${nS} sizes` : `${nC} colours`} × ${n} ${n === 1 ? "set" : "sets"}).`}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="ph-a"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Create set and bundles</Btn></div>
    </>
  );
}
