"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { StockLevelRow, StockSummaryRow } from "@dhagabook/shared";
import { ApiError, stock } from "../../lib/api";
import { useDebounced } from "../../components/use-debounced";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

export default function Stock() {
  const s = useSession();
  const [sum, setSum] = useState<StockSummaryRow[] | null>(null);
  const [godown, setGodown] = useState(""), [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [rows, setRows] = useState<StockLevelRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const ac = useRef<AbortController | null>(null);
  useEffect(() => { stock.summary(s.team.id).then(setSum, () => setSum([])); }, [s.team.id]);
  const run = useCallback(async (cursor?: string) => {
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    try {
      const p = await stock.levels(s.team.id, { godownId: godown, q: dq, cursor }, c.signal);
      setRows((cur) => (cursor && cur ? [...cur, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load stock."); }
  }, [s.team.id, godown, dq]);
  useEffect(() => { setRows(null); void run(); return () => ac.current?.abort(); }, [run]);
  const name = (id: string) => sum?.find((g) => g.godownId === id)?.godown ?? "";
  const make = s.can("stock", "create");
  return (
    <>
      <div className="page-h"><h1>Stock</h1>
        <span className="inline">
          <Link className="btn ghost sm" href="/app/stock/history">History</Link><Link className="btn ghost sm" href="/app/bundles">Bundles</Link>
          {make && <><Link className="btn ghost sm" href="/app/stock/new/count">Count</Link><Link className="btn ghost sm" href="/app/stock/new/transfer">Transfer</Link><Link className="btn sm" href="/app/stock/new/adjust">Adjust</Link></>}
        </span>
      </div>
      <div className="grid c3" style={{ marginBottom: 16 }}>
        {!sum ? <div className="card" aria-busy="true"><Skeleton h={50} /></div> : sum.map((g) => (
          <button key={g.godownId} type="button" className="card" aria-pressed={godown === g.godownId} onClick={() => setGodown(godown === g.godownId ? "" : g.godownId)} style={{ textAlign: "start", font: "inherit", cursor: "pointer", borderColor: godown === g.godownId ? "var(--color-primary)" : undefined }}>
            <strong>{g.godown}</strong><br /><span style={{ fontSize: 24, fontWeight: 600 }}>{g.pieces}</span> <span className="muted">pieces · {g.variants} variants{g.bundles ? ` · ${g.bundles} bundles` : ""}</span>
          </button>
        ))}
      </div>
      <input type="search" aria-label="Search stock" placeholder="Search SKU, design or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", minHeight: 44, padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10, marginBottom: 16 }} />
      <ErrorText>{error}</ErrorText>
      {!rows ? <div className="card" aria-busy="true"><Skeleton h={160} /></div> : rows.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No stock yet. Use Adjust to add your opening stock.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>SKU</th><th>Design</th><th>Size</th><th>Colour</th><th>Godown</th><th className="num">Qty</th></tr></thead><tbody>
          {rows.map((r) => <tr key={`${r.variantId}-${r.godownId}`}><td>{r.sku}</td><td>{r.designNo} {r.name}</td><td>{r.size}</td><td>{r.colour}</td><td>{name(r.godownId)}</td><td className="num" style={r.qty < 0 ? { color: "#A8324A" } : undefined}>{r.qty}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void run(next)}>Load more</Button></p>}
    </>
  );
}
