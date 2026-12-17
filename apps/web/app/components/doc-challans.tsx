"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChallanCover, SalesDoc } from "@dhagabook/shared";
import { challans } from "../lib/api";
import { useSession } from "../app/session";
import { fmtDay } from "./sales-bits";

/** The challans already made for these goods, from this document or the order or invoice it belongs with. The make button shows only while goods are left to send. */
export function DocChallans({ d }: { d: SalesDoc }) {
  const s = useSession();
  const [c, setC] = useState<ChallanCover | "failed" | null>(null);
  useEffect(() => { void challans.forDoc(s.team.id, d.id).then(setC, () => setC("failed")); }, [s.team.id, d.id]);
  if (!c) return null;
  const rows = c === "failed" ? [] : c.rows;
  const left = c === "failed" || Object.values(c.left).some((n) => n > 0);
  const canMake = d.status !== "cancelled" && s.can("sales", "create") && left;
  return (
    <>
      {rows.map((x) => <div className="tr" key={x.id}><span>Delivery challan</span><Link href={`/app/challans/${x.id}`}>{x.number} · {fmtDay(x.date)}</Link></div>)}
      {canMake && <Link className="btn secondary sm" href={`/app/challans/new?doc=${d.id}`}>{rows.length ? "Make challan for the rest" : "Make delivery challan"}</Link>}
    </>
  );
}
