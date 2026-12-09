"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { SalesDocItem } from "@dhagabook/shared";
import { sales } from "../../lib/api";
import { Card, Empty, Input, PageHead, Pills, Tbl } from "../../components/ds";
import { fmtDay } from "../../components/sales-bits";
import { useSession } from "../session";

const TABS = [{ id: "to_pack", label: "To pack" }, { id: "ready", label: "Ready to ship" }, { id: "delivered", label: "Delivered" }];

/** Every confirmed order goes through here: scan its barcode to open it, then scan the pieces, bundles or packages being sent. */
export default function Deliveries() {
  const s = useSession(); const r = useRouter();
  const [tab, setTab] = useState("to_pack"), [rows, setRows] = useState<SalesDocItem[] | null>(null);
  const [code, setCode] = useState(""), [msg, setMsg] = useState<string>();
  useEffect(() => { setRows(null); void sales.list(s.team.id, { kind: "order", state: tab }).then((p) => setRows(p.items), () => setRows([])); }, [s.team.id, tab]);
  async function go() {
    const q = code.trim(); if (!q) return;
    setCode(""); setMsg(undefined);
    const p = await sales.list(s.team.id, { kind: "order", q }).catch(() => null);
    const hit = p?.items.find((x) => x.number.toLowerCase() === q.toLowerCase());
    if (!hit) return setMsg(`No sales order has the barcode ${q}.`);
    r.push(`/app/deliveries/${hit.id}`);
  }
  return (
    <>
      <PageHead title="Deliveries" sub="Scan an order to pack it and send it out" crumbs={[{ label: "Sales" }, { label: "Deliveries" }]} />
      <Card title="Scan the order">
        <div className="sl-scan">
          <Input label="Scan order barcode" icon="scan" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } }} placeholder="Scan or type the order number, for example SO-0007" />
          {msg && <p role="status" className="err" style={{ margin: 0 }}>{msg}</p>}
        </div>
      </Card>
      <Pills label="Status" value={tab} onChange={setTab} items={TABS} />
      {rows === null ? <Empty>Loading…</Empty> : rows.length === 0 ? <Card><Empty>No orders here.</Empty></Card> : (
        <Tbl min={560} head={[{ label: "Order" }, { label: "Date" }, { label: "Customer" }, { label: "Qty (m)", right: true }]}>
          {rows.map((d) => <tr key={d.id}><td><Link className="num" href={`/app/deliveries/${d.id}`}>{d.number}</Link></td><td>{fmtDay(d.date)}</td><td>{d.partyName}</td><td className="r">{d.qty.toLocaleString("en-IN")}</td></tr>)}
        </Tbl>)}
    </>
  );
}
