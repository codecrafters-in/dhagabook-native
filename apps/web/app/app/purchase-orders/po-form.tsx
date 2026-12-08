"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { computeTotals, r2, type PartyListItem, type PurchaseOrder, type SalesItem } from "@dhagabook/shared";
import { ApiError, api, parties, sales } from "../../lib/api";
import { purchaseOrders } from "../../lib/api-purchase";
import { ItemBrowser } from "../../components/variant-picker";
import { Area, Btn, Card, Empty, Input, Sel, Tbl } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { useSession } from "../session";
import { Combo, rupee } from "./bits";

interface Line { variantId: string; label: string; sku: string; qty: number; rate: number; taxPct: number }
const today = () => new Date().toISOString().slice(0, 10);

/** New or edit purchase order: vendor, dates, receiving godown, items with cost price. Save as draft or place the order (status Ordered). */
export function PoForm({ edit }: { edit?: PurchaseOrder }) {
  const s = useSession();
  const r = useRouter();
  const [vendor, setVendor] = useState<{ id: string; name: string } | null>(edit ? { id: edit.partyId, name: edit.partyName } : null);
  const [vq, setVq] = useState(""); const dvq = useDebounced(vq, 250);
  const [vres, setVres] = useState<PartyListItem[]>([]);
  const [date, setDate] = useState(edit?.date ?? today());
  const [expected, setExpected] = useState(edit?.expectedDate ?? "");
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState(edit?.godownId ?? "");
  const [note, setNote] = useState(edit?.note ?? "");
  const [lines, setLines] = useState<Line[]>(edit ? edit.lines.map((l) => ({ variantId: l.variantId, label: l.label, sku: l.sku, qty: l.qty, rate: l.rate, taxPct: l.taxPct })) : []);
  const [iq, setIq] = useState(""); const diq = useDebounced(iq, 250);
  const [found, setFound] = useState<SalesItem[]>([]);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [browse, setBrowse] = useState(false);

  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then(setGodowns, () => undefined); }, [s.team.id]);
  useEffect(() => {
    if (!dvq.trim() || vendor?.name === dvq) { setVres([]); return; }
    const c = new AbortController();
    parties.search(s.team.id, dvq.trim(), "vendor", c.signal).then(setVres, () => undefined);
    return () => c.abort();
  }, [dvq, vendor, s.team.id]);
  useEffect(() => {
    if (!diq.trim()) { setFound([]); return; }
    const c = new AbortController();
    sales.items(s.team.id, diq.trim(), vendor?.id, c.signal, true).then(setFound, () => undefined);
    return () => c.abort();
  }, [diq, vendor?.id, s.team.id]);

  const add = (i: SalesItem, n = 1) => { setLines((l) => (l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: x.qty + n } : x)) : [...l, { variantId: i.variantId, label: i.label, sku: i.sku, qty: n, rate: i.rate, taxPct: i.taxPct }])); setIq(""); setFound([]); };
  const patch = (id: string, p: Partial<Line>) => setLines((l) => l.map((x) => (x.variantId === id ? { ...x, ...p } : x)));
  const t = useMemo(() => computeTotals(lines, { book: "gst", intra: true }), [lines]);
  const qty = lines.reduce((a, l) => a + l.qty, 0);

  async function save(status: "draft" | "sent") {
    setBusy(true); setError(undefined);
    const body = { partyId: vendor!.id, date, expectedDate: expected || null, godownId: godownId || null, note, status, lines: lines.map(({ variantId, qty, rate, taxPct }) => ({ variantId, qty, rate, taxPct })) };
    try {
      const d = edit ? await purchaseOrders.update(s.team.id, edit.id, body) : await purchaseOrders.create(s.team.id, body);
      r.push(`/app/purchase-orders/${d.id}`);
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Check your connection and try again."); setBusy(false); }
  }
  const ready = !!vendor && lines.length > 0;

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ready && !busy) void save("sent"); }} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <Card title="Order details">
        <div className="fgrid c3" style={{ marginTop: 12 }}>
          <div>
            <Combo label="Vendor" value={vendor ? vendor.name : vq} placeholder="Name, phone or GSTIN" onQuery={(v) => { setVendor(null); setVq(v); }}
              results={vres.map((p) => ({ ...p, key: p.id }))} onPick={(p) => { setVendor({ id: p.id, name: p.name }); setVq(p.name); setVres([]); }}
              render={(p) => <><span>{p.name}</span><small>{p.phone || p.city}</small></>} />
          </div>
          <Input label="Order date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          <Input label="Expected date" type="date" value={expected} min={date} onChange={(e) => setExpected(e.target.value)} />
          <Sel label="Goods arrive in" value={godownId} onChange={(e) => setGodown(e.target.value)}><option value="">Choose when receiving</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
          <div className="span2"><Area label="Note" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></div>
        </div>
      </Card>
      <Card title="Items" sub="Cost price comes from the product; change it for this order if the vendor quoted differently.">
        <div style={{ margin: "12px 0", display: "flex", gap: 12, alignItems: "flex-end", flexWrap: "wrap" }}>
          <Btn icon="layers" onClick={() => setBrowse(true)}>Choose products</Btn>
          <div style={{ flex: 1, minWidth: 240 }}><Combo label="Add item" value={iq} placeholder="Design, name or SKU" onQuery={setIq} results={found.map((i) => ({ ...i, key: i.variantId }))} onPick={add}
            render={(i) => <><span>{i.label}</span><small>{rupee(i.rate)}</small></>} /></div>
        </div>
        {browse && <ItemBrowser purchase partyId={vendor?.id} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onSet={(i, n) => setLines((l) => (n <= 0 ? l.filter((x) => x.variantId !== i.variantId) : l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: n } : x)) : [...l, { variantId: i.variantId, label: i.label, sku: i.sku, qty: n, rate: i.rate, taxPct: i.taxPct }]))} onClose={() => setBrowse(false)} />}
        {lines.length === 0 ? <Empty>No items yet. Press Choose products to open the product list.</Empty> : (
          <Tbl min={640} head={[{ label: "Item" }, { label: "Qty (m)", right: true }, { label: "Rate", right: true }, { label: "Tax %", right: true }, { label: "Amount", right: true }, { label: "", w: 90 }]}>
            {lines.map((l) => (
              <tr key={l.variantId} className="po-lines">
                <td>{l.label}</td>
                <td className="r"><input className="q" aria-label={`Quantity of ${l.sku}`} type="number" min={1} value={l.qty} onChange={(e) => patch(l.variantId, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} /></td>
                <td className="r"><input className="q" aria-label={`Rate of ${l.sku}`} type="number" min={0} step="0.01" value={l.rate} onChange={(e) => patch(l.variantId, { rate: Number(e.target.value) || 0 })} /></td>
                <td className="r">{l.taxPct}</td><td className="r">{rupee(r2(l.qty * l.rate))}</td>
                <td><Btn kind="ghost" onClick={() => setLines(lines.filter((x) => x.variantId !== l.variantId))} aria-label={`Remove ${l.sku}`}>Remove</Btn></td>
              </tr>))}
          </Tbl>
        )}
        {lines.length > 0 && (
          <dl className="po-sum" data-testid="totals" style={{ marginTop: 16 }}>
            <dt>Quantity</dt><dd>{qty.toLocaleString("en-IN")}</dd><dt>Subtotal</dt><dd>{rupee(t.subtotal)}</dd><dt>Tax</dt><dd>{rupee(t.tax)}</dd><dt>Round off</dt><dd>{rupee(t.roundOff)}</dd>
            <dt><strong>Total</strong></dt><dd data-testid="total"><strong>{rupee(t.total)}</strong></dd>
          </dl>
        )}
      </Card>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="ph-a" style={{ justifyContent: "flex-end" }}>
        <Btn kind="secondary" disabled={!ready || busy} onClick={() => void save("draft")}>Save as draft</Btn>
        <Btn type="submit" busy={busy} disabled={!ready}>{edit ? "Save order" : "Place order"}</Btn>
      </div>
    </form>
  );
}
