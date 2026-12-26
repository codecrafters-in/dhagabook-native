"use client";
import type { Company, PartyDetail, PurchaseOrder } from "@dhagabook/shared";
import { fmtDay, rupee } from "./bits";
import { useSession } from "../session";
import { unitOf } from "../../lib/catalog";

const n2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ONES = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const below100 = (n: number) => (n < 20 ? ONES[n]! : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ""}`);
const below1000 = (n: number) => (n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred${n % 100 ? ` ${below100(n % 100)}` : ""}` : below100(n));
/** 1,23,456 style (lakh, crore) amount in words: "Rupees One Lakh Twenty Three Thousand ... and Fifty Paise Only". */
function inWords(total: number): string {
  const rupees = Math.floor(total + 1e-9), paise = Math.round((total - rupees) * 100);
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7), lakh = Math.floor((rupees % 1e7) / 1e5), thou = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1e3;
  if (crore) parts.push(`${below1000(crore)} Crore`);
  if (lakh) parts.push(`${below100(lakh)} Lakh`);
  if (thou) parts.push(`${below100(thou)} Thousand`);
  if (rest) parts.push(below1000(rest));
  const r = parts.join(" ") || "Zero";
  return `Rupees ${r}${paise ? ` and ${below100(paise)} Paise` : ""} Only`;
}

/** The purchase order as it is printed or sent to the vendor. Also the document shown on the order page. */
export function PoPaper({ po, co, vendor }: { po: PurchaseOrder; co: Company | null; vendor: PartyDetail | null }) {
  const team = useSession().team.name;
  const vState = vendor?.stateCode ?? (vendor?.gstin ? vendor.gstin.slice(0, 2) : null), cState = co?.gstin ? co.gstin.slice(0, 2) : null;
  const inter = !!vState && !!cState && vState !== cState;
  const rates = [...new Set(po.lines.map((l) => l.taxPct))];
  const unit = unitOf(po.lines), u = unit ? ` (${unit})` : "";
  const showRecv = po.lines.some((l) => l.receivedQty > 0);
  const name = co?.legalName || team, qtyTotal = po.lines.reduce((a, l) => a + l.qty, 0);
  const roundOff = Math.round((po.total - po.subtotal - po.tax) * 100) / 100; // the total is rounded to a whole rupee
  const terms = vendor?.creditDays ? `Net ${vendor.creditDays} days` : "Immediate";
  const cAddr = [co?.address, [co?.city, co?.state].filter(Boolean).join(", "), co?.pincode].filter(Boolean).join(", ");
  return (
    <div className="sl-inv po-doc">
      <div className="po-head">
        <div className="po-co"><strong>{name}</strong><span>{cAddr}</span><span>{[co?.gstin && `GSTIN ${co.gstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join("  ·  ")}</span></div>
        <div className="po-title"><strong>PURCHASE ORDER</strong>
          <dl><dt>PO No</dt><dd>{po.number}</dd><dt>Date</dt><dd>{fmtDay(po.date)}</dd>{po.expectedDate && <><dt>Expected</dt><dd>{fmtDay(po.expectedDate)}</dd></>}<dt>Payment terms</dt><dd>{terms}</dd></dl>
        </div>
      </div>
      <div className="po-parties">
        <div><span className="k">SUPPLIER</span><strong>{po.partyName}</strong><span>{[vendor?.address, vendor?.city, vendor?.pincode].filter(Boolean).join(", ")}</span>{vendor?.gstin && <span>GSTIN {vendor.gstin}</span>}{vendor?.phone && <span>Phone {vendor.phone}</span>}</div>
        <div><span className="k">DELIVER TO</span><strong>{name}</strong><span>{cAddr}</span>{co?.gstin && <span>GSTIN {co.gstin}</span>}</div>
      </div>
      <div className="tw" tabIndex={0}>
        <table className="tb po-tb" style={{ minWidth: 520 }}>
          <thead><tr><th className="n">#</th><th>Item</th><th>HSN</th><th className="r">Qty{u}</th>{showRecv && <th className="r">Received{u}</th>}<th className="r">Rate</th><th className="r">GST</th><th className="r">Amount</th></tr></thead>
          <tbody>{po.lines.map((l, i) => <tr key={l.id}><td className="n">{i + 1}</td><td>{l.label}</td><td>{l.hsn}</td><td className="r">{l.qty}</td>{showRecv && <td className="r">{l.receivedQty}</td>}<td className="r">{n2(l.rate)}</td><td className="r">{l.taxPct}%</td><td className="r">{n2(l.taxable)}</td></tr>)}</tbody>
          <tfoot><tr><td /><td colSpan={2}><strong>Total quantity</strong></td><td className="r"><strong>{qtyTotal}</strong></td>{showRecv && <td />}<td colSpan={3} /></tr></tfoot>
        </table>
      </div>
      <div className="po-foot">
        <div className="po-words"><span className="k">AMOUNT IN WORDS</span><strong>{inWords(po.total)}</strong>
          {po.note && <><span className="k" style={{ marginTop: 10 }}>NOTES</span><span>{po.note}</span></>}
          <span className="k" style={{ marginTop: 10 }}>TERMS</span><span>Please quote the PO number on your bill and challan. Goods are accepted after checking quantity and quality.</span>
        </div>
        <div className="sl-tot">
          <div className="tr"><span>Taxable value</span><span>{n2(po.subtotal)}</span></div>
          {inter
            ? <div className="tr"><span>IGST{rates.length === 1 ? ` ${rates[0]}%` : ""}</span><span>{n2(po.tax)}</span></div>
            : <><div className="tr"><span>CGST{rates.length === 1 ? ` ${(rates[0] ?? 0) / 2}%` : ""}</span><span>{n2(po.tax / 2)}</span></div><div className="tr"><span>SGST{rates.length === 1 ? ` ${(rates[0] ?? 0) / 2}%` : ""}</span><span>{n2(po.tax - po.tax / 2)}</span></div></>}
          {roundOff !== 0 && <div className="tr"><span>Round off</span><span>{roundOff > 0 ? "+" : "–"}{n2(Math.abs(roundOff))}</span></div>}
          <div className="grand"><strong>Total</strong><strong data-testid="total">{rupee(po.total)}</strong></div>
        </div>
      </div>
      {po.status === "cancelled" && <p className="muted" style={{ margin: 0 }}>Cancelled: {po.cancelReason}</p>}
      <div className="po-sign"><span>Supplier acknowledgement</span><span>For {name}<br /><br /><br />Authorised signatory</span></div>
    </div>
  );
}
