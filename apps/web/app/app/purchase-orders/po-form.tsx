"use client";
import { NumInput } from "../../components/num-input";
import { NewItem } from "../../components/new-item";
import { useLeaveGuard } from "../../lib/leave-guard";
import { useReturn } from "../../lib/use-return";
import { useEffect, useMemo, useRef, useState } from "react";
import { bundlePart, computeTotals, r2, type BundleInfo, type PartyContext, type PartyListItem, type PurchaseOrder, type SalesItem } from "@dhagabook/shared";
import { ApiError, api, catalog, sales, settings } from "../../lib/api";
import { BundleDialog } from "../../components/sales-form";
import { purchaseOrders } from "../../lib/api-purchase";
import { ItemBrowser, ItemSearch, itemSub } from "../../components/variant-picker";
import { PartyPicker } from "../../components/party-picker";
import { Area, Btn, Card, Input, Sel, Swatch, Tbl, Ico } from "../../components/ds";
import { useSession } from "../session";
import { rupee } from "./bits";
import { todayIso } from "../../lib/dates";
import { unitOf } from "../../lib/catalog";
import { QtyInput } from "../../components/qty-input";

interface Line { variantId: string; label: string; sku: string; name: string; colour: string; size: string; designNo: string; hex: string | null; qty: number; rate: number; taxPct: number; unit?: string }
const today = () => todayIso();
const fromItem = (i: SalesItem, qty = 1): Line => ({ variantId: i.variantId, label: i.label, sku: i.sku, name: i.name, colour: i.colour, size: i.size, designNo: i.designNo, hex: i.hex, qty, rate: i.rate, taxPct: i.taxPct, unit: i.unit });

