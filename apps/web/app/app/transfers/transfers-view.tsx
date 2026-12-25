"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { roundQty, type MasterItem, type TransferRow } from "@dhagabook/shared";
import { ApiError, settings, stock } from "../../lib/api";
import { Area, Btn, Chip, Empty, LinkBtn, PageHead, ListToolbar, Sel, TabsBar, Tbl, SkelRows, exportItems } from "../../components/ds";
import { Drop, Modal, ModalActions, PERIODS, Pick, dmy, downloadCsv, qty, range, type Period } from "../../components/acct-ui";
import { useDebounced } from "../../components/use-debounced";
import { ItemBrowser } from "../../components/variant-picker";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";

type Hit = { variantId: string; sku: string; label: string; qty: number; unit?: string };

function NewTransfer({ godowns, onClose, onDone, onRefresh }: { godowns: MasterItem[]; onClose: () => void; onDone: () => void; onRefresh?: () => void }) {
  const s = useSession();
  const [from, setFrom] = useState(godowns[0]?.id ?? ""), [to, setTo] = useState(godowns[1]?.id ?? "");
  const [lines, setLines] = useState<{ hit: Hit; q: string }[]>([]);
  const [transit, setTransit] = useState(true), [note, setNote] = useState(""), [browse, setBrowse] = useState(false);
  // The browser shows total stock; fetch what is in the source godown when a product is first added.
  const un = unitOf(lines.map((l) => l.hit)) ? ` (${unitOf(lines.map((l) => l.hit))})` : "";
  async function setFromBrowser(item: { variantId: string }, n: number) {
    if (n <= 0) { setLines((l) => l.filter((x) => x.hit.variantId !== item.variantId)); return; }
    if (lines.some((x) => x.hit.variantId === item.variantId)) { setLines((l) => l.map((x) => (x.hit.variantId === item.variantId ? { ...x, q: String(n) } : x))); return; }
    const hit = await stock.variants(s.team.id, "", from, undefined, item.variantId).then((h) => h.find((x) => x.variantId === item.variantId), () => undefined);
    if (hit) setLines((l) => (l.some((x) => x.hit.variantId === hit.variantId) ? l : [...l, { hit, q: String(n) }]));
  }
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string>();
  async function save(more = false) {
    if (from === to) return setError("Choose two different godowns");
    const ls = lines.filter((l) => Number(l.q) > 0);
    if (!ls.length) return setError("Add at least one product with a quantity");
    setBusy(true); setError(undefined);
    try { await stock.post(s.team.id, "transfer", { fromGodownId: from, toGodownId: to, note, inTransit: transit, lines: ls.map((l) => ({ variantId: l.hit.variantId, qty: roundQty(Number(l.q)) })) }); if (more) { setSaved(`Transfer saved (${ls.length} product${ls.length === 1 ? "" : "s"}). Add the next one.`); setLines([]); setNote(""); setBusy(false); onRefresh?.(); } else onDone(); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save. Try again."); setBusy(false); }
  }
  if (godowns.length < 2) return (
    <Modal title="New transfer" onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Close</Btn><LinkBtn href="/app/settings/godowns">Add a second godown</LinkBtn></>}>
      <p style={{ margin: 0 }}>A transfer moves stock from one godown or shop to another. You have only one godown so far, so add the second one first.</p>
    </Modal>
  );
  return (
    <Modal title="New transfer" onClose={onClose} wide footer={<ModalActions onCancel={onClose} save="Save transfer" busy={busy} onSave={() => void save()} onSaveAgain={() => void save(true)} />}>
      {saved && <p className="ok" role="status">{saved}</p>}
      <div className="fgrid">
        <Sel label="From godown" value={from} onChange={(e) => setFrom(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
        <Sel label="To godown" value={to} onChange={(e) => setTo(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>
      </div>
      <p style={{ margin: 0 }}><Btn icon="layers" onClick={() => setBrowse(true)}>Choose products</Btn></p>
      {browse && <ItemBrowser qtyOf={(id) => Number(lines.find((x) => x.hit.variantId === id)?.q) || 0} onSet={(i, n) => void setFromBrowser(i, n)} onClose={() => setBrowse(false)} />}
      <Pick key={lines.length} label="Add product" value="" placeholder="Search a product or colour" load={(q, sig) => stock.variants(s.team.id, q, from, sig)} text={(h) => <><span>{h.label}</span><span className="muted">{qty(h.qty)}{h.unit ? ` ${h.unit}` : ""} here</span></>}
        onPick={(h) => setLines((l) => (l.some((x) => x.hit.variantId === h.variantId) ? l : [...l, { hit: h, q: "" }]))} />
      {lines.length > 0 && (
        <Tbl min={360} head={[{ label: "Product" }, { label: `In godown${un}`, right: true }, { label: `Move${un}`, right: true, w: 120 }, { label: "", w: 56 }]}>
          {lines.map((l, i) => (
            <tr key={l.hit.variantId}><td className="b">{l.hit.label}</td><td className="r">{qty(l.hit.qty)}</td>
              <td className="r"><input className="cnt-in" type="number" min={0} step="any" inputMode="decimal" aria-label={`Quantity of ${l.hit.label}`} value={l.q} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, q: e.target.value } : y)))} /></td>
              <td className="act"><button type="button" className="iconbtn" aria-label={`Remove ${l.hit.label}`} onClick={() => setLines((x) => x.filter((_, j) => j !== i))}>×</button></td></tr>
          ))}
        </Tbl>
      )}
      <label className="chk"><input type="checkbox" checked={transit} onChange={(e) => setTransit(e.target.checked)} />Goods are on the way (add to the destination when received)</label>
      <Area label="Note" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
      {error && <p className="err" role="alert">{error}</p>}
    </Modal>
  );
}

