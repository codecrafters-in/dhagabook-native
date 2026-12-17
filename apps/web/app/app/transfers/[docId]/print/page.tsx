"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { TransferDetail } from "@dhagabook/shared";
import { Btn, SkelBlock } from "../../../../components/ds";
import { dmy, qty } from "../../../../components/acct-ui";
import { stock } from "../../../../lib/api";
import { useSession } from "../../../session";

/** Stock transfer challan: what is going to the other godown, to be signed by the driver and on arrival. */
function Challan() {
  const { docId } = useParams<{ docId: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const s = useSession();
  const [t, setT] = useState<TransferDetail | null>(null), [error, setError] = useState<string>();
  useEffect(() => { void stock.transferDetail(s.team.id, docId).then(setT, () => setError("Transfer not found.")); }, [s.team.id, docId]);
  useEffect(() => { if (t && auto) { const x = setTimeout(() => window.print(), 400); return () => clearTimeout(x); } }, [t, auto]);
  if (error) return <p className="err" role="alert">{error}</p>;
  if (!t) return <SkelBlock />;
  return (
    <div className="print-root">
      <p className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Btn onClick={() => window.print()} icon="print">Print</Btn></p>
      <div className="print-page">
        <div className="sl-inv">
          <div className="top">
            <div className="col2"><strong>{s.team.name}</strong><span>Stock transfer challan</span></div>
            <div className="col2 r"><strong>{t.number}</strong><span>{dmy(t.date)}</span>{t.status === "cancelled" && <strong>CANCELLED</strong>}</div>
          </div>
          <div className="two2">
            <div className="col2"><span className="k">FROM</span><strong>{t.from}</strong></div>
            <div className="col2"><span className="k">TO</span><strong>{t.to}</strong></div>
          </div>
          <div className="tw">
            <table className="tb" style={{ minWidth: 420 }}>
              <thead><tr><th>Item</th><th className="r">Qty sent</th><th className="r">Arrived</th></tr></thead>
              <tbody>{t.lines.map((l) => <tr key={l.variantId}><td>{l.label}</td><td className="r">{qty(l.sent)}</td><td className="r">{qty(l.received)}</td></tr>)}</tbody>
            </table>
          </div>
          <div className="top" style={{ marginTop: 56 }}>
            <div className="col2"><span>______________________</span><span>Sent by (signature)</span></div>
            <div className="col2 r"><span>______________________</span><span>Received by (signature, date)</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Challan /></Suspense>; }
