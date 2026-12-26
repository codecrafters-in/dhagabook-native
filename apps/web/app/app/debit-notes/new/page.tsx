"use client";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { roundQty, type SalesDoc, type SalesDocItem } from "@dhagabook/shared";
import { ApiError, api } from "../../../lib/api";
import { debitNotes } from "../../../lib/api-purchase";
import { Area, Btn, Card, Empty, PageHead, Sel, Tbl, SkelBlock } from "../../../components/ds";
import { useDebounced } from "../../../components/use-debounced";
import { useSession } from "../../session";
import { Combo, rupee } from "../../purchase-orders/bits";
import { unitOf } from "../../../lib/catalog";
import { useReturn } from "../../../lib/use-return";
const un = (d: { lines: { unit?: string }[] } | null) => { const u = d ? unitOf(d.lines) : ""; return u ? ` (${u})` : ""; };

function Form() {
  const s = useSession();
  const goBack = useReturn();
  const preset = useSearchParams().get("bill");
  const [bq, setBq] = useState(""); const dbq = useDebounced(bq, 250);
  const [found, setFound] = useState<SalesDocItem[]>([]);
  const [bill, setBill] = useState<SalesDoc | null>(null);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [godownId, setGodown] = useState("");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const key = useRef(crypto.randomUUID());

  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGodown((cur) => cur || g[0]?.id || ""); }, () => undefined); }, [s.team.id]);
  useEffect(() => {
    if (!dbq.trim() || bill) { setFound([]); return; }
    const c = new AbortController();
    debitNotes.list(s.team.id, { kind: "bill", q: dbq.trim() }, c.signal).then((p) => setFound(p.items.filter((b) => b.status !== "cancelled")), () => undefined);
    return () => c.abort();
  }, [dbq, bill, s.team.id]);
  const pick = (id: string) => debitNotes.get(s.team.id, id).then((b) => { setBill(b); setBq(b.number); setQty({}); setError(undefined); setGodown((g) => g || b.godownId || godowns[0]?.id || ""); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the bill."));
  useEffect(() => { if (preset) void pick(preset); }, [preset]);

  const left = (l: SalesDoc["lines"][number]) => roundQty(l.qty - (bill?.credited[l.variantId] ?? 0));
  const lines = bill ? bill.lines.map((l) => ({ l, q: qty[l.variantId] ?? 0 })).filter((x) => x.q > 0) : [];
  const amount = lines.reduce((a, { l, q }) => a + (l.taxable / l.qty) * q * (1 + l.taxPct / 100), 0);

  async function save() {
    if (!bill) return;
    setBusy(true); setError(undefined);
    try {
      const d = await debitNotes.create(s.team.id, bill.id, { reason: reason.trim(), godownId: godownId || null, lines: lines.map(({ l, q }) => ({ variantId: l.variantId, qty: q })) }, key.current);
      goBack(`/app/debit-notes/${d.id}`);
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not reach the server. Press Create again: it will not make a second purchase return."); setBusy(false); }
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (!busy && lines.length && reason.trim().length >= 3) void save(); }} style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <Card title="Against which bill?">
        <div className="fgrid c3" style={{ marginTop: 12 }}>
          <Combo label="Purchase bill" value={bq} placeholder="Bill number or supplier" onQuery={(v) => { setBq(v); setBill(null); }} results={found.map((b) => ({ ...b, key: b.id }))} onPick={(b) => void pick(b.id)}
            render={(b) => <><span>{b.number} · {b.partyName}</span><small>{rupee(b.total)}</small></>} />
          <div className="span2"><Area label="Reason" rows={2} maxLength={300} value={reason} placeholder="Shade mismatch, short length…" onChange={(e) => setReason(e.target.value)} /></div>
          <Sel label="Take returned stock out of" value={godownId} onChange={(e) => setGodown(e.target.value)}><option value="">Do not change stock (money claim only)</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
        </div>
      </Card>
      <Card title="Items returned" sub={bill ? `${bill.number} · ${bill.partyName}` : undefined}>
        {!bill ? <Empty>Choose a bill above to pick the items.</Empty> : (
          <div style={{ marginTop: 12 }}>
            <Tbl cards min={560} head={[{ label: "Item" }, { label: `Billed${un(bill)}`, right: true }, { label: `Can return${un(bill)}`, right: true }, { label: `Return${un(bill)}`, right: true }]}>
              {bill.lines.map((l) => (
                <tr key={l.variantId}><td>{l.label}</td><td className="r">{l.qty}</td><td className="r">{left(l)}</td>
                  <td className="r po-lines"><input className="q" aria-label={`Return quantity of ${l.sku}`} type="number" min={0} step="any" inputMode="decimal" max={left(l)} disabled={left(l) === 0} value={qty[l.variantId] ?? 0} onChange={(e) => setQty({ ...qty, [l.variantId]: Math.min(left(l), Math.max(0, roundQty(Number(e.target.value) || 0))) })} /></td></tr>))}
            </Tbl>
            <dl className="po-sum" style={{ marginTop: 16 }}><dt><strong>Purchase return value</strong></dt><dd data-testid="total"><strong>{rupee(Math.round(amount * 100) / 100)}</strong></dd></dl>
          </div>
        )}
      </Card>
      {error && <p className="err" role="alert">{error}</p>}
      {(!bill || lines.length === 0 || reason.trim().length < 3) && <p className="sub" role="status" style={{ textAlign: "end", margin: 0 }}>{!bill ? "Choose a bill to continue." : lines.length === 0 ? "Enter a return quantity for at least one item." : "Write the reason (at least 3 characters)."}</p>}
      <div className="ph-a" style={{ justifyContent: "flex-end" }}><Btn type="submit" busy={busy} disabled={!bill || lines.length === 0 || reason.trim().length < 3}>Create purchase return</Btn></div>
    </form>
  );
}

export default function NewDebitNote() {
  return (
    <>
      <PageHead title="New purchase return" sub="Return goods or claim from a supplier against a bill" crumbs={[{ href: "/app/debit-notes", label: "Purchase returns" }, { label: "New purchase return" }]} />
      <Suspense fallback={<SkelBlock />}><Form /></Suspense>
    </>
  );
}
