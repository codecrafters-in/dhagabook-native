"use client";
import { useEffect, useMemo, useState } from "react";
import type { CountDetail, CountLine, MasterItem } from "@dhagabook/shared";
import { ApiError, settings, stock } from "../../lib/api";
import { Btn, Card, Chip, Empty, Kpi, PageHead, Sel, Tbl, Ico, SkelBlock } from "../../components/ds";
import { qty } from "../../components/acct-ui";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";

const label = (l: CountLine) => `${l.name}${l.colour ? `, ${l.colour}` : ""} ${l.size}`;

export default function StockCount() {
  const s = useSession();
  const [godowns, setGodowns] = useState<MasterItem[]>([]), [g, setG] = useState("");
  const [cnt, setCnt] = useState<CountDetail | null | undefined>(undefined);
  const [scan, setScan] = useState(""), [error, setError] = useState<string>(), [busy, setBusy] = useState(false), [msg, setMsg] = useState<string>();
  const [draft, setDraft] = useState<Record<string, string>>({});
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
    try { await stock.postCount(s.team.id, cnt!.id); setMsg(`Applied ${stat.diff} difference${stat.diff === 1 ? "" : "s"} to the stock.`); setCnt(null); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not apply."); }
    setBusy(false);
  }
  const diffOf = (l: CountLine) => (l.counted === null ? null : l.counted - l.system);

  return (
    <>
      <PageHead title="Stock count" sub="Count in the godown with a phone or a scanner">
        {cnt && edit && <Btn kind="secondary" onClick={() => setMsg("Saved. Every entry is kept as you type, so you can come back later.")}>Save for later</Btn>}
        {cnt && edit && <Btn icon="check" busy={busy} disabled={stat.diff === 0 && stat.done === 0} onClick={apply}>Apply {stat.diff} difference{stat.diff === 1 ? "" : "s"}</Btn>}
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
                  onKeyDown={(e) => { if (e.key === "Enter" && shown.length === 1 && edit) { e.preventDefault(); const l = shown[0]!; void put(l, (l.counted ?? 0) + 1); setScan(""); } }} /></label>
                <Btn kind="secondary" icon="phone" onClick={() => document.querySelector<HTMLInputElement>("input[aria-label='Scan or type']")?.focus()}>Open scanner on phone</Btn>
              </div>
              <Tbl min={640} head={[{ label: "Item" }, { label: "Roll or lot" }, { label: `System${un}`, right: true }, { label: `Counted${un}`, right: true }, { label: "Difference", right: true }]}>
                {shown.length === 0 ? <tr><td colSpan={5}><Empty>{lines.length ? "Nothing matches." : "No stock in this godown to count."}</Empty></td></tr> : shown.map((l) => {
                  const d = diffOf(l);
                  return (
                    <tr key={l.variantId}><td className="b">{label(l)}</td><td>{l.rolls.length ? l.rolls.join(", ") : "Lot"}</td><td className="r">{qty(l.system)}</td>
                      <td className="r"><input className="cnt-in" type="number" min={0} aria-label={`Counted for ${label(l)}`} disabled={!edit} value={draft[l.variantId] ?? (l.counted ?? "")}
                        onChange={(e) => setDraft((x) => ({ ...x, [l.variantId]: e.target.value }))} onBlur={(e) => { if (draft[l.variantId] !== undefined) void put(l, e.target.value === "" ? null : Math.max(0, Math.floor(Number(e.target.value)))); }} /></td>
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
    </>
  );
}
