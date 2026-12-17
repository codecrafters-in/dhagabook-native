"use client";
import type { Company, PartyDetail, PurchaseOrder } from "@dhagabook/shared";
import { fmtDay, rupee } from "./bits";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";

const n2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** The purchase order as it is printed or sent to the vendor. Also the document shown on the order page. */
export function PoPaper({ po, co, vendor }: { po: PurchaseOrder; co: Company | null; vendor: PartyDetail | null }) {
  const team = useSession().team.name;
  const vState = vendor?.stateCode ?? (vendor?.gstin ? vendor.gstin.slice(0, 2) : null), cState = co?.gstin ? co.gstin.slice(0, 2) : null;
  const inter = !!vState && !!cState && vState !== cState;
  const rates = [...new Set(po.lines.map((l) => l.taxPct))];
  return (
    <div className="sl-inv">
      <div className="top">
        <div className="col2"><strong>{co?.legalName || team}</strong><span>{[co?.address, co?.city, co?.state, co?.pincode].filter(Boolean).join(", ")}</span><span>{[co?.gstin && `GSTIN ${co.gstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join(" · ")}</span></div>
        <div className="col2 r"><strong>PURCHASE ORDER</strong><span>{po.number} · {fmtDay(po.date)}</span>{po.expectedDate && <span>Expected {fmtDay(po.expectedDate)}</span>}</div>
      </div>
      <div className="two2">
        <div className="col2"><span className="k">VENDOR</span><strong>{po.partyName}</strong><span>{[vendor?.address, vendor?.city].filter(Boolean).join(", ")}</span>{vendor?.gstin && <span>GSTIN {vendor.gstin}</span>}{vendor?.phone && <span>Phone {vendor.phone}</span>}</div>
        <div className="col2"><span className="k">DELIVER TO</span><strong>{co?.legalName || team}</strong><span>{[co?.address, co?.city, co?.pincode].filter(Boolean).join(", ")}</span></div>
      </div>
      <div className="tw" tabIndex={0}>
        <table className="tb" style={{ minWidth: 600 }}>
          <thead><tr><th>Item</th><th>HSN</th><th className="r">Ordered{unitOf(po.lines) ? ` (${unitOf(po.lines)})` : ""}</th><th className="r">Received{unitOf(po.lines) ? ` (${unitOf(po.lines)})` : ""}</th><th className="r">Rate</th><th className="r">Amount</th><th className="r">GST</th></tr></thead>
          <tbody>{po.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td>{l.hsn}</td><td className="r">{l.qty}</td><td className="r">{l.receivedQty}</td><td className="r">{n2(l.rate)}</td><td className="r">{n2(l.taxable)}</td><td className="r">{l.taxPct}%</td></tr>)}</tbody>
        </table>
      </div>
      <div className="top" style={{ alignItems: "flex-end" }}>
        <div className="col2">{po.note && <><strong>Note</strong><span>{po.note}</span></>}</div>
        <div className="sl-tot">
          <div className="tr"><span>Taxable value</span><span>{n2(po.subtotal)}</span></div>
          {inter
            ? <div className="tr"><span>IGST{rates.length === 1 ? ` ${rates[0]}%` : ""}</span><span>{n2(po.tax)}</span></div>
            : <><div className="tr"><span>CGST{rates.length === 1 ? ` ${(rates[0] ?? 0) / 2}%` : ""}</span><span>{n2(po.tax / 2)}</span></div><div className="tr"><span>SGST{rates.length === 1 ? ` ${(rates[0] ?? 0) / 2}%` : ""}</span><span>{n2(po.tax - po.tax / 2)}</span></div></>}
          <div className="grand"><strong>Total</strong><strong data-testid="total">{rupee(po.total)}</strong></div>
        </div>
      </div>
      {po.status === "cancelled" && <p className="muted" style={{ margin: 0 }}>Cancelled: {po.cancelReason}</p>}
      <div className="top"><span /><span style={{ fontSize: 13, textAlign: "end" }}>For {co?.legalName || "your company"}<br /><br />Authorised signatory</span></div>
    </div>
  );
}
