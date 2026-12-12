"use client";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { computeTotals, roundQty, type AccountInfo, type MasterItem, type SalesItem } from "@dhagabook/shared";
import { ApiError, imgSrc, parties, payments, sales, settings } from "../../lib/api";
import { Btn, Card, Empty, Ico, PageHead, SearchBox, Swatch, SkelBlock } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { rs, rs2 } from "../../components/sales-bits";
import { Modal } from "../../components/acct-ui";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";
import { QtyInput } from "../../components/qty-input";

interface Row { item: SalesItem; qty: number }
/** One card per design: the colours and sizes of Anarkali are options inside it, not separate cards. */
interface Design { key: string; name: string; designNo: string; items: SalesItem[]; thumb: string | null; lo: number; hi: number; stock: number }
const group = (l: SalesItem[]): Design[] => {
  const m = new Map<string, Design>();
  for (const i of l) {
    const k = i.designNo || i.name;
    const g = m.get(k) ?? { key: k, name: i.name, designNo: i.designNo, items: [], thumb: null, lo: i.rate, hi: i.rate, stock: 0 };
    g.items.push(i); g.lo = Math.min(g.lo, i.rate); g.hi = Math.max(g.hi, i.rate); g.stock += i.stock; g.thumb ??= i.thumbUrl;
    m.set(k, g);
  }
  return [...m.values()];
};
const per = (l: SalesItem[]) => { const u = unitOf(l); return u ? ` per ${u}` : ""; };
type Method = "Cash" | "UPI" | "Card";

