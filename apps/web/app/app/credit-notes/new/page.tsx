"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { roundQty, type SalesDoc, type SalesDocItem } from "@dhagabook/shared";
import { ApiError, sales, settings } from "../../../lib/api";
import { Btn, Card, Empty, Input, PageHead, Sel, Tbl } from "../../../components/ds";
import { useDebounced } from "../../../components/use-debounced";
import { fmtDay, rs, rs2 } from "../../../components/sales-bits";
import { ScanCount } from "../../../components/scan-count";
import { useSession } from "../../session";
import { unitOf } from "../../../lib/catalog";
import { useReturn } from "../../../lib/use-return";
const un = (d: { lines: { unit?: string }[] } | null) => { const u = d ? unitOf(d.lines) : ""; return u ? ` (${u})` : ""; };

function Inner() {
  const s = useSession();
  const r = useRouter(), goBack = useReturn();
  const pre = useSearchParams().get("invoice");
  const [q, setQ] = useState(""); const dq = useDebounced(q, 250);
  const [found, setFound] = useState<SalesDocItem[]>([]);
  const [inv, setInv] = useState<SalesDoc | null>(null);
  const [back, setBack] = useState<Record<string, number>>({});
  const [reason, setReason] = useState(""), [ctype, setCtype] = useState<"return" | "rate_difference" | "discount" | "debit">("return"), [amt, setAmt] = useState("");
  const [restock, setRestock] = useState(true);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]); const [godownId, setGodown] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());
  useEffect(() => { void settings.masters(s.team.id, "godowns").then((g) => { setGodowns(g); setGodown(g[0]?.id ?? ""); }, () => undefined); }, [s.team.id]);
  // The goods go back to the godown they left from.
  useEffect(() => { if (inv?.godownId && godowns.some((g) => g.id === inv.godownId)) setGodown(inv.godownId); }, [inv, godowns]);
  useEffect(() => { if (pre) void sales.get(s.team.id, pre).then(setInv, () => setErr("Could not open that invoice.")); }, [pre, s.team.id]);
  useEffect(() => { if (!dq.trim() || inv) { setFound([]); return; } void sales.list(s.team.id, { kind: "invoice", q: dq.trim(), book: "gst" }).then((p) => setFound(p.items.filter((x) => x.status !== "cancelled")), () => undefined); }, [dq, inv, s.team.id]);

  const lines = inv ? inv.lines.map((l) => ({ l, left: roundQty(l.qty - (inv.credited[l.variantId] ?? 0)) })) : [];
  const picked = Object.values(back).some((x) => x > 0);
  const value = lines.reduce((a, { l }) => a + (back[l.variantId] ?? 0) * (l.taxable / l.qty), 0);
  const taxv = lines.reduce((a, { l }) => a + (back[l.variantId] ?? 0) * (l.tax / l.qty), 0);
  const returnAll = () => setBack(Object.fromEntries(lines.filter((x) => x.left > 0).map(({ l, left }) => [l.variantId, left])));
  const missing = ctype !== "return" ? (!(Number(amt) > 0) ? "Enter the amount to credit." : reason.trim().length < 3 ? "Write the reason." : "") : !picked ? "Enter how much came back." : reason.trim().length < 3 ? "Write the reason for the return." : "";
  const [tried, setTried] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!inv) return;
    if (missing) { setTried(true); return; } setBusy(true); setErr(undefined);
    try {
      if (ctype !== "return") { const d = await sales.valueNote(s.team.id, inv.id, { type: ctype, amount: Number(amt), reason }, key.current); r.push(ctype === "debit" ? `/app/invoices/${d.id}` : `/app/credit-notes/${d.id}`); return; }
      const d = await sales.creditNote(s.team.id, inv.id, { reason, godownId: restock ? godownId : null, lines: Object.entries(back).filter(([, n]) => n > 0).map(([variantId, qty]) => ({ variantId, qty })) }, key.current);
      goBack(`/app/credit-notes/${d.id}`);
    } catch (x) { setErr(x instanceof ApiError ? x.message : "Could not reach the server. Press Save again: it will not make a second credit note."); setBusy(false); }
  }
  return (
    <>
      <PageHead title="New credit note" sub="Goods returned, a rate difference or a discount" crumbs={[{ label: "Credit notes", href: "/app/credit-notes" }, { label: "New" }]} />
      {err && <p className="err" role="alert">{err}</p>}
      <form onSubmit={(e) => void save(e)} className="stack">
        <Card title="Against which invoice">
          {inv ? <div className="sl-bar"><strong>{inv.number}</strong><span>{inv.partyName} · {fmtDay(inv.date, true)} · {rs(inv.total)}</span><Btn kind="ghost" onClick={() => { setInv(null); setBack({}); }}>Change</Btn></div> : (
            <div className="sl-pick"><Input label="Invoice number or customer" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
              {found.length > 0 && <ul className="res" role="listbox" aria-label="Invoices">{found.map((x) => <li key={x.id} role="option" aria-selected={false} onClick={() => void sales.get(s.team.id, x.id).then(setInv)}><span>{x.number} · {x.partyName}</span><small>{fmtDay(x.date)} · {rs(x.total)}</small></li>)}</ul>}</div>)}
        </Card>
        {inv && <Card title="What is this credit for"><Sel label="Credit for" value={ctype} onChange={(e) => setCtype(e.target.value as typeof ctype)}><option value="return">Goods returned</option><option value="rate_difference">Rate difference (price was too high)</option><option value="discount">Discount given after billing</option><option value="debit">Debit note: customer owes more (price rise, extra charge)</option></Sel></Card>}
        {inv && ctype !== "return" && (
          <Card title={ctype === "debit" ? "Amount to charge" : "Amount to credit"}>
            <div className="fgrid"><Input label="Amount before GST" type="number" min={0} step="any" inputMode="decimal" value={amt} onChange={(e) => setAmt(e.target.value)} hint="GST is added at the invoice's own rates" /><Input label="Reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} hint="For example: Rate was Rs 90, billed at Rs 100" /></div>
            <div className="sl-bar" style={{ justifyContent: "flex-end" }}><Btn type="submit" busy={busy}>Save credit note</Btn></div>
            {tried && missing && <p className="err" role="alert">{missing}</p>}
          </Card>)}
        {inv && ctype === "return" && (
          <Card title="Items returned" action={<Btn kind="ghost" onClick={returnAll}>Return all</Btn>}>
            <ScanCount lines={lines.filter((x) => x.left > 0).map(({ l, left }) => ({ variantId: l.variantId, sku: l.sku, name: l.name, sub: [l.colour, l.size].filter(Boolean).join(" · "), max: left }))} counts={back} onCount={(v, n) => setBack({ ...back, [v]: n })} noun="invoice" label="Scan returned piece" noTable />
            <Tbl min={520} head={[{ label: "Item" }, { label: `Sold${un(inv)}`, right: true }, { label: "Already returned", right: true }, { label: `Returned now${un(inv)}`, right: true }]}>
              {lines.map(({ l, left }) => <tr key={l.id}><td>{l.name}<br /><small className="muted">{[l.colour, l.size].filter(Boolean).join(" · ")}</small></td><td className="r">{l.qty}</td><td className="r">{inv.credited[l.variantId] ?? 0}</td>
                <td className="r"><input aria-label={`Return of ${l.name} ${l.colour}`} type="number" min={0} step="any" inputMode="decimal" max={left} value={back[l.variantId] ?? ""} style={{ width: 80, minHeight: 40, textAlign: "end" }} onChange={(e) => setBack({ ...back, [l.variantId]: Math.min(left, Math.max(0, roundQty(Number(e.target.value) || 0))) })} /></td></tr>)}
            </Tbl>
            <div className="fgrid"><Input label="Reason" required minLength={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} hint="For example: Colour fade, 12 m returned" />
              {godowns.length > 0 && <Sel label="Put the goods back in" value={godownId} onChange={(e) => setGodown(e.target.value)} disabled={!restock}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}</div>
            <label className="chk"><input type="checkbox" checked={restock} onChange={() => setRestock(!restock)} />Put the returned goods back in stock</label>
            <div className="sl-bar" style={{ justifyContent: "space-between" }}><span>Credit {rs2(Math.round(value * 100) / 100)} + tax {rs2(Math.round(taxv * 100) / 100)} = <strong>{rs2(Math.round((value + taxv) * 100) / 100)}</strong> (rounded to the rupee on the note)</span><Btn type="submit" busy={busy}>Save credit note</Btn></div>
            {tried && missing && <p className="err" role="alert">{missing}</p>}
          </Card>)}
        {!inv && !found.length && <Empty>Search for the invoice the goods came back on.</Empty>}
      </form>
    </>
  );
}
export default function NewCreditNote() { return <Suspense><Inner /></Suspense>; }
