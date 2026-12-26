"use client";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { GST_SLABS, computeTotals, lineTaxable, roundQty, type AccountInfo, type MasterItem, type SalesItem } from "@dhagabook/shared";
import { ApiError, imgSrc, parties, payments, sales, settings } from "../../lib/api";
import { Btn, Card, Empty, Ico, PageHead, SearchBox, Swatch, SkelBlock } from "../../components/ds";
import { useDebounced } from "../../components/use-debounced";
import { rs, rs2 } from "../../components/sales-bits";
import { Modal } from "../../components/acct-ui";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";
import { QtyInput } from "../../components/qty-input";
import { PartyPicker } from "../../components/party-picker";

/** One product on the bill. `disc` is its own discount %, `tax` the GST % chosen here instead of the product's own rate. */
interface Row { item: SalesItem; qty: number; disc?: string; tax?: number }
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
  const [walkin0, setWalkin] = useState<{ id: string; name: string } | null>(null);
  const [named, setNamed] = useState<{ id: string; name: string } | null>(null), [onCredit, setOnCredit] = useState(false);
  const [second, setSecond] = useState<Method>("UPI"), [secondAmt, setSecondAmt] = useState("");
  const walkin = named ?? walkin0;   // the counter bill goes to the walk-in customer unless a named customer is picked
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);
  const [godownId, setGodown] = useState("");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [ok, setOk] = useState<string>();
  const key = useRef(crypto.randomUUID());
  const [held, setHeld] = useState<{ id: string; total: number; date: string }[]>([]);
  const loadHeld = (wid: string) => sales.drafts.list(s.team.id, "invoice").then((p) => setHeld(p.items.filter((d) => d.partyId === wid && d.note === "Held at the counter").map((d) => ({ id: d.id, total: d.total, date: d.date }))), () => undefined);
  useEffect(() => { if (walkin0) void loadHeld(walkin0.id); }, [walkin0]);
  async function recall(id: string) {
    if (rows.length && !window.confirm("Replace the bill on screen with the held one?")) return;
    setErr(undefined);
    try {
      const d = await sales.drafts.get(s.team.id, "invoice", id), all = await sales.items(s.team.id, "");
      const next: Row[] = [], lost: string[] = [];
      for (const l of d.lines) { const it = all.find((i) => i.variantId === l.variantId); if (it) next.push({ item: { ...it, rate: l.rate }, qty: l.qty, disc: l.discPct ? String(l.discPct) : "", tax: l.taxPct }); else lost.push("a product"); }
      if (lost.length) return setErr("This held bill has products that are no longer available, so it cannot be opened here. Open it under Bills, Draft.");
      setRows(next); setDisc(""); setOk("Held bill opened. Take payment to finish it.");
      await sales.drafts.remove(s.team.id, "invoice", id); setHeld((h) => h.filter((x) => x.id !== id));
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not open the held bill."); }
  }

  useEffect(() => {
    void settings.masters(s.team.id, "categories").then((c) => setCats(c.slice(0, 6)), () => undefined);
    void settings.masters(s.team.id, "godowns").then((g) => setGodown(g[0]?.id ?? ""), () => undefined);
    void parties.accounts(s.team.id).then((a) => setAccounts(a.filter((x) => x.book === "gst")), () => undefined);
    void (async () => {
      const f = (await Promise.all(["Cash sale", "Walk-in"].map((q) => parties.search(s.team.id, q, "customer").catch(() => [])))).flat().find((p) => /^(cash sale|walk-in)/i.test(p.name)); // older shops have it as "Walk-in customer"
      if (f) return setWalkin({ id: f.id, name: f.name });
      if (s.can("parties", "create")) { const c = await parties.create(s.team.id, { name: "Cash sale", kinds: ["customer"], phone: "", email: "", gstin: "", address: "", city: "", pincode: "", creditDays: 0, notes: "Counter sales" }).catch(() => null); if (c) setWalkin({ id: c.id, name: c.name }); }
    })();
  }, [s]);
  useEffect(() => {
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), undefined, c.signal, false, cat || undefined).then(setTiles, () => setTiles([]));
    return () => c.abort();
  }, [dq, cat, s.team.id]);

  const lastKey = (g: Design) => `dhagabook.pos.last.${g.key}`;
  const addDesign = (g: Design) => {
    const one = g.items.length === 1 ? g.items[0]! : null;
    if (one) return add(one);
    let last: string | null = null; try { last = localStorage.getItem(lastKey(g)); } catch { /* ignore */ }
    const it = last ? g.items.find((i) => i.variantId === last) : undefined;
    if (it) add(it); else setPick(g);
  };
  const add = (i: SalesItem) => setRows((c) => (c.some((x) => x.item.variantId === i.variantId) ? c.map((x) => (x.item.variantId === i.variantId ? { ...x, qty: x.qty + 1 } : x)) : [...c, { item: i, qty: 1 }]));
  const [disc, setDisc] = useState(""), [given, setGiven] = useState("");
  const dp = Math.min(100, Math.max(0, Number(disc) || 0));
  // A product's own discount comes off first, then the discount on the whole bill.
  const eff = (x: Row) => { const d = Math.min(100, Math.max(0, Number(x.disc) || 0)); return dp > 0 ? Math.round((100 - ((100 - d) * (100 - dp)) / 100) * 100) / 100 : d; };
  /** A product with a price slab is always taxed at the higher rate above its limit, as on the server. */
  const slab = (x: Row) => x.item.slabLimit != null && x.item.slabPct != null && x.item.rate * (1 - eff(x) / 100) > x.item.slabLimit;
  const tax = (x: Row) => (slab(x) ? x.item.slabPct! : x.tax ?? x.item.taxPct);
  const setRow = (id: string, p: Partial<Row>) => setRows((r) => r.map((y) => (y.item.variantId === id ? { ...y, ...p } : y)));
  const lines = rows.map((x) => ({ qty: x.qty, rate: x.item.rate, taxPct: tax(x), discPct: eff(x) }));
  const t = useMemo(() => computeTotals(lines, { book: "gst", intra: true }), [rows, dp]);
  const rateTxt = [...new Set(lines.map((x) => x.taxPct))];
  const account = accounts.find((a) => (method === "Cash" ? a.kind === "cash" : a.kind === "bank")) ?? accounts[0];

  async function pay() {
    if (!walkin || !rows.length) return;
    if (!godownId) return setErr("No godown is set up. Add one in Settings.");
    setBusy(true); setErr(undefined);
    try {
      const d = await sales.invoice(s.team.id, { partyId: walkin.id, godownId, book: "gst", note: `Counter sale, ${method}`, termsDays: 0, lines: rows.map((x, n) => ({ variantId: x.item.variantId, qty: x.qty, rate: lines[n]!.rate, taxPct: lines[n]!.taxPct, discPct: lines[n]!.discPct })) }, key.current);
      let received = false, payErr = "";
      if (!onCredit && account && s.can("payments", "create")) {
        const part = Math.min(d.total, Math.max(0, Number(secondAmt) || 0)), acc2 = accounts.find((a) => (second === "Cash" ? a.kind === "cash" : a.kind === "bank")) ?? account;
        const pays = part > 0 && second !== method ? [{ m: method, acc: account, amt: Math.round((d.total - part) * 100) / 100 }, { m: second, acc: acc2, amt: part }] : [{ m: method, acc: account, amt: d.total }];
        try { for (const x of pays) if (x.amt > 0) await payments.create(s.team.id, { kind: "receipt", mode: x.m.toLowerCase(), partyId: walkin.id, accountId: x.acc.id, amount: x.amt, book: "gst", againstId: d.id, note: `${d.number} (${x.m})` }, crypto.randomUUID()); received = true; }
        catch (x) { payErr = x instanceof ApiError ? x.message : "could not reach the server"; }
      }
      key.current = crypto.randomUUID(); setRows([]); setDisc(""); setGiven(""); setSecondAmt(""); setOnCredit(false);
      if (payErr) { r.push(`/app/invoices/${d.id}?error=${encodeURIComponent(`${d.number} is saved, but the ${method.toLowerCase()} payment was not recorded (${payErr}). Use Receive payment here.`)}`); return; }
      setOk(`${d.number} saved, ${rs(d.total)} ${received ? `received${secondAmt && second !== method ? ` by ${method.toLowerCase()} and ${second.toLowerCase()}` : ` by ${method.toLowerCase()}`}` : onCredit ? "to receive later (on credit)" : "to receive (you may not record payments, so it stays unpaid)"}.`);
      r.push(`/app/invoices/${d.id}/print?receipt=1&auto=1&pos=1`);
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second bill."); } finally { setBusy(false); }
  }
  async function hold() {
    if (!walkin0 || !rows.length) return;
    try { await sales.drafts.save(s.team.id, "invoice", { kind: "invoice", partyId: walkin0.id, godownId: godownId || null, note: "Held at the counter", lines: rows.map((x, n) => ({ variantId: x.item.variantId, qty: x.qty, rate: lines[n]!.rate, taxPct: lines[n]!.taxPct, discPct: lines[n]!.discPct })) }); setRows([]); setOk("Bill held. Open it again from Held bills on this page."); void loadHeld(walkin0.id); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not hold the bill."); }
  }

  return (
    <>
      <PageHead title="Point of sale" sub="Counter billing for retail customers" more={[{ label: "Hold bill", onClick: () => void hold(), keep: true, disabled: !rows.length }, { label: "New bill", keep: true, onClick: () => { if (rows.length && !window.confirm("Clear this bill and start a new one?")) return; setRows([]); setDisc(""); setGiven(""); setNamed(null); setOnCredit(false); setSecondAmt(""); setErr(undefined); setOk(undefined); } }]} />
      {held.length > 0 && <div className="pills" role="group" aria-label="Held bills"><span className="sub">Held bills:</span>{held.map((h, n) => <button type="button" key={h.id} onClick={() => void recall(h.id)}>{`Held ${n + 1} · ${rs(h.total)}`}</button>)}</div>}
      {err && <p className="err" role="alert">{err}</p>}{ok && <p role="status" className="ok">{ok}</p>}
      <div className="sl-pos">
        <div className="stack">
          <SearchBox value={q} onChange={setQ} placeholder="Scan barcode or search product" />
          <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
          {tiles === null ? <SkelBlock /> : tiles.length === 0 ? <Empty>No products match.</Empty> : (
            <div className="grid">{designs.map((g) => {
              const one = g.items.length === 1 ? g.items[0]! : null;
              return (
                <button type="button" className="tile" key={g.key} onClick={() => addDesign(g)} aria-label={one ? `Add ${one.name} ${one.colour}` : `Choose options for ${g.name}`}>
                  {g.thumb ? <img className="tph" src={imgSrc(g.thumb)} alt="" loading="lazy" /> : <Swatch hex={one?.hex ?? g.items[0]?.hex ?? "#DDD0B6"} size={56} />}
                  <strong>{g.name}</strong>
                  <small>{one ? [one.colour, one.size].filter(Boolean).join(" · ") : `${g.items.length} options`}</small>
                  <small>{g.lo === g.hi ? `${rs(g.lo)}${per(g.items)}` : `${rs(g.lo)} to ${rs(g.hi)}${per(g.items)}`}</small>
                  {!one && <span className="optbadge" role="button" tabIndex={0} onClick={(e) => { e.stopPropagation(); setPick(g); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setPick(g); } }}>Choose options</span>}
                </button>);
            })}</div>)}
        </div>
        <div id="pos-bill"><Card title="Bill">
          <div className="stack">
            <PartyPicker label="Customer" kind="customer" value={named ? named.name : "Cash sale"} hint={named ? undefined : "Leave as cash sale, or type a name to bill a regular customer"} onPick={(p) => setNamed({ id: p.id, name: p.name })} />
            {named && <label className="chk"><input type="checkbox" checked={onCredit} onChange={(e) => setOnCredit(e.target.checked)} />Pay later (put it on {named.name}'s account)</label>}
            {named && <Btn kind="ghost" onClick={() => { setNamed(null); setOnCredit(false); }}>Back to cash sale</Btn>}
            <div className="tw"><table className="tb" style={{ minWidth: 0 }}><thead><tr><th>Item</th><th className="r">Qty</th><th className="r">Amount</th><th /></tr></thead><tbody>
              {rows.length === 0 ? <tr><td colSpan={4}><Empty>Tap a product to add it.</Empty></td></tr> : rows.map((x, n) => { const nm = `${x.item.name} ${x.item.colour}`; return (<Fragment key={x.item.variantId}>
                <tr className="pos-it"><td>{x.item.name}<br /><small className="muted">{x.item.colour}</small></td>
                  <td className="r"><QtyInput aria-label={`Quantity of ${x.item.name} ${x.item.colour}`} value={x.qty} style={{ width: 72, minHeight: 36, textAlign: "end" }} onChange={(qty) => setRow(x.item.variantId, { qty })} /></td>
                  <td className="r">{rs2(lineTaxable(lines[n]!))}{lines[n]!.discPct > 0 && <><br /><s className="muted" style={{ fontSize: 12 }}>{rs2(x.qty * x.item.rate)}</s></>}</td><td><button type="button" className="iconbtn" aria-label={`Remove ${x.item.name} ${x.item.colour}`} onClick={() => setRows(rows.filter((y) => y !== x))}><Ico n="close" size={16} /></button></td></tr>
                <tr className="pos-adj"><td colSpan={4}><div>
                  <label>Discount %<input type="number" inputMode="decimal" min={0} max={100} step="any" placeholder="0" aria-label={`Discount % of ${nm}`} value={x.disc ?? ""} onChange={(e) => setRow(x.item.variantId, { disc: Number(e.target.value) > 100 ? "100" : e.target.value })} /></label>
                  <label>GST<select aria-label={`GST % of ${nm}`} value={tax(x)} disabled={slab(x)} title={slab(x) ? "Set by the price limit on this product" : undefined} onChange={(e) => setRow(x.item.variantId, { tax: Number(e.target.value) })}>{[...new Set([...GST_SLABS, tax(x)])].sort((a, b) => a - b).map((g) => <option key={g} value={g}>{g}%</option>)}</select></label>
                </div></td></tr></Fragment>); })}
            </tbody></table></div>
            <div className="sl-rows"><div className="tr"><span>Items (before GST)</span><strong>{rs2(t.subtotal)}</strong></div><div className="tr"><span>GST {rateTxt.length === 1 ? `${rateTxt[0]}% ` : ""}added on top</span><strong>{rs2(t.tax)}</strong></div><div className="tr"><strong>To pay</strong><strong data-testid="total" style={{ fontSize: 24 }}>{rs(t.total)}</strong></div></div>
            <label className="fld">Discount on the whole bill %<span className="box"><input type="number" inputMode="decimal" min={0} max={100} step="any" value={disc} aria-label="Discount percent" placeholder="0" onChange={(e) => setDisc(e.target.value)} /></span></label>
            <div className="sl-pay" role="group" aria-label="Payment method">{(["Cash", "UPI", "Card"] as Method[]).map((m) => <button type="button" key={m} className={`btn ${method === m ? "primary" : "secondary"}`} aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>)}</div>
            {method === "Cash" && rows.length > 0 && <>
              <label className="fld">Cash given<span className="box"><input type="number" inputMode="decimal" min={0} step="any" value={given} aria-label="Cash given" placeholder={String(t.total)} onChange={(e) => setGiven(e.target.value)} /></span></label>
              {Number(given) > 0 && <div className="tr"><span>{Number(given) >= t.total ? "Change to give back" : "Still to collect"}</span><strong>{rs2(Math.abs(Number(given) - t.total))}</strong></div>}
            </>}
            {!onCredit && rows.length > 0 && <label className="fld">Part paid another way (optional)<span className="box" style={{ display: "flex", gap: 6 }}><input type="number" inputMode="decimal" min={0} step="any" value={secondAmt} aria-label="Amount paid by the second method" placeholder="0" onChange={(e) => setSecondAmt(e.target.value)} /><select aria-label="Second payment method" value={second} onChange={(e) => setSecond(e.target.value as Method)}>{(["Cash", "UPI", "Card"] as Method[]).filter((m) => m !== method).map((m) => <option key={m} value={m}>{m}</option>)}</select></span></label>}
            {!account && s.can("payments", "create") && <p className="muted" style={{ margin: 0, fontSize: 12 }}>No cash or bank account yet, so the bill is saved without a receipt.</p>}
            <Btn kind="soft" icon="print" block busy={busy} disabled={!rows.length || !walkin || !s.can("sales", "create")} onClick={() => void pay()}>{rows.length ? `Take payment ${rs(t.total)} and print` : "Take payment"}</Btn>
          </div>
        </Card></div>
      </div>
      {rows.length > 0 && <div className="pos-bar" role="region" aria-label="Bill total"><span><b>{rows.length} {rows.length === 1 ? "item" : "items"}</b><small>{rs2(t.total)} to pay</small></span><Btn onClick={() => document.getElementById("pos-bill")?.scrollIntoView({ behavior: "smooth", block: "start" })}>Review and pay</Btn></div>}
      {pick && <OptionPicker d={pick} have={rows} onClose={() => setPick(null)} onApply={(chosen) => { try { if (chosen[0]) localStorage.setItem(lastKey(pick), chosen[chosen.length - 1]!.item.variantId); } catch { /* ignore */ } setRows((cur) => { const rest = cur.filter((x) => !pick.items.some((i) => i.variantId === x.item.variantId)); return [...rest, ...chosen.map((x) => { const was = cur.find((y) => y.item.variantId === x.item.variantId); return was ? { ...was, qty: x.qty } : x; })]; }); setPick(null); }} />}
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
            <span className="ol-name"><b>{[i.colour, i.size].filter(Boolean).join(" · ") || i.sku}</b><small>{rs(i.rate)}{per([i])} · {i.service ? "" : i.stock > 0 ? `${i.stock} in stock` : "Out of stock"}</small></span>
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