/** Counter billing: tap a product to add one, set the quantity, take payment. Prices are before GST and GST is added on top, exactly as on an invoice. */
export default function Pos() {
  const s = useSession();
  const r = useRouter();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 200);
  const [cat, setCat] = useState("");
  const [cats, setCats] = useState<MasterItem[]>([]);
  const [tiles, setTiles] = useState<SalesItem[] | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [pick, setPick] = useState<Design | null>(null);
  const designs = useMemo(() => group(tiles ?? []), [tiles]);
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
  const [disc, setDisc] = useState(""), [given, setGiven] = useState("");
  const dp = Math.min(100, Math.max(0, Number(disc) || 0));
  const lines = rows.map((x) => ({ qty: x.qty, rate: x.item.rate, taxPct: x.item.taxPct, discPct: dp }));
  const t = useMemo(() => computeTotals(lines, { book: "gst", intra: true }), [rows, dp]);
  const rateTxt = [...new Set(rows.map((x) => x.item.taxPct))];
  const account = accounts.find((a) => (method === "Cash" ? a.kind === "cash" : a.kind === "bank")) ?? accounts[0];

  async function pay() {
    if (!walkin || !rows.length) return;
    if (!godownId) return setErr("No godown is set up. Add one in Settings.");
    setBusy(true); setErr(undefined);
    try {
      const d = await sales.invoice(s.team.id, { partyId: walkin.id, godownId, book: "gst", note: `Counter sale, ${method}`, termsDays: 0, lines: rows.map((x, n) => ({ variantId: x.item.variantId, qty: x.qty, rate: lines[n]!.rate, taxPct: x.item.taxPct, discPct: dp })) }, key.current);
      let received = false, payErr = "";
      if (account && s.can("payments", "create")) {
        try { await payments.create(s.team.id, { kind: "receipt", mode: method.toLowerCase(), partyId: walkin.id, accountId: account.id, amount: d.total, book: "gst", againstId: d.id, note: `${d.number} (${method})` }, crypto.randomUUID()); received = true; }
        catch (x) { payErr = x instanceof ApiError ? x.message : "could not reach the server"; }
      }
      key.current = crypto.randomUUID(); setRows([]); setDisc(""); setGiven("");
      if (payErr) { r.push(`/app/invoices/${d.id}?error=${encodeURIComponent(`${d.number} is saved, but the ${method.toLowerCase()} payment was not recorded (${payErr}). Use Receive payment here.`)}`); return; }
      setOk(`${d.number} saved, ${rs(d.total)} ${received ? `received by ${method.toLowerCase()}` : "to receive (you may not record payments, so it stays unpaid)"}.`);
      r.push(`/app/invoices/${d.id}/print?receipt=1&auto=1&pos=1`);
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
        <Btn kind="secondary" onClick={() => { if (rows.length && !window.confirm("Clear this bill and start a new one?")) return; setRows([]); setDisc(""); setGiven(""); setErr(undefined); setOk(undefined); }}>New bill</Btn>
      </PageHead>
      {err && <p className="err" role="alert">{err}</p>}{ok && <p role="status" className="ok">{ok}</p>}
      <div className="sl-pos">
        <div className="stack">
          <SearchBox value={q} onChange={setQ} placeholder="Scan barcode or search product" />
          <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
          {tiles === null ? <SkelBlock /> : tiles.length === 0 ? <Empty>No products match.</Empty> : (
            <div className="grid">{designs.map((g) => {
              const one = g.items.length === 1 ? g.items[0]! : null;
              return (
                <button type="button" className="tile" key={g.key} onClick={() => (one ? add(one) : setPick(g))} aria-label={one ? `Add ${one.name} ${one.colour}` : `Choose options for ${g.name}`}>
                  {g.thumb ? <img className="tph" src={imgSrc(g.thumb)} alt="" loading="lazy" /> : <Swatch hex={one?.hex ?? g.items[0]?.hex ?? "#DDD0B6"} size={56} />}
                  <strong>{g.name}</strong>
                  <small>{one ? [one.colour, one.size].filter(Boolean).join(" · ") : `${g.items.length} options`}</small>
                  <small>{g.lo === g.hi ? `${rs(g.lo)}${per(g.items)}` : `${rs(g.lo)} to ${rs(g.hi)}${per(g.items)}`}</small>
                  {!one && <span className="optbadge">Choose options</span>}
                </button>);
            })}</div>)}
        </div>
        <div id="pos-bill"><Card title="Bill">
          <div className="stack">
            <label className="fld">Customer<span className="box"><input readOnly value={walkin?.name ?? ""} aria-label="Customer" /></span></label>
            <div className="tw"><table className="tb" style={{ minWidth: 0 }}><thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Amount</th><th /></tr></thead><tbody>
              {rows.length === 0 ? <tr><td colSpan={4}><Empty>Tap a product to add it.</Empty></td></tr> : rows.map((x) => (
                <tr key={x.item.variantId}><td>{x.item.name}<br /><small className="muted">{x.item.colour}</small></td>
                  <td className="r"><QtyInput aria-label={`Quantity of ${x.item.name} ${x.item.colour}`} value={x.qty} style={{ width: 72, minHeight: 36, textAlign: "end" }} onChange={(qty) => setRows((r) => r.map((y) => (y.item.variantId === x.item.variantId ? { ...y, qty } : y)))} /></td>
                  <td className="r">{rs2(x.qty * x.item.rate)}</td><td><button type="button" className="iconbtn" aria-label={`Remove ${x.item.name} ${x.item.colour}`} onClick={() => setRows(rows.filter((y) => y !== x))}><Ico n="close" size={16} /></button></td></tr>))}
            </tbody></table></div>
            <div className="sl-rows"><div className="tr"><span>Items (before GST)</span><strong>{rs2(t.subtotal)}</strong></div><div className="tr"><span>GST {rateTxt.length === 1 ? `${rateTxt[0]}% ` : ""}added on top</span><strong>{rs2(t.tax)}</strong></div><div className="tr"><strong>To pay</strong><strong data-testid="total" style={{ fontSize: 24 }}>{rs(t.total)}</strong></div></div>
            <label className="fld">Discount %<span className="box"><input type="number" inputMode="decimal" min={0} max={100} step="any" value={disc} aria-label="Discount percent" placeholder="0" onChange={(e) => setDisc(e.target.value)} /></span></label>
            <div className="sl-pay" role="group" aria-label="Payment method">{(["Cash", "UPI", "Card"] as Method[]).map((m) => <button type="button" key={m} className={`btn ${method === m ? "primary" : "secondary"}`} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>)}</div>
            {method === "Cash" && rows.length > 0 && <>
              <label className="fld">Cash given<span className="box"><input type="number" inputMode="decimal" min={0} step="any" value={given} aria-label="Cash given" placeholder={String(t.total)} onChange={(e) => setGiven(e.target.value)} /></span></label>
              {Number(given) > 0 && <div className="tr"><span>{Number(given) >= t.total ? "Change to give back" : "Still to collect"}</span><strong>{rs2(Math.abs(Number(given) - t.total))}</strong></div>}
            </>}
            {!account && s.can("payments", "create") && <p className="muted" style={{ margin: 0, fontSize: 12 }}>No cash or bank account yet, so the bill is saved without a receipt.</p>}
            <Btn kind="soft" icon="print" block busy={busy} disabled={!rows.length || !walkin || !s.can("sales", "create")} onClick={() => void pay()}>{rows.length ? `Take payment ${rs(t.total)} and print` : "Take payment"}</Btn>
          </div>
        </Card></div>
      </div>
      {rows.length > 0 && <div className="pos-bar" role="region" aria-label="Bill total"><span><b>{rows.length} {rows.length === 1 ? "item" : "items"}</b><small>{rs2(t.total)} to pay</small></span><Btn onClick={() => document.getElementById("pos-bill")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Review and pay</Btn></div>}
      {pick && <OptionPicker d={pick} have={rows} onClose={() => setPick(null)} onApply={(chosen) => { setRows((cur) => { const rest = cur.filter((x) => !pick.items.some((i) => i.variantId === x.item.variantId)); return [...rest, ...chosen]; }); setPick(null); }} />}
    </>
  );
}

/** Pick the colours and sizes of one design and a quantity for each, then add them all to the bill. */
function OptionPicker({ d, have, onClose, onApply }: { d: Design; have: Row[]; onClose: () => void; onApply: (rows: Row[]) => void }) {
  const s = useSession();
  const [items, setItems] = useState<SalesItem[]>(d.items);
  const [qty, setQty] = useState<Record<string, number>>(() => Object.fromEntries(have.filter((x) => d.items.some((i) => i.variantId === x.item.variantId)).map((x) => [x.item.variantId, x.qty])));
  const [find, setFind] = useState("");
  // The card list is capped, so ask for every option of this design.
  useEffect(() => { void sales.items(s.team.id, d.designNo || d.name).then((all) => { const mine = all.filter((i) => (i.designNo || i.name) === d.key); if (mine.length > d.items.length) setItems(mine); }, () => undefined); }, [s.team.id, d]);
  const shown = items.filter((i) => !find.trim() || `${i.colour} ${i.size}`.toLowerCase().includes(find.trim().toLowerCase()));
  const set = (id: string, n: number) => setQty((c) => ({ ...c, [id]: Math.max(0, roundQty(n)) }));
  const total = Object.values(qty).reduce((a, n) => a + (n > 0 ? 1 : 0), 0);
  return (
    <Modal title={d.name} wide onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn disabled={total === 0} onClick={() => onApply(items.filter((i) => (qty[i.variantId] ?? 0) > 0).map((i) => ({ item: i, qty: qty[i.variantId]! })))}>Add {total || ""} {total === 1 ? "option" : "options"} to bill</Btn></>}>
      <p className="sub" style={{ margin: 0 }}>{d.designNo && `${d.designNo} · `}Choose the colours and sizes the customer wants, then set the quantity for each.</p>
      {items.length > 8 && <SearchBox value={find} onChange={setFind} placeholder="Find a colour or size" />}
      <ul className="optlist" aria-label="Options">
        {shown.map((i) => (
          <li key={i.variantId} data-on={(qty[i.variantId] ?? 0) > 0}>
            <Swatch hex={i.hex ?? "#DDD0B6"} size={36} />
            <span className="ol-name"><b>{[i.colour, i.size].filter(Boolean).join(" · ") || i.sku}</b><small>{rs(i.rate)}{per([i])} · {i.stock > 0 ? `${i.stock} in stock` : "Out of stock"}</small></span>
            <span className="stepper">
              <button type="button" aria-label={`Less ${i.colour} ${i.size}`} onClick={() => set(i.variantId, (qty[i.variantId] ?? 0) - 1)} disabled={(qty[i.variantId] ?? 0) === 0}>−</button>
              <input aria-label={`Quantity of ${i.colour} ${i.size}`} type="number" min={0} step="any" inputMode="decimal" value={qty[i.variantId] ?? 0} onChange={(e) => set(i.variantId, Number(e.target.value) || 0)} />
              <button type="button" aria-label={`More ${i.colour} ${i.size}`} onClick={() => set(i.variantId, (qty[i.variantId] ?? 0) + 1)}>+</button>
            </span>
          </li>))}
        {shown.length === 0 && <li className="ol-empty">No option matches.</li>}
      </ul>
    </Modal>
  );
}