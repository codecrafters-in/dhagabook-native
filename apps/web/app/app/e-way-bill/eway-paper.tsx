"use client";
import type { Company, EWayBillRow, EWayPartABill } from "@dhagabook/shared";
import { GST_STATES } from "@dhagabook/shared";

const n2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addr = (...p: (string | number)[]) => p.filter((x) => x !== "" && x !== 0).join(", ");
const state = (c: number) => (c ? ` (${GST_STATES[String(c).padStart(2, "0")] ?? c})` : "");
const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const box: React.CSSProperties = { border: "1px solid #888", minHeight: 26, padding: "4px 8px", fontSize: 13 };
const Field = ({ k, v }: { k: string; v: string }) => <div style={{ flex: "1 1 160px" }}><span className="muted" style={{ fontSize: 11 }}>{k}</span><div style={box}>{v}</div></div>;

/** Delivery challan and e-way bill sheet: goods move with this paper; the bill number is filled in once made on the portal. */
export function EwayPaper({ b, row, co }: { b: EWayPartABill; row: EWayBillRow; co: Company | null }) {
  const rate = (i: EWayPartABill["itemList"][number]) => i.cgstRate + i.sgstRate + i.igstRate;
  return (
    <div className="sl-inv">
      <div className="top">
        <div className="col2"><strong>{b.fromTrdName}</strong><span>{addr(b.fromAddr1, b.fromAddr2, b.fromPlace, b.fromPincode)}</span><span>{[`GSTIN ${b.fromGstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join(" · ")}</span></div>
        <div className="col2 r"><strong>Delivery challan / e-way bill details</strong><span>Challan no. {b.docNo}</span><span>Date {b.docDate}</span></div>
      </div>
      <div className="two2">
        <div className="col2"><span className="k">FROM (DISPATCH)</span><strong>{b.fromTrdName}</strong><span>{addr(b.fromAddr1, b.fromAddr2, b.fromPlace, b.fromPincode)}{state(b.fromStateCode)}</span><span>GSTIN {b.fromGstin}</span></div>
        <div className="col2"><span className="k">TO (DELIVER)</span><strong>{b.toTrdName}</strong><span>{addr(b.toAddr1, b.toAddr2, b.toPlace, b.toPincode)}{state(b.toStateCode)}</span><span>GSTIN {b.toGstin}</span></div>
      </div>
      <div className="tw" tabIndex={0}>
        <table className="tb" style={{ minWidth: 560 }}>
          <thead><tr><th>Item</th><th>HSN</th><th className="r">Qty</th><th>Unit</th><th className="r">Rate</th><th className="r">Taxable</th><th className="r">GST %</th><th className="r">Tax</th></tr></thead>
          <tbody>{b.itemList.map((i, k) => (
            <tr key={k}><td>{i.productName}{i.productDesc ? ` · ${i.productDesc}` : ""}</td><td>{i.hsnCode || ""}</td><td className="r">{i.quantity}</td><td>{i.qtyUnit}</td><td className="r">{n2(i.quantity ? i.taxableAmount / i.quantity : 0)}</td><td className="r">{n2(i.taxableAmount)}</td><td className="r">{rate(i)}</td><td className="r">{n2(i.taxableAmount * rate(i) / 100)}</td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="top" style={{ alignItems: "flex-end" }}>
        <div className="col2"><span>Goods moved by {row.mode}{b.transDistance !== "0" ? `, about ${b.transDistance} km` : ""}</span></div>
        <div className="sl-tot">
          <div className="tr"><span>Taxable value</span><span>{n2(b.totalValue)}</span></div>
          {b.igstValue > 0 ? <div className="tr"><span>IGST</span><span>{n2(b.igstValue)}</span></div> : <><div className="tr"><span>CGST</span><span>{n2(b.cgstValue)}</span></div><div className="tr"><span>SGST</span><span>{n2(b.sgstValue)}</span></div></>}
          <div className="grand"><strong>Invoice value</strong><strong data-testid="total">₹{n2(b.totInvValue)}</strong></div>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <Field k="E-way bill number" v={row.billNo} /><Field k="Valid till" v={day(row.validTill)} />
        <Field k="Vehicle number" v={row.vehicleNo} /><Field k="Transporter" v={row.transporter ? `${row.transporter}${b.transporterId ? ` · ${b.transporterId}` : ""}` : ""} />
        <Field k="Distance (km)" v={row.distanceKm ? String(row.distanceKm) : ""} />
      </div>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, marginTop: 36, fontSize: 13 }}>
        {["Prepared by", "Driver", "Receiver"].map((x) => <span key={x} style={{ flex: 1, borderTop: "1px solid #444", paddingTop: 4, textAlign: "center" }}>{x}</span>)}
      </div>
    </div>
  );
}
