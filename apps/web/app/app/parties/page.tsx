"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { PARTY_KINDS, type PartyListItem } from "@dhagabook/shared";
import { ApiError, parties } from "../../lib/api";
import { useDebounced } from "../../components/use-debounced";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

const LABEL: Record<string, string> = { customer: "Customers", vendor: "Vendors", agent: "Agents", transporter: "Transporters" };

export default function Parties() {
  const s = useSession();
  const [kind, setKind] = useState(""), [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [items, setItems] = useState<PartyListItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string>();
  const ac = useRef<AbortController | null>(null);
  const run = useCallback(async (cursor?: string) => {
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    try {
      const p = await parties.list(s.team.id, { q: dq, kind, cursor }, c.signal);
      setItems((cur) => (cursor && cur ? [...cur, ...p.items] : p.items)); setNext(p.nextCursor); setError(undefined);
    } catch (e) { if (!c.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load parties."); }
  }, [s.team.id, dq, kind]);
  useEffect(() => { setItems(null); void run(); return () => ac.current?.abort(); }, [run]);

  return (
    <>
      <div className="page-h"><h1>Parties</h1>
        <span className="inline">{s.can("reports", "view") && <Link className="btn ghost sm" href="/app/ageing">Ageing</Link>}{s.can("payments", "view") && <Link className="btn ghost sm" href="/app/accounts">Cash &amp; bank</Link>}{s.can("parties", "create") && <><Link className="btn ghost sm" href="/app/parties/import">Import</Link><Link className="btn sm" href="/app/parties/new">New party</Link></>}</span>
      </div>
      <div className="seg" role="group" aria-label="Type">
        {["", ...PARTY_KINDS].map((k) => <button key={k} type="button" className="chip" aria-pressed={kind === k} onClick={() => setKind(k)}>{k ? LABEL[k] : "All"}</button>)}
      </div>
      <input type="search" aria-label="Search parties" placeholder="Search name, phone or GSTIN" value={q} onChange={(e) => setQ(e.target.value)} style={{ width: "100%", minHeight: 44, padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10, marginBottom: 16 }} />
      <ErrorText>{error}</ErrorText>
      {!items ? <div className="card" aria-busy="true"><Skeleton h={160} /></div> : items.length === 0 ? <div className="card"><p style={{ margin: 0 }}>No parties found.</p></div> : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Name</th><th>Type</th><th>Phone</th><th>City</th><th>GSTIN</th></tr></thead><tbody>
          {items.map((p) => <tr key={p.id} className={p.archived ? "arch" : undefined}><td><Link href={`/app/parties/${p.id}`}>{p.name}</Link></td><td>{p.kinds.join(", ")}</td><td>{p.phone}</td><td>{p.city}</td><td>{p.gstin}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" onClick={() => void run(next)}>Load more</Button></p>}
    </>
  );
}