export function TransfersView({ openNew }: { openNew?: boolean }) {
  const s = useSession();
  const [godowns, setGodowns] = useState<MasterItem[]>([]);
  const [tab, setTab] = useState<"" | "transit" | "received">(""), [q, setQ] = useState(""), [period, setPeriod] = useState<Period>("month"), [from, setFrom] = useState(""), [to, setTo] = useState("");
  const dq = useDebounced(q, 300);
  const [rows, setRows] = useState<TransferRow[] | null>(null), [error, setError] = useState<string>();
  const [adding, setAdding] = useState(!!openNew);
  useEffect(() => { settings.masters(s.team.id, "godowns").then(setGodowns, () => undefined); }, [s.team.id]);
  const load = useCallback(() => {
    const r = range(period);
    stock.transfers(s.team.id, { status: tab, from, to, fromDate: period === "all" ? "" : r.from, toDate: period === "all" ? "" : r.to, q: dq }).then((x) => { setRows(x); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load transfers."));
  }, [s.team.id, tab, from, to, period, dq]);
  useEffect(load, [load]);
  const create = s.can("stock", "create");
  const gopts = [{ id: "", label: "" }, ...godowns.map((g) => ({ id: g.id, label: g.name }))];
  return (
    <>
      <PageHead title="Transfers" sub="Move stock between godowns and shops" primary={{ label: "New transfer", onClick: () => setAdding(true), hidden: !create }} more={exportItems(() => downloadCsv("transfers.csv", [["Transfer", "Date", "From", "To", "Items", "Qty", "Status"], ...(rows ?? []).map((r) => [r.number, r.date, r.from, r.to, r.items, r.qty, r.status === "transit" ? "On the way" : r.status === "cancelled" ? "Cancelled" : "Received"])]))} />
      <TabsBar items={[{ id: "", label: "All" }, { id: "transit", label: "On the way" }, { id: "received", label: "Received" }]} value={tab} onChange={(v) => setTab(v as typeof tab)} />
      <ListToolbar search={{ value: q, onChange: setQ, placeholder: "Search transfer" }} active={0}
        filters={<>
          <Drop label="Period" value={period} options={PERIODS} onChange={setPeriod} />
          <Drop label="From godown" value={from} options={gopts.map((o) => ({ ...o, label: o.id ? o.label : "From godown" }))} onChange={setFrom} active={!!from} />
          <Drop label="To godown" value={to} options={gopts.map((o) => ({ ...o, label: o.id ? o.label : "To godown" }))} onChange={setTo} active={!!to} />
        </>} />
      {error && <p className="err" role="alert">{error}</p>}
      <Tbl min={760} head={[{ label: "Transfer" }, { label: "Date" }, { label: "From" }, { label: "To" }, { label: "Items", right: true }, { label: "Qty", right: true }, { label: "Status" }, { label: "", w: 56 }]}>
        {!rows ? <SkelRows cols={8} /> : rows.length === 0 ? <tr><td colSpan={8}><Empty icon="swap" add={{ label: "Move stock", onClick: () => setAdding(true), hidden: !!(q || from || to) || !create }}>{q || from || to ? "Nothing matches these filters." : "No transfers here yet."}</Empty></td></tr> : rows.map((r) => (
          <tr key={r.id}><td className="b"><Link href={`/app/transfers/${r.docId}`}>{r.number}</Link></td><td>{dmy(r.date)}</td><td>{r.from}</td><td>{r.to}</td><td className="r">{r.items}</td><td className="r">{qty(r.qty)}</td>
            <td><Chip tone={r.status === "transit" ? "yellow" : r.status === "cancelled" ? "grey" : "green"}>{r.status === "transit" ? "On the way" : r.status === "cancelled" ? "Cancelled" : "Received"}</Chip></td>
            <td className="r">{r.status === "transit" && create ? <Btn kind="secondary" onClick={() => void stock.receiveTransfer(s.team.id, r.docId).then(load, (e) => setError(e instanceof ApiError ? e.message : "Could not receive."))}>Receive</Btn> : null}
              {r.status === "transit" && s.can("stock", "edit") ? <Btn kind="secondary" onClick={() => { if (window.confirm(`Cancel ${r.number}? The stock goes back to ${r.from}.`)) void stock.cancelTransfer(s.team.id, r.docId).then(load, (e) => setError(e instanceof ApiError ? e.message : "Could not cancel.")); }}>Cancel</Btn> : null}
              {r.status === "received" && create ? <Btn kind="secondary" onClick={() => { if (window.confirm(`Send ${r.number} back? A new transfer from ${r.to} to ${r.from} is made with the same items.`)) void stock.reverseTransfer(s.team.id, r.docId).then(load, (e) => setError(e instanceof ApiError ? e.message : "Could not reverse.")); }}>Reverse</Btn> : null}</td></tr>
        ))}
      </Tbl>
      {adding && godowns.length > 0 && <NewTransfer godowns={godowns} onClose={() => setAdding(false)} onDone={() => { setAdding(false); load(); }} onRefresh={() => load()} />}
    </>
  );
}