/** New or edit purchase order: vendor, dates, godown, items with cost price. The page keeps the vendor account and the order total in view; Place order sends it to the vendor. */
export function PoForm({ edit, copy, prefillDesign }: { edit?: PurchaseOrder; copy?: PurchaseOrder; prefillDesign?: string }) {
  const src = edit ?? copy;
  const s = useSession();
  const goBack = useReturn();
  const [vendor, setVendor] = useState<{ id: string; name: string } | null>(src ? { id: src.partyId, name: src.partyName } : null);
  const [ctx, setCtx] = useState<PartyContext | null>(null);
  const [date, setDate] = useState(edit?.date ?? today());
  const [expected, setExpected] = useState(edit?.expectedDate ?? new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10)); // a week from now unless told otherwise
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState(src?.godownId ?? "");
  const [note, setNote] = useState(src?.note ?? "");
  const [lines, setLines] = useState<Line[]>(src ? src.lines.map((l) => ({ variantId: l.variantId, label: l.label, sku: l.sku, name: l.label, colour: "", size: "", designNo: "", hex: null, qty: l.qty, rate: l.rate, taxPct: l.taxPct, unit: l.unit })) : []);
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [browse, setBrowse] = useState(false), [bundles, setBundles] = useState(false), [fresh, setFresh] = useState<string | null>(null); // the name typed for a product that is not there yet
  const onNew = s.can("products", "create") ? (typed: string) => { setBrowse(false); setFresh(typed); } : undefined;
  const searchRef = useRef<HTMLInputElement>(null);
  const [focusQty, setFocusQty] = useState<string | null>(null);
  useEffect(() => { if (!focusQty) return; const el = document.querySelector<HTMLInputElement>(`[data-q="${focusQty}"]`); el?.focus(); el?.select(); setFocusQty(null); }, [focusQty, lines]);

  // Order from the product list: put that design's variants on the order at the vendor's usual cost (no vendor yet: product cost).
  useEffect(() => {
    if (!prefillDesign) return;
    void sales.items(s.team.id, prefillDesign, undefined, undefined, true).then((items) => {
      const mine = items.filter((i) => i.designNo === prefillDesign);
      if (mine.length) setLines((l) => [...l, ...mine.filter((i) => !l.some((x) => x.variantId === i.variantId)).map((i) => fromItem(i))]);
    }, () => undefined);
  }, [prefillDesign, s.team.id]);
  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown((c) => c || g[0]?.id || ""); }, () => undefined); }, [s.team.id]);
  useEffect(() => { if (!vendor) { setCtx(null); return; } void sales.context(s.team.id, "bill", vendor.id).then(setCtx, () => setCtx(null)); }, [vendor, s.team.id]);

  const add = (i: SalesItem) => setLines((l) => (l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: x.qty + 1 } : x)) : [...l, fromItem(i)]));
  const setQty = (i: SalesItem, n: number) => setLines((l) => (n <= 0 ? l.filter((x) => x.variantId !== i.variantId) : l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: n } : x)) : [...l, fromItem(i, n)]));
  const patch = (id: string, p: Partial<Line>) => setLines((l) => l.map((x) => (x.variantId === id ? { ...x, ...p } : x)));
  /** A bundle goes on the order as its pieces (every size and colour in it, times the number of bundles), at the vendor's rate. Everything is looked up first, so a failed lookup leaves the order as it was. */
  const addBundles = async (picked: { b: BundleInfo; n: number }[]) => {
    const found: { item: SalesItem; qty: number }[] = [];
    for (const { b, n } of picked) {
      const src = new Map<string, { p: Awaited<ReturnType<typeof catalog.get>>; items: SalesItem[] }>();
      for (const pid of new Set(b.items.map((i) => i.productId))) { const p = await catalog.get(s.team.id, pid); src.set(pid, { p, items: await sales.items(s.team.id, p.designNo, vendor?.id, undefined, true) }); }
      for (const it of b.items) {
        const sp = src.get(it.productId)!;
        const v = sp.p.variants.find((x) => x.sizeId === it.sizeId && (x.colourId ?? null) === (it.colourId ?? null));
        const f = v && sp.items.find((x) => x.variantId === v.id);
        if (!f) throw new Error(`${bundlePart(b, it)} of ${b.name} cannot be ordered any more. Change the bundle under Inventory, Bundles.`);
        found.push({ item: f, qty: it.qty * n });
      }
    }
    setLines((l) => found.reduce((a, f) => (a.some((x) => x.variantId === f.item.variantId) ? a.map((x) => (x.variantId === f.item.variantId ? { ...x, qty: x.qty + f.qty } : x)) : [...a, fromItem(f.item, f.qty)]), l));
    setBundles(false);
  };
  const [companyState, setCompanyState] = useState<string | null>(null);
  useEffect(() => { void settings.company(s.team.id).then((c) => setCompanyState(c.gstin ? c.gstin.slice(0, 2) : null), () => undefined); }, [s.team.id]);
  // Another state means IGST, the shop's own state means CGST and SGST (same rule as the vendor bill).
  const vState = ctx?.stateCode ?? (ctx?.gstin ? ctx.gstin.slice(0, 2) : null), intra = !vState || !companyState || vState === companyState;
  const t = useMemo(() => computeTotals(lines, { book: "gst", intra }), [lines, intra]);
  const qty = lines.reduce((a, l) => a + l.qty, 0);
  const ready = !!vendor && lines.length > 0;
  useLeaveGuard(!edit && lines.length > 0);
  const owe = ctx?.outstanding ?? 0;

  async function save(status: "draft" | "sent") {
    if (!vendor) return setError("Choose a supplier first.");
    if (!lines.length) return setError("Add at least one item.");
    setBusy(true); setError(undefined);
    const body = { partyId: vendor.id, date, expectedDate: expected || null, godownId: godownId || null, note, status, lines: lines.map(({ variantId, qty, rate, taxPct }) => ({ variantId, qty, rate, taxPct })) };
    try {
      const d = edit ? await purchaseOrders.update(s.team.id, edit.id, body) : await purchaseOrders.create(s.team.id, body);
      goBack(`/app/purchase-orders/${d.id}`);
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Check your connection and try again."); setBusy(false); }
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy) void save("sent"); }}>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="sl-form">
        <div className="col">
          <Card>
            <div className="fgrid c3">
              <PartyPicker label="Supplier" kind="vendor" value={vendor?.name} hint={ctx ? (ctx.gstin ? "GST registered supplier" : "Supplier") : undefined} onPick={(p: PartyListItem) => setVendor({ id: p.id, name: p.name })} />
              <Input label="Order date" type="date" value={date} onChange={(e) => setDate(e.target.value || today())} />
              <Input label="Expected date" type="date" value={expected} min={date} onChange={(e) => setExpected(e.target.value)} />
              {ctx && <Input label="Payment terms" readOnly value={ctx.creditDays > 0 ? `Net ${ctx.creditDays}` : "Immediate"} hint="From the supplier's account. The bill gets the same terms." />}
              {godowns.length > 1 ? <Sel label="Goods arrive in" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel> : <Input label="Goods arrive in" readOnly value={godowns[0]?.name ?? ""} />}
            </div>
          </Card>
          <Card title="Items" className="sl-items">
            <ItemSearch purchase partyId={vendor?.id} inputRef={searchRef} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onPick={(i, byKey) => { add(i); if (byKey) setFocusQty(i.variantId); }} onNew={onNew} />
            <Tbl cards min={560} head={[{ label: "Product" }, { label: "Qty", right: true }, { label: "Price", right: true }, { label: "GST", right: true }, { label: "Amount", right: true }, { label: "", w: 48 }]}>
              {lines.length === 0 ? <tr><td colSpan={6}><p className="empty">No items yet. Type in the search box above, press Choose products, or Add from bundle.</p></td></tr> : lines.map((l) => (
                <tr key={l.variantId}>
                  <td><span className="cellp"><Swatch hex={l.hex ?? "#DDD0B6"} size={40} /><span className="two"><strong>{l.name}</strong><small>{itemSub(l) || l.sku}</small></span></span></td>
                  <td className="r"><QtyInput className="q" data-q={l.variantId} aria-label={`Quantity of ${l.sku}`} value={l.qty} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); searchRef.current?.focus(); } }} onChange={(qty) => patch(l.variantId, { qty })} /></td>
                  <td className="r"><NumInput className="r" aria-label={`Price of ${l.sku}`} value={l.rate} onChange={(rate) => patch(l.variantId, { rate })} /></td>
                  <td className="r">{l.taxPct}%</td><td className="r">{rupee(r2(l.qty * l.rate))}</td>
                  <td><button type="button" className="xbtn" aria-label={`Remove ${l.sku}`} onClick={() => setLines(lines.filter((x) => x.variantId !== l.variantId))}><Ico n="close" size={16} /></button></td>
                </tr>))}
            </Tbl>
            <div className="sl-bar"><Btn icon="layers" onClick={() => setBrowse(true)}>Choose products</Btn><Btn kind="secondary" icon="layers" onClick={() => setBundles(true)}>Add from bundle</Btn></div>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>The price is what this supplier charged last time, or the purchase cost of the product. You can type another price.</p>
          </Card>
          <Card><Area label="Note to the supplier" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} /></Card>
        </div>
        <div className="sl-side">
          <Card title="Order total">
            <div className="sl-rows" data-testid="totals">
              <div className="tr"><span>{qty.toLocaleString("en-IN")}{unitOf(lines) ? ` ${unitOf(lines)}` : ""}, {lines.length} item{lines.length === 1 ? "" : "s"}</span><span>{rupee(t.subtotal)}</span></div>
              <div className="tr"><span>Input GST</span><span>{rupee(t.tax)}</span></div>
              {t.roundOff !== 0 && <div className="tr"><span>Round off</span><span>{rupee(t.roundOff)}</span></div>}
              <div className="tr"><strong>Total</strong><strong data-testid="total">{rupee(t.total)}</strong></div>
            </div>
          </Card>
          {ctx && <Card title={`${ctx.name} account`}><div className="sl-rows"><div className="tr"><span>You owe now</span><strong>{rupee(owe)}</strong></div></div></Card>}
          <Card title="What happens next"><div className="sl-rows"><span>The order is saved, not sent. Send it to the supplier on WhatsApp from the order page. Stock does not change yet.</span><span>When the goods arrive, press Receive and make bill on the order page.</span></div></Card>
        </div>
      </div>
      {!ready && <p className="sub" role="status" style={{ textAlign: "end", margin: "12px 0 0" }}>{!vendor ? "Choose the supplier to continue." : "Add at least one item to continue."}</p>}
      <div className="ph-a" style={{ justifyContent: "flex-end", marginTop: 20 }}>
        <Btn kind="secondary" disabled={!ready || busy} onClick={() => void save("draft")}>Save as draft</Btn>
        <Btn type="submit" busy={busy} disabled={!ready}>{edit ? "Save order" : "Place order"}</Btn>
      </div>
      {bundles && <BundleDialog onClose={() => setBundles(false)} onAdd={addBundles} />}
      {fresh !== null && <NewItem typed={fresh} buying godownId={godownId || undefined} onClose={() => setFresh(null)} onAdded={(i) => { add(i); setFocusQty(i.variantId); }} />}
      {browse && <ItemBrowser onNew={onNew} purchase partyId={vendor?.id} qtyOf={(id) => lines.find((x) => x.variantId === id)?.qty ?? 0} onSet={setQty} onClose={() => setBrowse(false)} />}
    </form>
  );
}
