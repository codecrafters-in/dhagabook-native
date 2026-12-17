"use client";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { Card, Empty, Input, PageHead, Tbl, ListSkel } from "../../components/ds";
import { useSession } from "../session";

interface Row { id: string; action: string; entity: string; detail: string; at: string; who: string | null }
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** Who did what and when: every change made in the app, newest first. */
export function Activity() {
  const s = useSession();
  const [rows, setRows] = useState<Row[] | null>(null), [who, setWho] = useState(""), [q, setQ] = useState(""), [from, setFrom] = useState(""), [to, setTo] = useState("");
  useEffect(() => {
    const p = new URLSearchParams({ limit: "300" });
    if (who.trim()) p.set("who", who.trim()); if (q.trim()) p.set("q", q.trim()); if (from) p.set("from", from); if (to) p.set("to", to);
    const t = setTimeout(() => { api<Row[]>(`/teams/${s.team.id}/audit?${p}`, { auth: true }).then(setRows, () => setRows([])); }, 250);
    return () => clearTimeout(t);
  }, [s.team.id, who, q, from, to]);
  return (
    <>
      <PageHead title="Activity log" sub="Who changed what, and when" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
          <Input label="Person (email)" value={who} onChange={(e) => setWho(e.target.value)} />
          <Input label="Search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="invoice, payment, product" />
          <Input label="From" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          <Input label="To" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        {rows === null ? <ListSkel cols={[16,16,44,20]} /> : rows.length === 0 ? <Empty>Nothing logged for these filters.</Empty> : (
          <Tbl head={[{ label: "When" }, { label: "Who" }, { label: "What" }, { label: "Where" }]} min={640}>
            {rows.map((r) => <tr key={r.id}><td>{when(r.at)}</td><td>{r.who ?? "-"}</td><td>{r.action}</td><td>{r.entity}{r.detail ? <small className="sub" style={{ display: "block" }}>{r.detail}</small> : null}</td></tr>)}
          </Tbl>)}
      </Card>
    </>
  );
}
