"use client";
import type { Company, EWayBillDetail, Prefs } from "@dhagabook/shared";
import { EWAY_DOC_LABEL, EWAY_DOC_TYPES, EWAY_SUB_TYPES, FREIGHT_LABEL, GST_STATES } from "@dhagabook/shared";
import { Barcode, Qr } from "../../components/catalog-codes";
import { useEwayLimit } from "../../components/eway-limit";

const n2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const addr = (...p: (string | number)[]) => p.filter((x) => x !== "" && x !== 0).join(", ");
const state = (c: number) => (c ? ` (${GST_STATES[String(c).padStart(2, "0")] ?? c})` : "");
export const day = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const MODES = { road: "By Road", rail: "Rail", air: "Air", ship: "Ship or Ship Cum Road/Rail" } as const;
const TRANS = ["Regular", "Bill To - Ship To", "Bill From - Dispatch From", "Combination of 2 and 3"];
const box: React.CSSProperties = { border: "1px solid #888", minHeight: 26, padding: "4px 8px", fontSize: 13 };
const cell: React.CSSProperties = { border: "1px solid #888", padding: "6px 8px", fontSize: 13, verticalAlign: "top" };
/** A box on the paper. Empty boxes are left off the print unless `keep` asks for a blank one to fill in. */
const Field = ({ k, v, keep = false }: { k: string; v: string; keep?: boolean }) => (!v && !keep ? null : <div style={{ flex: "1 1 160px" }}><span className="muted" style={{ fontSize: 11 }}>{k}</span><div style={box}>{v}</div></div>);
const KV = ({ k, v }: { k: string; v: string }) => <div style={{ flex: "1 1 200px", fontSize: 13 }}><span className="muted">{k}: </span><strong>{v}</strong></div>;
const H = ({ children }: { children: string }) => <h3 style={{ margin: "14px 0 6px", fontSize: 14 }}>{children}</h3>;

