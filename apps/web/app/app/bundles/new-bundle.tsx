"use client";
import { useState } from "react";
import { type ProductDetail } from "@dhagabook/shared";
import { catalog, stock } from "../../lib/api";
import { Btn, Card, DropSel, Input, PageHead } from "../../components/ds";
import { Pick } from "../../components/acct-ui";
import { useSession } from "../session";
import { fail } from "./bits";

type Line = { key: number; prod: ProductDetail | null; colourId: string; sizeId: string; qty: string };
const blank = (key: number): Line => ({ key, prod: null, colourId: "", sizeId: "", qty: "1" });

/** A bundle made by hand: a name, an optional price, and the pieces (design, colour, size, quantity). One page, no steps. */
export function BundleEditor({ onClose, onDone }: { onClose: () => void; onDone: (name: string) => void }) {
  const s = useSession();
  const [name, setName] = useState(""), [price, setPrice] = useState(""), [lines, setLines] = useState<Line[]>([blank(1), blank(2)]);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const patch = (k: number, p: Partial<Line>) => setLines((o) => o.map((l) => (l.key === k ? { ...l, ...p } : l)));
  const live = (l: Line) => (l.prod?.variants ?? []).filter((v) => !v.archived);
  const colours = (l: Line) => [...new Map(live(l).map((v) => [v.colourId ?? "", v.colour ?? "No colour"]))].map(([id, label]) => ({ id, label }));
  const sizes = (l: Line) => live(l).filter((v) => (v.colourId ?? "") === l.colourId).map((v) => ({ id: v.sizeId, label: v.size }));
  const pick = async (k: number, id: string) => { const d = await catalog.get(s.team.id, id); const f = d.variants.find((v) => !v.archived); patch(k, { prod: d, colourId: f?.colourId ?? "", sizeId: f?.sizeId ?? "" }); };
  const done = lines.filter((l) => l.prod && l.sizeId);
  const piecePrice = (l: Line) => (l.prod?.mrp ?? 0) * Math.max(1, Math.floor(Number(l.qty)) || 1);
  const sum = done.reduce((a, l) => a + piecePrice(l), 0), per = done.reduce((a, l) => a + Math.max(1, Math.floor(Number(l.qty)) || 1), 0);
  async function save() {
    if (!name.trim()) return setError("Enter the bundle name");
    if (!done.length) return setError("Add at least one piece");
    setBusy(true); setError(undefined);
    try {
      await stock.createBundle(s.team.id, { name: name.trim(), price: price.trim() === "" ? null : Number(price), items: done.map((l) => ({ productId: l.prod!.id, sizeId: l.sizeId, colourId: l.colourId || null, qty: Math.max(1, Math.floor(Number(l.qty)) || 1) })) });
      onDone(name.trim());
    } catch (e) { setError(fail(e)); setBusy(false); }
  }
  return (
    <>
      <PageHead title="New bundle" sub="Pack pieces together and sell them as one" crumbs={[{ href: "/app/bundles", label: "Sets and bundles" }, { label: "New bundle" }]} />
      <Card title="Bundle">
        <div className="fgrid">
          <Input label="Bundle name" value={name} maxLength={80} autoFocus onChange={(e) => setName(e.target.value)} />
          <Input label="Price (optional)" type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} hint={sum ? `Empty: ₹${sum.toLocaleString("en-IN")}, the pieces added up` : "Empty: the pieces added up"} />
        </div>
      </Card>
      <Card title="Pieces in the bundle" sub="Choose the design, then its colour and size.">
        <div className="nsp">
          {lines.map((l, i) => (
            <div className="nsp-b" key={l.key}>
              <Pick label={`Piece ${i + 1}`} value={l.prod ? `${l.prod.designNo} · ${l.prod.name}` : ""} placeholder="Search a design" load={async (t, sig) => (await catalog.list(s.team.id, { q: t.trim() }, sig)).items.slice(0, 8)} text={(p) => `${p.designNo} · ${p.name}`} onPick={(p) => pick(l.key, p.id)} />
              {l.prod && colours(l).length > 1 || l.prod && colours(l)[0]?.id ? <DropSel label="Colour" value={l.colourId} onChange={(v) => patch(l.key, { colourId: v, sizeId: live({ ...l, colourId: v }).find((x) => (x.colourId ?? "") === v)?.sizeId ?? "" })} options={colours(l)} /> : <span />}
              {l.prod ? <DropSel label="Size" value={l.sizeId} onChange={(v) => patch(l.key, { sizeId: v })} options={sizes(l)} /> : <span />}
              <Input label="Qty" type="number" min={1} value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })} />
              {lines.length > 1 && <button type="button" className="iconbtn nsp-x" aria-label={`Remove piece ${i + 1}`} onClick={() => setLines((o) => o.filter((x) => x.key !== l.key))}>×</button>}
            </div>))}
          {lines.length < 40 && <button type="button" className="lnk" onClick={() => setLines((o) => [...o, blank(Math.max(...o.map((x) => x.key)) + 1)])}>+ Add another piece</button>}
        </div>
      </Card>
      {done.length > 0 && <p className="muted" style={{ margin: 0 }}>{per} pieces in one bundle.</p>}
      {error && <p className="err" role="alert">{error}</p>}
      <div className="ph-a"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void save()}>Create bundle</Btn></div>
    </>
  );
}
