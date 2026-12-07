"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeTotals, splitAmount, r2, type PartyListItem, type SalesDoc, type SalesItem } from "@dhagabook/shared";
import { ApiError, api, sales } from "../lib/api";
import { inr } from "../lib/money";
import { PartyPicker } from "./party-picker";
import { useDebounced } from "./use-debounced";
import { Button, ErrorText, Field, Select } from "./ui";
import { useSession } from "../app/session";

interface Line { variantId: string; label: string; sku: string; qty: number; rate: number; taxPct: number; stock: number }
export type FormKind = "quotation" | "order" | "invoice" | "bill";

/** One form for quotation, order and invoice. Lines are added and removed instantly on screen; the server is asked once, on Save. */
export function SalesForm({ kind, edit }: { kind: FormKind; edit?: SalesDoc }) {
  const s = useSession();
  const r = useRouter();
  const [party, setParty] = useState<Pick<PartyListItem, "id" | "name"> | null>(edit ? { id: edit.partyId, name: edit.partyName } : null);
  const [lines, setLines] = useState<Line[]>(edit ? edit.lines.map((l) => ({ variantId: l.variantId, label: l.label, sku: l.sku, qty: l.qty, rate: l.rate, taxPct: l.taxPct, stock: 0 })) : []);
  const [book, setBook] = useState<"gst" | "ch">("gst");
  const [chPercent, setCh] = useState(edit?.chPercent ?? 0);
  const [note, setNote] = useState(edit?.note ?? "");
  const [vendorBillNo, setVbn] = useState("");
  const stockIn = kind === "bill";
  const stockMove = kind === "invoice" || kind === "bill";
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState("");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  const [q, setQ] = useState(""); const dq = useDebounced(q, 250);
  const [found, setFound] = useState<SalesItem[]>([]);

  useEffect(() => { if (stockMove) void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown(g[0]?.id ?? ""); }); }, [stockMove, s.team.id]);
  useEffect(() => {
    if (!dq.trim()) { setFound([]); return; }
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), party?.id, c.signal, stockIn).then(setFound, () => undefined);
    return () => c.abort();
  }, [dq, party?.id, s.team.id, stockIn]);

  const add = (i: SalesItem) => { setLines((l) => (l.some((x) => x.variantId === i.variantId) ? l.map((x) => (x.variantId === i.variantId ? { ...x, qty: x.qty + 1 } : x)) : [...l, { variantId: i.variantId, label: i.label, sku: i.sku, qty: 1, rate: i.rate, taxPct: i.taxPct, stock: i.stock }])); setQ(""); setFound([]); };
  const patch = (id: string, p: Partial<Line>) => setLines((l) => l.map((x) => (x.variantId === id ? { ...x, ...p } : x)));

  const eff = stockMove ? book : "gst";
  const split = eff === "gst" && s.team.ch && chPercent > 0;
  const totals = useMemo(() => {
    const calc = (b: "gst" | "ch", part?: "gst" | "ch") => lines.map((l) => ({ qty: l.qty, rate: l.rate, taxPct: b === "ch" ? 0 : l.taxPct, taxable: part ? splitAmount(r2(l.qty * l.rate), chPercent)[part] : undefined }));
    return { gst: computeTotals(calc(eff, split ? "gst" : undefined), { book: eff, intra: true }), ch: split ? computeTotals(calc("ch", "ch"), { book: "ch", intra: true }) : null };
  }, [lines, eff, split, chPercent]);

  async function save(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    const body = { partyId: party!.id, note, lines: lines.map(({ variantId, qty, rate, taxPct }) => ({ variantId, qty, rate, taxPct })), chPercent: eff === "gst" ? chPercent : 0 };
    try {
      const d = edit ? await sales.updateDoc(s.team.id, edit.id, body)
        : kind === "bill" ? await sales.bill(s.team.id, { ...body, book, godownId, vendorBillNo }, key.current)
        : kind === "invoice" ? await sales.invoice(s.team.id, { ...body, book, godownId }, key.current)
        : await sales.createDoc(s.team.id, { ...body, kind });
      r.push(`/app/sales/${d.id}`);
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press Save again: it will not make a second bill."); setBusy(false); }
  }
  const over = lines.filter((l) => kind === "invoice" && l.stock > 0 && l.qty > l.stock).length;
  return (
    <form className="card" onSubmit={save}>
      <div className="grid c2">
        <div>
          <PartyPicker label={stockIn ? "Vendor" : "Customer"} kind={stockIn ? "vendor" : "customer"} onPick={setParty} />
          {party && <p style={{ margin: "6px 0 0" }}><span className="badge">{party.name}</span></p>}
        </div>
        {stockMove && s.team.ch && <Select label="Book" value={book} onChange={(e) => setBook(e.target.value as "gst" | "ch")}><option value="gst">GST</option><option value="ch">CH (no tax)</option></Select>}
        {stockMove && <Select label={stockIn ? "Goods arrive in" : "Goods leave from"} value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>}
        {stockIn && <Field label="Vendor bill number" maxLength={60} value={vendorBillNo} onChange={(e) => setVbn(e.target.value)} />}
        {eff === "gst" && s.team.ch && <Field label="CH share % (split)" type="number" min={0} max={99.99} step="0.01" value={String(chPercent)} onChange={(e) => setCh(Number(e.target.value) || 0)} />}
      </div>
      <div className="combo" style={{ marginTop: 12 }}>
        <label className="field" htmlFor="item-q">Add item</label>
        <input id="item-q" value={q} autoComplete="off" placeholder="Design, name or SKU" onChange={(e) => setQ(e.target.value)} style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} />
        {found.length > 0 && <ul aria-label="Items">{found.map((i) => <li key={i.variantId} role="option" aria-selected={false} onClick={() => add(i)}><span>{i.label}</span><span className="muted">{inr(i.rate)} · stock {i.stock}</span></li>)}</ul>}
      </div>
      {lines.length > 0 && (
        <div className="tbl-wrap" tabIndex={0} style={{ margin: "12px 0" }}><table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Tax %</th><th className="num">Amount</th><th /></tr></thead><tbody>
          {lines.map((l) => <tr key={l.variantId}><td>{l.label}</td>
            <td className="num"><input aria-label={`Quantity of ${l.sku}`} type="number" min={1} value={l.qty} onChange={(e) => patch(l.variantId, { qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) })} style={{ width: 70, minHeight: 36, textAlign: "end" }} /></td>
            <td className="num"><input aria-label={`Rate of ${l.sku}`} type="number" min={0} step="0.01" value={l.rate} onChange={(e) => patch(l.variantId, { rate: Number(e.target.value) || 0 })} style={{ width: 90, minHeight: 36, textAlign: "end" }} /></td>
            <td className="num">{eff === "ch" ? 0 : l.taxPct}</td><td className="num">{inr(r2(l.qty * l.rate))}</td>
            <td><Button type="button" variant="ghost" size="sm" onClick={() => setLines(lines.filter((x) => x.variantId !== l.variantId))}>Remove</Button></td></tr>)}
        </tbody></table></div>
      )}
      {over > 0 && <p className="err" role="status">Some quantities are more than the stock on hand.</p>}
      {lines.length > 0 && (
        <dl style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: "4px 16px", maxWidth: 360, marginInlineStart: "auto" }} data-testid="totals">
          <dt>{split ? "GST share" : "Subtotal"}</dt><dd className="num" style={{ margin: 0 }}>{inr(totals.gst.subtotal)}</dd>
          {eff === "gst" && <><dt>Tax</dt><dd className="num" style={{ margin: 0 }}>{inr(totals.gst.tax)}</dd><dt>Round off</dt><dd className="num" style={{ margin: 0 }}>{inr(totals.gst.roundOff)}</dd></>}
          <dt><strong>{split ? "GST bill total" : "Total"}</strong></dt><dd className="num" style={{ margin: 0 }} data-testid="total"><strong>{inr(totals.gst.total)}</strong></dd>
          {totals.ch && <><dt>CH bill</dt><dd className="num" style={{ margin: 0 }} data-testid="ch-total">{inr(totals.ch.total)}</dd></>}
        </dl>
      )}
      <label className="field">Note<input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} /></label>
      <ErrorText>{error}</ErrorText>
      <Button busy={busy} type="submit" disabled={!party || !lines.length || (stockMove && !godownId)}>{edit ? "Save changes" : kind === "bill" ? "Save bill" : kind === "invoice" ? "Issue invoice" : kind === "order" ? "Save order" : "Save quotation"}</Button>
    </form>
  );
}