/** Delivery challan: goods move with this paper in any status; the bill number is filled in once made on the portal. */
export function EwayPaper({ d, co, br = null }: { d: EWayBillDetail; co: Company | null; br?: Prefs["branding"] | null }) {
  const b = d.partA, rate = (i: EWayBillDetail["partA"]["itemList"][number]) => i.cgstRate + i.sgstRate + i.igstRate, ewayLimit = useEwayLimit();
  return (
    <div className="sl-inv">
      <div className="top">
        <div className="col2">{br?.logo && <img src={br.logo} alt="" className="inv-logo" />}<strong>{b.fromTrdName}</strong><span>{addr(b.fromAddr1, b.fromAddr2, b.fromPlace, b.fromPincode)}</span><span>{[`GSTIN ${b.fromGstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join(" · ")}</span></div>
        <div className="col2 r"><strong>Delivery challan / e-way bill details</strong><span>Challan no. {b.docNo}</span><span>Date {b.docDate}</span></div>
      </div>
      <div className="two2">
        <div className="col2"><span className="k">FROM (DISPATCH)</span><strong>{b.fromTrdName}</strong><span>{addr(b.fromAddr1, b.fromAddr2, b.fromPlace, b.fromPincode)}{state(b.actFromStateCode)}</span><span>GSTIN {b.fromGstin}</span></div>
        <div className="col2"><span className="k">TO (DELIVER)</span><strong>{b.toTrdName}</strong><span>{addr(b.toAddr1, b.toAddr2, b.toPlace, b.toPincode)}{state(b.actToStateCode)}</span><span>GSTIN {b.toGstin}</span></div>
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
        <div className="col2"><span>Goods moved {MODES[d.mode].toLowerCase()}{b.transDistance !== "0" ? `, about ${b.transDistance} km` : ""}</span></div>
        <div className="sl-tot">
          <div className="tr"><span>Taxable value</span><span>{n2(b.totalValue)}</span></div>
          {b.igstValue > 0 ? <div className="tr"><span>IGST</span><span>{n2(b.igstValue)}</span></div> : <><div className="tr"><span>CGST</span><span>{n2(b.cgstValue)}</span></div><div className="tr"><span>SGST</span><span>{n2(b.sgstValue)}</span></div></>}
          {b.otherValue !== 0 && <div className="tr"><span>Round off</span><span>{n2(b.otherValue)}</span></div>}
          <div className="grand"><strong>Invoice value</strong><strong data-testid="total">₹{n2(b.totInvValue)}</strong></div>
        </div>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <Field k="E-way bill number (typed from the portal, not checked by this app)" v={d.billNo} keep={d.status !== "draft" || d.total > ewayLimit} /><Field k="Valid till" v={day(d.validTill)} />
        <Field k="LR number" v={d.lrNo} /><Field k="Bales or thaan" v={d.bales ? String(d.bales) : ""} /><Field k="Freight" v={d.freightTerms ? FREIGHT_LABEL[d.freightTerms] ?? "" : ""} />
        <Field k="Vehicle number" v={d.vehicleNo} /><Field k="Transporter" v={d.transporter ? `${d.transporter}${d.transporterGstin ? ` · ${d.transporterGstin}` : ""}` : ""} />
        <Field k="Distance (km)" v={d.distanceKm ? String(d.distanceKm) : ""} />
        {(d.transDocNo || d.transDocDate) && <Field k={`${EWAY_DOC_LABEL[d.mode]}${d.transDocDate ? " / date" : ""}`} v={`${d.transDocNo}${d.transDocDate ? ` · ${day(d.transDocDate)}` : ""}`} />}
      </div>
      {br?.footerNote?.trim() && <p className="muted" style={{ margin: 0, fontSize: 12, whiteSpace: "pre-line" }}>{br.footerNote.trim()}</p>}
      <div style={{ display: "flex", justifyContent: "space-between", gap: 24, marginTop: 36, fontSize: 13 }}>
        {["Prepared by", "Driver", "Receiver"].map((x) => <span key={x} style={{ flex: 1, borderTop: "1px solid #444", paddingTop: 4, textAlign: "center" }}>{x}</span>)}
      </div>
    </div>
  );
}

/** The e-way bill sheet, section for section like Odoo's report (ewaybill_report.xml): details, addresses, goods, totals, transporter, vehicle, barcode. */
export function EwbSheet({ d }: { d: EWayBillDetail }) {
  const b = d.partA, gen = d.status !== "draft", rate = (v: number) => n2(v);
  const docDate = day(d.invoiceDate), made = day(d.ewayDate), upto = day(d.validTill);
  const addrLine = (a: string, p: string, pin: string) => addr(a, p, pin);
  const sv = (k: number) => GST_STATES[String(k).padStart(2, "0")] ?? "";
  return (
    <div className="sl-inv" data-testid="ewb-sheet">
      <div className="top" style={{ alignItems: "center" }}>
        <strong>{b.fromTrdName}</strong>
        <h2 style={{ margin: 0 }}>e-Way Bill{d.status === "cancelled" ? " (cancelled)" : ""}</h2>
        {gen && d.billNo ? <Qr code={`${d.billNo}/${b.fromGstin}/${d.ewayDate ?? ""}`} size={84} /> : <span />}
      </div>
      {gen ? (
        <div>
          <H>E-WAY BILL Details</H>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
            <KV k="eway Bill No" v={d.billNo} /><KV k="Generated Date" v={made} /><KV k="Generated By" v={b.fromGstin} />
            <KV k="Valid Upto" v={`${upto}${d.mode === "road" ? ` (Vehicle type is ${d.vehicleType === "O" ? "Over Dimensional Cargo" : "Regular"})` : ""}`} />
            <KV k="Mode" v={MODES[d.mode]} /><KV k="Approx Distance" v={`${d.distanceKm} km`} />
            <KV k="Type" v={`O - ${EWAY_SUB_TYPES[d.subType]}`} /><KV k="Document Details" v={`${EWAY_DOC_TYPES[d.docType]} - ${b.docNo} - ${docDate}`} /><KV k="Transaction Type" v={TRANS[b.transType - 1]!} />
          </div>
        </div>
      ) : <div><H>Document Details</H><div style={{ display: "flex", gap: 16 }}><KV k="Document No." v={b.docNo} /><KV k="Document Date" v={docDate} /></div></div>}
      <div>
        <H>Address Details</H>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          {[{ t: "From", sub: "Dispatch From", g: b.fromGstin, n: b.fromTrdName, s: sv(b.fromStateCode), a: addrLine(`${b.fromAddr1} ${b.fromAddr2}`.trim(), b.fromPlace, String(b.fromPincode)) },
            { t: "To", sub: "Ship To", g: b.toGstin, n: b.toTrdName, s: sv(b.toStateCode), a: addrLine(`${b.toAddr1} ${b.toAddr2}`.trim(), b.toPlace, String(b.toPincode)) }].map((x) => (
            <div key={x.t} style={{ ...cell, flex: "1 1 240px" }}><strong>{x.t}</strong><br />GSTIN: {x.g}<br />{x.n}<br />{x.s}<br /><em>{x.sub}</em><br />{x.a}</div>
          ))}
        </div>
      </div>
      <div>
        <H>Goods Details</H>
        <div className="tw" tabIndex={0}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 520 }}>
            <thead><tr>{["HSN Code", "Product Description", "Quantity", "Taxable Amount Rs.", "Tax Rate (C+S+I+Cess+Cess Non Advol)"].map((h) => <th key={h} style={{ ...cell, textAlign: "start" }}>{h}</th>)}</tr></thead>
            <tbody>{b.itemList.map((i, k) => (
              <tr key={k}><td style={cell}>{i.hsnCode}</td><td style={cell}>{i.productDesc || i.productName}</td><td style={cell}>{i.quantity} {i.qtyUnit}</td><td style={cell}>{n2(i.taxableAmount)}</td><td style={cell}>{`${rate(i.cgstRate)} + ${rate(i.sgstRate)} + ${rate(i.igstRate)} + ${rate(i.cessRate)} + NE`}</td></tr>
            ))}</tbody>
          </table>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px", marginTop: 8 }}>
          <KV k="Total Taxable Amount" v={n2(b.totalValue)} /><KV k="CGST Amount" v={n2(b.cgstValue)} /><KV k="SGST Amount" v={n2(b.sgstValue)} /><KV k="IGST Amount" v={n2(b.igstValue)} />
          <KV k="CESS Amount" v={n2(b.cessValue)} /><KV k="CESS Non.Advol Amt" v={n2(b.cessNonAdvolValue)} /><KV k="Other Amt" v={n2(b.otherValue)} /><KV k="Total Inv. Amt" v={n2(b.totInvValue)} />
        </div>
      </div>
      <div>
        <H>Transportation Details</H>
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
          <KV k="Transporter ID and Name" v={[d.transporterGstin, d.transporter].filter(Boolean).join(" & ")} />
          <KV k="Transporter Doc and Date" v={[d.transDocNo, day(d.transDocDate)].filter(Boolean).join(" & ")} />
        </div>
      </div>
      <div>
        <H>Vehicle Details</H>
        <div className="tw" tabIndex={0}>
          <table style={{ width: "100%", borderCollapse: "collapse", minWidth: 480 }}>
            <thead><tr>{["Mode", "Vehicle / Trans Doc No & Dt.", "From", ...(gen ? ["Entered Date", "Entered By"] : ["Approx Distance"])].map((h) => <th key={h} style={{ ...cell, textAlign: "start" }}>{h}</th>)}</tr></thead>
            <tbody><tr>
              <td style={cell}>{MODES[d.mode]}</td><td style={cell}>{[d.vehicleNo || d.transDocNo, day(d.transDocDate)].filter(Boolean).join(" & ")}</td><td style={cell}>{b.fromPlace}</td>
              {gen ? <><td style={cell}>{made}</td><td style={cell}>{b.fromGstin}</td></> : <td style={cell}>{d.distanceKm} km</td>}
            </tr></tbody>
          </table>
        </div>
      </div>
      {gen && d.billNo && <div style={{ textAlign: "center" }}><Barcode code={d.billNo} height={36} width={1.8} fontSize={13} /></div>}
    </div>
  );
}
