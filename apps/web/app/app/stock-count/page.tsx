"use client";
import { useEffect, useMemo, useState } from "react";
import { roundQty, type CountDetail, type CountLine, type MasterItem } from "@dhagabook/shared";
import { ApiError, settings, stock } from "../../lib/api";
import { Btn, Card, Chip, Empty, Kpi, PageHead, Sel, Tbl, Ico, SkelBlock } from "../../components/ds";
import { Modal, qty } from "../../components/acct-ui";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";

const label = (l: CountLine) => `${l.name}${l.colour ? `, ${l.colour}` : ""} ${l.size}`;

export default function StockCount() {
  const s = useSession();
  const [godowns, setGodowns] = useState<MasterItem[]>([]), [g, setG] = useState("");
  const [cnt, setCnt] = useState<CountDetail | null | undefined>(undefined);
  const [scan, setScan] = useState(""), [error, setError] = useState<string>(), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string>();
  const [draft, setDraft] = useState<Record<string, string>>({}), [review, setReview] = useState(false), [discard, setDiscard] = useState(false);
  useEffect(() => { settings.masters(s.team.id, "godowns").then((r) => { setGodowns(r); setG((x) => x || r[0]?.id || ""); }, () => undefined); }, [s.team.id]);
  useEffect(() => {
    stock.counts(s.team.id).then(async (list) => { const open = list.find((c) => c.status === "open"); setCnt(open ? await stock.count(s.team.id, open.id) : null); }, () => setCnt(null));
  }, [s.team.id]);
  const edit = s.can("stock", "create");
  const lines = cnt?.lines ?? [], un = unitOf(lines) ? ` (${unitOf(lines)})` : "";
  const stat = useMemo(() => {
    const done = lines.filter((l) => l.counted !== null);
    return { done: done.length, total: lines.length, diff: done.filter((l) => l.counted !== l.system).length };
  }, [lines]);
  const cats = useMemo(() => {
    const m = new Map<string, { done: number; total: number }>();
    for (const l of lines) { const c = m.get(l.category) ?? { done: 0, total: 0 }; c.total++; if (l.counted !== null) c.done++; m.set(l.category, c); }
    return [...m.entries()];
  }, [lines]);
  const shown = lines.filter((l) => { const t = scan.trim().toLowerCase(); return !t || `${label(l)} ${l.sku} ${l.rolls.join(" ")}`.toLowerCase().includes(t); });

  async function start() { setBusy(true); setError(undefined); setMsg(undefined); try { setCnt(await stock.startCount(s.team.id, g)); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not start."); } setBusy(false); }
  async function put(l: CountLine, v: number | null) {
    setError(undefined);
    try { setCnt(await stock.countLine(s.team.id, cnt!.id, l.variantId, v)); setDraft((d) => { const n = { ...d }; delete n[l.variantId]; return n; }); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not save."); }
  }
  async function apply() {
    setBusy(true); setError(undefined);
    try { await stock.postCount(s.team.id, cnt!.id); setMsg(`Applied ${stat.diff} difference${stat.diff === 1 ? "" : "s"} to the stock.`); setCnt(null); setReview(false); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not apply."); }
    setBusy(false);
  }
  async function doDiscard() {
    setBusy(true); setError(undefined);
    try { await stock.discardCount(s.team.id, cnt!.id); setMsg("Count discarded. The stock was not changed."); setCnt(null); setDiscard(false); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not discard."); }
    setBusy(false);
  }
  async function refresh() {
    setBusy(true); setError(undefined);
    try { setCnt(await stock.refreshCount(s.team.id, cnt!.id)); setMsg("Items that gained stock since the count started were added."); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not refresh."); }
    setBusy(false);
  }
  /** A roll number counts the roll's whole length once; an item code counts one piece. Never one unit against metres. */
  async function scanCode(code: string) {
    setError(undefined); setMsg(undefined);
    try { const r = await stock.scanCount(s.team.id, cnt!.id, code); setCnt(r.detail); setMsg(r.message); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not count that."); }
  }
  const diffOf = (l: CountLine) => (l.counted === null ? null : roundQty(l.counted - l.system));

  return (
    <>
      <PageHead title="Stock count" sub="Count in the godown with a phone or a scanner">
        {cnt && edit && <Btn kind="secondary" onClick={() => setMsg("Saved. Every entry is kept as you type, so you can come back later.")}>Save for later</Btn>}
        {cnt && edit && <Btn kind="secondary" onClick={() => void refresh()}>Add new stock</Btn>}
        {cnt && edit && <Btn kind="secondary" onClick={() => setDiscard(true)}>Discard count</Btn>}
        {cnt && edit && <Btn icon="check" busy={busy} disabled={stat.done === 0} onClick={() => setReview(true)}>Review {stat.diff} difference{stat.diff === 1 ? "" : "s"}</Btn>}
      </PageHead>
      {msg && <p className="ok" role="status">{msg}</p>}
      {error && <p className="err" role="alert">{error}</p>}
      {cnt === undefined ? <SkelBlock /> : !cnt ? (
        <Card title="Start a count" sub="Pick the godown. The system stock is frozen as the starting point.">
          {edit ? <div className="flex"><Sel label="Godown" value={g} onChange={(e) => setG(e.target.value)}>{godowns.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Sel><Btn busy={busy} disabled={!g} onClick={start}>Start count</Btn></div> : <Empty>You can view counts but not start one.</Empty>}
        </Card>
      ) : (
        <>
          <div className="kpis">
            <Kpi tone="blue" label="Counted" value={`${stat.done} of ${stat.total}`} note="rolls and lots" />
            <Kpi tone="green" label="Match" value={stat.done - stat.diff} note="same as system" />
            <Kpi tone="orange" label="Differences" value={stat.diff} note="need your OK" />
          </div>
          <div className="grid2">
            <Card title="Scan or type" sub={`${cnt.number} in ${cnt.godown}`}>
              <div className="flex">
                <label className="searchbox"><Ico n="scan" size={18} /><input aria-label="Scan or type" placeholder="Scan or type a roll number or item" value={scan} onChange={(e) => setScan(e.target.value)}
                  onKeyDown={(e) => { if (e.key === "Enter" && scan.trim() && edit) { e.preventDefault(); void scanCode(scan.trim()); setScan(""); } }} /></label>
                <Btn kind="secondary" icon="phone" onClick={() => document.querySelector<HTMLInputElement>("input[aria-label='Scan or type']")?.focus()}>Open scanner on phone</Btn>
              </div>
              <Tbl min={640} head={[{ label: "Item" }, { label: "Roll or lot" }, { label: `System${un}`, right: true }, { label: `Counted${un}`, right: true }, { label: "Difference", right: true }]}>
                {shown.length === 0 ? <tr><td colSpan={5}><Empty>{lines.length ? "Nothing matches." : "No stock in this godown to count."}</Empty></td></tr> : shown.map((l) => {
                  const d = diffOf(l);
                  return (
                    <tr key={l.variantId}><td className="b">{label(l)}</td><td>{l.rolls.length ? l.rolls.join(", ") : "Lot"}</td><td className="r">{qty(l.system)}</td>
                      <td className="r"><input className="cnt-in" type="number" min={0} step="any" inputMode="decimal" aria-label={`Counted for ${label(l)}`} disabled={!edit} value={draft[l.variantId] ?? (l.counted ?? "")}
                        onChange={(e) => setDraft((x) => ({ ...x, [l.variantId]: e.target.value }))} onBlur={(e) => { if (draft[l.variantId] !== undefined) void put(l, e.target.value === "" ? null : Math.max(0, Math.round(Number(e.target.value) * 1000) / 1000)); }} /></td>
                      <td className={`r ${d ? (d > 0 ? "cnt-diff-up" : "cnt-diff-dn") : ""}`}>{d === null ? "" : d === 0 ? "0" : `${d > 0 ? "+" : ""}${qty(d)}${l.unit ? ` ${l.unit}` : ""}`}</td></tr>
                  );
                })}
              </Tbl>
            </Card>
            <Card title="Where to count next">
              {cats.length === 0 ? <Empty>Nothing to count.</Empty> : cats.map(([c, v]) => <div key={c} className="cnt-row"><span>{c}</span><Chip tone={v.done === v.total ? "green" : "grey"}>{v.done === v.total ? "Done" : "To do"}</Chip></div>)}
            </Card>
          </div>
        </>
      )}
      {cnt && review && (
        <Modal title="Review before applying" wide onClose={() => setReview(false)} footer={<><Btn kind="secondary" onClick={() => setReview(false)}>Back to counting</Btn><Btn icon="check" busy={busy} disabled={stat.diff === 0} onClick={apply}>Confirm and change the stock</Btn></>}>
          <p className="sub" style={{ margin: 0 }}>These items will be changed in {cnt.godown}. Items you did not count are left as they are.</p>
          <Tbl min={520} head={[{ label: "Item" }, { label: "System", right: true }, { label: "Counted", right: true }, { label: "Difference", right: true }]}>
            {lines.filter((l) => l.counted !== null && l.counted !== l.system).length === 0 ? <tr><td colSpan={4}><Empty>Nothing differs. Nothing will change.</Empty></td></tr> : lines.filter((l) => l.counted !== null && l.counted !== l.system).map((l) => { const d = l.counted! - l.system; return (
              <tr key={l.variantId}><td className="b">{label(l)}</td><td className="r">{qty(l.system)}</td><td className="r">{qty(l.counted!)}</td><td className={`r ${d > 0 ? "cnt-diff-up" : "cnt-diff-dn"}`}>{d > 0 ? "+" : ""}{qty(d)}{l.unit ? ` ${l.unit}` : ""}</td></tr>); })}
          </Tbl>
        </Modal>
      )}
      {cnt && discard && (
        <Modal title="Discard this count?" onClose={() => setDiscard(false)} footer={<><Btn kind="secondary" onClick={() => setDiscard(false)}>Keep counting</Btn><Btn busy={busy} onClick={doDiscard}>Discard count</Btn></>}>
          <p style={{ margin: 0 }}>{cnt.number} will be closed without changing any stock. You can start a new count after this.</p>
        </Modal>
      )}
    </>
  );
}
