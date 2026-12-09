"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeTotals, type AccountInfo, type MasterItem, type SalesItem } from "@dhagabook/shared";
import { ApiError, parties, payments, sales, settings } from "../../lib/api";
import { Btn, Card, Empty, Ico, PageHead, SearchBox, Swatch, SkelBlock } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { rs, rs2 } from "../../components/sales-bits";
import { useSession } from "../session";

interface Row { item: SalesItem; qty: number }
type Method = "Cash" | "UPI" | "Card";
const r4 = (n: number) => Math.round((n + Number.EPSILON) * 10000) / 10000;

/** Counter billing: tap a product to add a metre, set the quantity, take payment. The price on a tile includes GST. */
export default function Pos() {
  const s = useSession();
  const r = useRouter();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 200);
  const [cat, setCat] = useState("");
  const [cats, setCats] = useState<MasterItem[]>([]);
  const [tiles, setTiles] = useState<SalesItem[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [method, setMethod] = useState<Method>("Cash");
  const [walkin, setWalkin] = useState<{ id: string; name: string } | null>(null);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [godownId, setGodown] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [ok, setOk] = useState<string>();
  const key = useRef(crypto.randomUUID());

  useEffect(() => {
    void settings.masters(s.team.id, "categories").then((c) => setCats(c.slice(0, 6)), () => undefined);
    void settings.masters(s.team.id, "godowns").then((g) => setGodown(g[0]?.id ?? ""), () => undefined);
    void parties.accounts(s.team.id).then((a) => setAccounts(a.filter((x) => x.book === "gst")), () => undefined);
    void (async () => {
      const f = (await parties.search(s.team.id, "Walk-in", "customer").catch(() => [])).find((p) => p.name.toLowerCase().startsWith("walk-in"));
      if (f) return setWalkin({ id: f.id, name: f.name });
      if (s.can("parties", "create")) { const c = await parties.create(s.team.id, { name: "Walk-in customer", kinds: ["customer"], phone: "", email: "", gstin: "", address: "", city: "", pincode: "", creditDays: 0, notes: "Counter sales" }).catch(() => null); if (c) setWalkin({ id: c.id, name: c.name }); }
    })();
  }, [s]);
  useEffect(() => {
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), undefined, c.signal, false, cat || undefined).then(setTiles, () => setTiles([]));
    return () => c.abort();
  }, [dq, cat, s.team.id]);

  const add = (i: SalesItem) => setRows((c) => (c.some((x) => x.item.variantId === i.variantId) ? c.map((x) => (x.item.variantId === i.variantId ? { ...x, qty: x.qty + 1 } : x)) : [...c, { item: i, qty: 1 }]));
  const lines = rows.map((x) => ({ qty: x.qty, rate: r4(x.item.rate / (1 + x.item.taxPct / 100)), taxPct: x.item.taxPct }));
  const t = useMemo(() => computeTotals(lines, { book: "gst", intra: true }), [rows]);
  const rateTxt = [...new Set(rows.map((x) => x.item.taxPct))];
  const account = accounts.find((a) => (method === "Cash" ? a.kind === "cash" : a.kind === "bank")) ?? accounts[0];

  async function pay() {
    if (!walkin || !rows.length) return;
    if (!godownId) return setErr("No godown is set up. Add one in Settings.");
    setBusy(true); setErr(undefined);
    try {
      const d = await sales.invoice(s.team.id, { partyId: walkin.id, godownId, book: "gst", note: `Counter sale, ${method}`, termsDays: 0, lines: rows.map((x, n) => ({ variantId: x.item.variantId, qty: x.qty, rate: lines[n]!.rate, taxPct: x.item.taxPct })) }, key.current);
      if (account && s.can("payments", "create")) await payments.create(s.team.id, { kind: "receipt", partyId: walkin.id, accountId: account.id, amount: d.total, book: "gst", note: `${d.number} (${method})` }, crypto.randomUUID());
      key.current = crypto.randomUUID(); setRows([]); setOk(`${d.number} saved, ${rs(d.total)} received by ${method.toLowerCase()}.`);
      r.push(`/app/invoices/${d.id}/print`);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second bill."); } finally { setBusy(false); }
  }
  async function hold() {
    if (!walkin || !rows.length) return;
    try { await sales.drafts.save(s.team.id, "invoice", { kind: "invoice", partyId: walkin.id, godownId: godownId || null, note: "Held at the counter", lines: rows.map((x, n) => ({ variantId: x.item.variantId, qty: x.qty, rate: lines[n]!.rate, taxPct: x.item.taxPct, discPct: 0 })) }); setRows([]); setOk("Bill held. Find it under Invoices, Draft."); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not hold the bill."); }
  }

  return (
    <>
      <PageHead title="Point of sale" sub="Counter billing for retail customers">
        <Btn kind="secondary" disabled={!rows.length} onClick={() => void hold()}>Hold bill</Btn>
        <Btn onClick={() => { setRows([]); setErr(undefined); setOk(undefined); }}>New bill</Btn>
      </PageHead>
      {err && <p className="err" role="alert">{err}</p>}{ok && <p role="status" className="ok">{ok}</p>}
      <div className="sl-pos">
        <div className="stack">
          <SearchBox value={q} onChange={setQ} placeholder="Scan barcode or search product" />
          <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
          {tiles === null ? <SkelBlock /> : tiles.length === 0 ? <Empty>No products match.</Empty> : (
            <div className="grid">{tiles.map((i) => <button type="button" className="tile" key={i.variantId} onClick={() => add(i)} aria-label={`Add ${i.name} ${i.colour}`}><Swatch hex={i.hex ?? "#DDD0B6"} size={56} /><strong>{i.name}</strong><small>{[i.colour, i.size].filter(Boolean).join(" · ")}</small><small>{rs(i.rate)} per m</small></button>)}</div>)}
        </div>
        <Card title="Bill">
          <div className="stack">
            <label className="fld">Customer<span className="box"><input readOnly value={walkin?.name ?? ""} aria-label="Customer" /></span></label>
            <div className="tw"><table className="tb" style={{ minWidth: 0 }}><thead><tr><th>Item</th><th className="r">Qty (m)</th><th className="r">Amount</th><th /></tr></thead><tbody>
              {rows.length === 0 ? <tr><td colSpan={4}><Empty>Tap a product to add it.</Empty></td></tr> : rows.map((x) => (
                <tr key={x.item.variantId}><td>{x.item.name}<br /><small className="muted">{x.item.colour}</small></td>
                  <td className="r"><input aria-label={`Quantity of ${x.item.name} ${x.item.colour}`} type="number" min={1} value={x.qty} style={{ width: 64, minHeight: 36, textAlign: "end" }} onChange={(e) => setRows(rows.map((y) => (y === x ? { ...y, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : y)))} /></td>
                  <td className="r">{rs2(x.qty * x.item.rate)}</td><td><button type="button" className="iconbtn" aria-label={`Remove ${x.item.name} ${x.item.colour}`} onClick={() => setRows(rows.filter((y) => y !== x))}><Ico n="close" size={16} /></button></td></tr>))}
            </tbody></table></div>
            <div className="sl-rows"><div className="tr"><span>GST {rateTxt.length === 1 ? `${rateTxt[0]}% ` : ""}included</span><strong>{rs2(t.tax)}</strong></div><div className="tr"><strong>To pay</strong><strong data-testid="total" style={{ fontSize: 24 }}>{rs(t.total)}</strong></div></div>
            <div className="sl-pay" role="group" aria-label="Payment method">{(["Cash", "UPI", "Card"] as Method[]).map((m) => <button type="button" key={m} className={`btn ${method === m ? "primary" : "secondary"}`} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>)}</div>
            {!account && s.can("payments", "create") && <p className="muted" style={{ margin: 0, fontSize: 12 }}>No cash or bank account yet, so the bill is saved without a receipt.</p>}
            <Btn kind="soft" icon="print" block busy={busy} disabled={!rows.length || !walkin || !s.can("sales", "create")} onClick={() => void pay()}>Print receipt</Btn>
          </div>
        </Card>
      </div>
    </>
  );
}
