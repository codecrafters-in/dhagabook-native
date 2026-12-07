"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { sales } from "../../../../lib/api";
import { inr } from "../../../../lib/money";
import { Button } from "../../../../components/ui";
import { useSession } from "../../../session";

/** Print view: the GST invoice and, for a split sale, its CH bill on the next page. The browser's Print saves it as PDF. */
export default function Print() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [docs, setDocs] = useState<SalesDoc[] | null>(null);
  useEffect(() => {
    void (async () => {
      const d = await sales.get(s.team.id, id);
      const pair = d.pairId && s.team.ch ? await sales.get(s.team.id, d.pairId).catch(() => null) : null;
      setDocs(pair ? (d.book === "gst" ? [d, pair] : [pair, d]) : [d]);
    })();
  }, [s.team.id, s.team.ch, id]);
  if (!docs) return <p aria-busy="true">Loading…</p>;
  return (
    <div className="print-root">
      <p className="no-print"><Button onClick={() => window.print()}>Print / save as PDF</Button></p>
      {docs.map((d) => (
        <section key={d.id} className="print-page card">
          <h1 style={{ marginTop: 0 }}>{d.kind === "credit_note" ? "Credit note" : d.book === "gst" ? "Tax invoice" : "Bill"} {d.number}</h1>
          <p>{d.partyName} · {d.date}</p>
          <table className="tbl"><thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Rate</th><th className="num">Tax %</th><th className="num">Amount</th></tr></thead><tbody>
            {d.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num">{l.qty}</td><td className="num">{inr(l.rate)}</td><td className="num">{l.taxPct}</td><td className="num">{inr(l.taxable)}</td></tr>)}
          </tbody></table>
          <p className="num">Subtotal {inr(d.subtotal)}{d.cgst > 0 && <> · CGST {inr(d.cgst)} · SGST {inr(d.sgst)}</>}{d.igst > 0 && <> · IGST {inr(d.igst)}</>}{d.roundOff !== 0 && <> · Round off {inr(d.roundOff)}</>}</p>
          <p className="num" style={{ fontSize: 20 }}><strong>Total {inr(d.total)}</strong></p>
        </section>
      ))}
    </div>
  );
}
