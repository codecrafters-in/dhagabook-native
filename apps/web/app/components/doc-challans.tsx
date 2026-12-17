"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChallanRow, SalesDoc } from "@dhagabook/shared";
import { challans } from "../lib/api";
import { useSession } from "../app/session";
import { fmtDay } from "./sales-bits";

/** The challans already made from this order or invoice. The make button shows only while goods are left to send. */
export function DocChallans({ d }: { d: SalesDoc }) {
  const s = useSession();
  const [rows, setRows] = useState<ChallanRow[] | null>(null);
  useEffect(() => { void challans.forDoc(s.team.id, d.id).then(setRows, () => setRows([])); }, [s.team.id, d.id]);
  if (!rows) return null;
  const left = d.lines.reduce((a, l) => a + l.qty, 0) - rows.reduce((a, c) => a + c.qty, 0);
  const canMake = d.status !== "cancelled" && s.can("sales", "create") && left > 0.0005;
  return (
    <>
      {rows.map((c) => <div className="tr" key={c.id}><span>Delivery challan</span><Link href={`/app/challans/${c.id}`}>{c.number} · {fmtDay(c.date)}</Link></div>)}
      {canMake && <Link className="btn secondary sm" href={`/app/challans/new?doc=${d.id}`}>{rows.length ? "Make challan for the rest" : "Make delivery challan"}</Link>}
    </>
  );
}
