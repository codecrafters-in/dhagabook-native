"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { StockDoc, StockDocItem } from "@dhagabook/shared";
import { ApiError, stock } from "../../../lib/api";
import { Button, ErrorText, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

const KIND: Record<string, string> = { adjust: "Adjust", transfer: "Transfer", count: "Count", make: "Make bundles", open: "Open bundles" };

export default function History() {
  const s = useSession();
  const [items, setItems] = useState<StockDocItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [open, setOpen] = useState<StockDoc | null>(null);
  const [error, setError] = useState<string>();
  const load = (cursor?: string) => stock.docs(s.team.id, cursor).then((p) => { setItems((c) => (cursor && c ? [...c, ...p.items] : p.items)); setNext(p.nextCursor); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load."));
  useEffect(() => { void load(); }, [s.team.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/stock">Stock</Link></p><h1>Stock history</h1></div></div>
      <ErrorText>{error}</ErrorText>
      {!items ? <div className="card" aria-busy="true"><Skeleton h={120} /></div> : items.length === 0 ? <div className="card"><p style={{ margin: 0 }}>Nothing yet.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>When</th><th>Type</th><th>Lines</th><th>Note</th><th /></tr></thead><tbody>
          {items.map((d) => <tr key={d.id}><td>{d.createdAt.replace("T", " ").slice(0, 16)}</td><td>{KIND[d.kind]}</td><td>{d.lines}</td><td>{d.note}</td><td><Button variant="ghost" size="sm" onClick={async () => setOpen(await stock.doc(s.team.id, d.id))}>View</Button></td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void load(next)}>Load more</Button></p>}
      {open && (
        <section className="card" style={{ marginTop: 16 }} aria-label="Document lines">
          <h2 style={{ marginTop: 0 }}>{KIND[open.kind]} · {open.createdAt.replace("T", " ").slice(0, 16)}</h2>
          <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Item</th><th className="num">Book</th><th className="num">Change</th></tr></thead><tbody>
            {open.moves.map((m) => <tr key={m.id}><td>{m.label}</td><td className="num">{m.expected ?? ""}</td><td className="num">{m.qty > 0 ? `+${m.qty}` : m.qty}</td></tr>)}
          </tbody></table></div>
          <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>Close</Button>
        </section>
      )}
    </>
  );
}
