"use client";
import { ArchivedNote } from "./archive-list";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { DOC_TEMPLATE, fillDocTemplateVars, fillTemplate, templateVarProblems, GST_STATES, paperOf, paperRows, r2, splitAmount, whatsappLink, whatsappNumber, type WhatsappTemplate, type Company, type DocKind, type EWayBillRow, type Prefs, type SalesDoc } from "@dhagabook/shared";
import { ApiError, audit, sales, settings, whatsapp } from "../lib/api";
import { OrderLinks, OrderStock, QuoteStock } from "./order-stock";
import { Btn, Card, Chip, LinkBtn, PageHead, Sel, Input, Area, Ico, SkelBlock } from "./ds";
import { CancelDialog } from "./cancel-dialog";
import { QuickPay } from "./quick-pay";
import { gst, production } from "../lib/ext-api";
import { fmtDay, rs, rs2 } from "./sales-bits";
import { downloadBlob, paperToPdf, sharePdf } from "../lib/pdf";
import { unitOf } from "../lib/catalog";
import QRCode from "qrcode";
import { rupeesInWords } from "../lib/words";
import { useSession } from "../app/session";
import { useEwayLimit } from "./eway-limit";
import { Attachments } from "./attachments";
import { DispatchEdit } from "./dispatch-edit";
import { OrderDispatch } from "./order-dispatch";
import { DocChallans } from "./doc-challans";

const NAME: Record<DocKind, [string, string, string]> = {
  invoice: ["Bill", "Bills", "/app/invoices"], quotation: ["Estimate", "Estimates", "/app/quotations"], order: ["Sales order", "Sales orders", "/app/sales-orders"],
  credit_note: ["Sale return", "Sale returns", "/app/credit-notes"], bill: ["Purchase bill", "Purchase bills", "/app/vendor-bills"], debit_note: ["Purchase return", "Purchase returns", "/app/debit-notes"],
};
const PAPER: Record<DocKind, string> = { invoice: "TAX INVOICE", quotation: "ESTIMATE", order: "SALES ORDER", credit_note: "CREDIT NOTE", bill: "Purchase bill", debit_note: "DEBIT NOTE" };
const n2 = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const bundleText = (b: { name: string; count: number }) => `${b.name}, ${b.count} bundle${b.count > 1 ? "s" : ""}`;
const pdfName = (d: SalesDoc) => `${d.number.replace(/[^\w.-]+/g, "-")}.pdf`;
/** The PDF of what is drawn on this page, one page set per paper (GST, then CH on the print page). */
const pagePdf = () => paperToPdf([...document.querySelectorAll<HTMLElement>(".sl-inv")]);

/** The printed document: company, party, items, tax, totals. Also used on the print page. */
/** The counter receipt (80 mm): shop, number and date, one line per item, totals, how it was paid. No A4 layout squeezed narrow. */
function Receipt({ d, co }: { d: SalesDoc; co: Company | null }) {
  const mixed = new Set(d.lines.map((l) => l.taxPct)).size > 1; // different GST rates on one bill: say which is which
  const modes = [...new Set((d.payments ?? []).map((p) => p.mode))].join(", ");
  const row = (a: string, b: string, bold = false) => <div style={{ display: "flex", justifyContent: "space-between", gap: 8, fontWeight: bold ? 700 : 400 }}><span>{a}</span><span>{b}</span></div>;
  return (
    <div className="sl-inv rcpt-paper" style={{ gap: 6, fontSize: 12, padding: 6, border: 0 }}>
      <div style={{ textAlign: "center" }}><strong style={{ fontSize: 14 }}>{co?.legalName || ""}</strong>{co?.address ? <div>{co.address}{co.city ? `, ${co.city}` : ""}</div> : null}{co?.gstin ? <div>GSTIN {co.gstin}</div> : null}</div>
      <div style={{ borderTop: "1px dashed #000", borderBottom: "1px dashed #000", padding: "4px 0" }}>{row(d.number, fmtDay(d.date, true))}{d.partyName && !/^(walk-in|cash sale)/i.test(d.partyName) ? <div>{d.partyName}</div> : null}</div>
      {paperRows(d.lines, d.bundles).map((x) => <div key={x.key}><div>{x.bundle ? bundleText(x.bundle) : [x.line.name, x.line.colour, x.line.size].filter(Boolean).join(" ")}</div>{row(`${x.qty}${x.unit ? ` ${x.unit}` : ""} x ${rs2(x.rate)}${x.disc !== "0" ? ` less ${x.disc}%` : ""}${mixed ? ` · GST ${x.tax}%` : ""}`, rs2(r2(x.taxable)))}</div>)}
      {(d.charges ?? []).map((c, i) => <div key={`c${i}`}>{row(`${c.label}${c.sac ? ` (SAC ${c.sac})` : ""}`, rs2(c.amount))}</div>)}
      <div style={{ borderTop: "1px dashed #000", paddingTop: 4 }}>{row("Items", rs2(d.subtotal))}{d.tax > 0 && row("GST", rs2(d.tax))}{d.cess > 0 && row("Cess", rs2(d.cess))}{d.tcs > 0 && row("TCS", rs2(d.tcs))}{d.roundOff !== 0 && row("Round off", rs2(d.roundOff))}{row("TOTAL", rs2(d.total), true)}</div>
      {d.outstanding <= 0 ? <div>Paid in full{modes ? ` (${modes})` : ""}</div> : <div>{d.paid > 0 && row("Received", rs2(d.paid))}{row("Balance due", rs2(d.outstanding), true)}</div>}
      <div style={{ textAlign: "center" }}>Thank you. Visit again.</div>
    </div>
  );
}

function Paper({ d, co, br }: { d: SalesDoc; co: Company | null; br: Prefs["branding"] | null }) {
  const team = useSession().team.name;
  const disc = d.lines.some((l) => l.discPct > 0);
  const place = d.placeOfSupply ? GST_STATES[d.placeOfSupply] : null;
  const rates = [...new Set(d.lines.map((l) => l.taxPct))];
  const rt = (n: number) => (rates.length === 1 ? ` ${rates[0]! / n}%` : "");
  const tag = d.book === "ch" ? "BILL" : PAPER[d.kind];
  const cancelled = d.status === "cancelled";
  const isNote = d.kind === "credit_note" || d.kind === "debit_note";
  const showGst = d.book === "gst" && d.lines.some((l) => l.taxPct > 0);
  // Tax by rate, so an invoice with 5% and 12% cloth shows each head per rate. The halves are fixed to add up to the totals above.
  const byRate = [...new Map(d.lines.filter((l) => l.taxPct > 0).map((l) => [l.taxPct, 0] as [number, number])).keys()].sort((a, b) => a - b).map((pct) => ({ pct, tax: r2(d.lines.filter((l) => l.taxPct === pct).reduce((a, l) => a + l.tax, 0)) }));
  const halves = byRate.map((g) => ({ ...g, c: r2(g.tax / 2) })); const drift = r2(d.cgst - halves.reduce((a, g) => a + g.c, 0)); if (halves.length && drift) halves[halves.length - 1]!.c = r2(halves[halves.length - 1]!.c + drift);
  const multi = byRate.length > 1;
  const due = d.kind === "invoice" && d.status !== "cancelled" ? d.outstanding : 0;
  const upi = d.kind === "invoice" && br?.showUpiQr !== false && co?.upiId && due > 0 ? `upi://pay?pa=${encodeURIComponent(co.upiId)}&pn=${encodeURIComponent(co.legalName || team)}&am=${due.toFixed(2)}&cu=INR&tn=${encodeURIComponent(d.number)}` : "";
  const [qr, setQr] = useState(""), [irnImg, setIrnImg] = useState("");
  useEffect(() => { if (!d.irn) { setIrnImg(""); return; } void QRCode.toDataURL(d.irnQr || d.irn, { margin: 1, width: 150, errorCorrectionLevel: "L" }).then(setIrnImg, () => setIrnImg("")); }, [d.irn, d.irnQr]);
  useEffect(() => { if (!upi) { setQr(""); return; } void QRCode.toDataURL(upi, { margin: 1, width: 160 }).then(setQr, () => setQr("")); }, [upi]);
  const bank = d.kind === "invoice" && br?.showTerms !== false && co && due > 0 && (co.bankAccount || co.upiId);
  return (
    <div className={`sl-inv tpl-${br?.template === "modern" ? "modern" : "classic"}${cancelled ? " is-cancelled" : ""}`}>
      {cancelled && <div className="cancel-mark" aria-hidden="true">CANCELLED</div>}
      <div className="top">
        <div className="col2">{br?.logo && <img src={br.logo} alt="" className="inv-logo" />}<strong>{co?.legalName || team}</strong><span>{[co?.address, co?.city, co?.state, co?.pincode].filter(Boolean).join(", ")}</span><span>{[co?.gstin && `GSTIN ${co.gstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join(" · ")}</span></div>
        <div className="col2 r"><strong>{tag}</strong><span>{d.number} · {fmtDay(d.date, true)}</span>{d.dueDate && (d.kind === "invoice" || d.kind === "bill") && <span>Due {fmtDay(d.dueDate, true)}</span>}{d.validTill && d.kind === "quotation" && <span>Valid till {fmtDay(d.validTill, true)}</span>}{isNote && d.against && <span>Against bill {d.against}{d.againstDate ? ` dated ${fmtDay(d.againstDate, true)}` : ""}</span>}</div>
      </div>
      <div className="two2">
        <div className="col2"><span className="k">{d.kind === "bill" || d.kind === "debit_note" ? "SUPPLIER" : "BILL TO"}</span><strong>{d.partyName}</strong><span>{[d.partyAddress, d.partyCity].filter(Boolean).join(", ")}</span>{d.partyGstin && <span>GSTIN {d.partyGstin}</span>}</div>
        {d.partyDelivery && d.kind !== "bill" && d.kind !== "debit_note" && <div className="col2"><span className="k">SHIP TO</span><strong>{d.partyName}{d.shipTo?.label ? `, ${d.shipTo.label}` : ""}</strong><span>{d.partyDelivery}</span>{(d.shipTo?.contactName || d.shipTo?.phone) && <span>{[d.shipTo.contactName, d.shipTo.phone && `Phone ${d.shipTo.phone}`].filter(Boolean).join(" · ")}</span>}</div>}
        {(d.kind === "bill" ? !!(d.vendorBillNo || d.vendorBillDate) : !!(place || d.transporterName || d.lrNo || d.vehicleNo)) && <div className="col2"><span className="k">{d.kind === "bill" ? "BILL" : "SUPPLY"}</span>
          {d.kind === "bill" ? <>{d.vendorBillNo && <span>Supplier bill no: {d.vendorBillNo}</span>}{d.vendorBillDate && <span>Supplier bill date: {fmtDay(d.vendorBillDate, true)}</span>}</> : <>{place && <span>Place of supply: {place}</span>}{(d.transporterName || d.lrNo) && <span>Transport: {d.transporterName ?? ""}{d.lrNo ? `${d.transporterName ? ", " : ""}LR ${d.lrNo}` : ""}</span>}{d.vehicleNo && <span>Vehicle: {d.vehicleNo}</span>}</>}</div>}
      </div>
      <div className="tw" tabIndex={0}>
        <table className="tb" style={{ minWidth: 520 }}>
          <thead><tr><th>Item</th><th className="hsn-c">HSN</th><th className="r">Qty{unitOf(d.lines) ? ` (${unitOf(d.lines)})` : ""}</th><th className="r">Rate</th>{disc && <th className="r">Disc</th>}{showGst && <th className="r">GST</th>}<th className="r">Amount</th></tr></thead>
          <tbody>{paperRows(d.lines, d.bundles).map((x) => <tr key={x.key}><td>{x.bundle ? bundleText(x.bundle) : [x.line.name, [x.line.colour, x.line.size].filter(Boolean).join(" ")].filter(Boolean).join(", ")}{x.hsn && <small className="hsn-sm">HSN {x.hsn}</small>}</td><td className="hsn-c">{x.hsn}</td><td className="r">{x.qty}{!unitOf(d.lines) && x.unit ? ` ${x.unit}` : ""}</td><td className="r">{n2(x.rate)}</td>{disc && <td className="r">{x.disc}%</td>}{showGst && <td className="r">{x.tax}%</td>}<td className="r">{n2(x.taxable)}</td></tr>)}</tbody>
        </table>
      </div>
      {showGst && d.kind !== "quotation" && d.kind !== "order" && d.lines.some((l) => l.hsn) && (() => {
        const m = new Map<string, { hsn: string; pct: number; taxable: number; tax: number }>();
        for (const l of d.lines) { const k = `${l.hsn}|${l.taxPct}`, r = m.get(k) ?? { hsn: l.hsn, pct: l.taxPct, taxable: 0, tax: 0 }; r.taxable = r2(r.taxable + l.taxable); r.tax = r2(r.tax + l.tax); m.set(k, r); }
        return <div className="tw hsn-sum"><table className="tb" style={{ minWidth: 0, fontSize: 12 }}><thead><tr><th>HSN</th><th className="r">Taxable value</th><th className="r">GST rate</th><th className="r">GST amount</th></tr></thead><tbody>{[...m.values()].map((x) => <tr key={x.hsn + x.pct}><td>{x.hsn || "–"}</td><td className="r">{n2(x.taxable)}</td><td className="r">{x.pct}%</td><td className="r">{n2(x.tax)}</td></tr>)}</tbody></table></div>;
      })()}
      <div className="top" style={{ alignItems: "flex-end" }}>
        <div className="col2">{d.irn ? <><strong>e-Invoice</strong><span>IRN {d.irn}</span><span>Ack no {d.ackNo}{d.ackDate ? ` · ${fmtDay(d.ackDate, true)}` : ""}</span>{irnImg && <img src={irnImg} alt={d.irnQr ? "e-Invoice QR code" : "IRN QR code"} width={96} height={96} />}</> : d.kind === "invoice" && d.einv === "pending" ? <><strong>e-Invoice</strong><span>IRN pending</span></> : null}</div>
        <div className="sl-tot">
          <div className="tr"><span>Taxable value</span><span>{n2(d.subtotal)}</span></div>
          {d.cgst > 0 && (multi ? halves.map((g) => <div className="tr" key={`c${g.pct}`}><span>CGST {g.pct / 2}%</span><span>{n2(g.c)}</span></div>) : <div className="tr"><span>CGST{rt(2)}</span><span>{n2(d.cgst)}</span></div>)}
          {d.cgst > 0 && (multi ? halves.map((g, i) => <div className="tr" key={`s${g.pct}`}><span>SGST {g.pct / 2}%</span><span>{n2(i === halves.length - 1 ? r2(d.sgst - halves.slice(0, -1).reduce((a, h) => a + r2(h.tax - h.c), 0)) : r2(g.tax - g.c))}</span></div>) : <div className="tr"><span>SGST{rt(2)}</span><span>{n2(d.sgst)}</span></div>)}
          {d.igst > 0 && (multi ? byRate.map((g) => <div className="tr" key={`i${g.pct}`}><span>IGST {g.pct}%</span><span>{n2(g.tax)}</span></div>) : <div className="tr"><span>IGST{rt(1)}</span><span>{n2(d.igst)}</span></div>)}
          {d.cess > 0 && <div className="tr"><span>Cess</span><span>{n2(d.cess)}</span></div>}
          {d.tcs > 0 && <div className="tr"><span>TCS collected from the buyer</span><span>{n2(d.tcs)}</span></div>}
          {d.roundOff !== 0 && <div className="tr"><span>Round off</span><span>{n2(d.roundOff)}</span></div>}
          <div className="grand"><strong>Total</strong><strong data-testid="total">{rs2(d.total)}</strong></div>
          {d.kind === "invoice" && d.status !== "cancelled" && d.paid > 0 && <div className="tr"><span>Received</span><span>{n2(d.paid)}</span></div>}
          {d.kind === "invoice" && d.status !== "cancelled" && <div className="tr"><strong>{d.outstanding > 0 ? "Balance due" : "Balance"}</strong><strong>{d.outstanding > 0 ? n2(d.outstanding) : "Paid in full"}</strong></div>}
        </div>
      </div>
      <p className="words" style={{ margin: 0, fontSize: 13 }}><b>Amount in words:</b> {rupeesInWords(d.total)}</p>
      {bank && (
        <div className="top pay-box" style={{ alignItems: "center" }}>
          <div className="col2"><strong>Pay to</strong>{co.bankName && <span>{co.bankName}{co.bankHolder ? `, ${co.bankHolder}` : ""}</span>}{co.bankAccount && <span>A/c {co.bankAccount}{co.bankIfsc ? ` · IFSC ${co.bankIfsc}` : ""}</span>}{co.upiId && <span>UPI {co.upiId}</span>}</div>
          {qr && <div className="col2 r"><img src={qr} alt={`Scan to pay ${rs2(due)} by UPI`} width={96} height={96} /><span style={{ fontSize: 11 }}>Scan to pay {rs2(due)}</span></div>}
        </div>)}
      {d.note && <p className="muted" style={{ margin: 0 }}>{d.note}</p>}
      {br?.footerNote?.trim() && <p className="muted inv-foot" style={{ margin: 0, fontSize: 12, whiteSpace: "pre-line" }}>{br.footerNote.trim()}</p>}
      <div className="top"><span className="muted" style={{ fontSize: 13 }}>{d.cancelReason && `Cancelled: ${d.cancelReason}`}</span><span style={{ fontSize: 13, textAlign: "end" }}>For {co?.legalName || team}<br /><br />Authorised signatory</span></div>
    </div>
  );
}

/** Who did what to this document, newest first. Only people who may see Settings can read it. */
function History({ id, tid }: { id: string; tid: string }) {
  const [rows, setRows] = useState<Awaited<ReturnType<typeof audit.forDoc>> | null>(null);
  useEffect(() => { void audit.forDoc(tid, id).then(setRows, () => setRows([])); }, [tid, id]);
  if (!rows || rows.length === 0) return null;
  return <Card title="History"><div className="sl-rows">{rows.map((r) => <div className="tr" key={r.id}><span><b style={{ textTransform: "capitalize" }}>{r.action.replace(/_/g, " ")}</b>{r.detail ? `: ${r.detail}` : ""}<small className="sub" style={{ display: "block" }}>{r.who ?? "System"} · {new Date(r.at).toLocaleString("en-IN")}</small></span></div>)}</div></Card>;
}

function Share({ d, onClose }: { d: SalesDoc; onClose: () => void }) {
  const [how, setHow] = useState<"whatsapp" | "email" | "pdf">("whatsapp");
  const [to, setTo] = useState(d.partyPhone), [mail, setMail] = useState("");
  const label = NAME[d.kind][0].toLowerCase();
  const [msg, setMsg] = useState(`Hello, ${label} ${d.number} for ${rs(d.total)} is with this message.${d.dueDate && d.kind === "invoice" ? ` Payment is due on ${fmtDay(d.dueDate, true)}.` : ""} Thank you.`);
  const [done, setDone] = useState<string>();
  const [working, setWorking] = useState(false);
  const s = useSession();
  const [tpls, setTpls] = useState<WhatsappTemplate[] | null>(null), [vars, setVars] = useState<string[]>([]), [btn, setBtn] = useState("");
  useEffect(() => { void whatsapp.status(s.team.id).then((x) => (x.connected ? whatsapp.templates(s.team.id) : []), () => []).then(setTpls, () => setTpls([])); }, [s.team.id]);
  /** The approved template with this document's exact name (for example "invoice"), if it was imported or created. */
  const tpl = tpls?.find((t) => t.status === "approved" && !t.unsupported && (DOC_TEMPLATE[d.kind] ?? []).includes(t.name) && (t.headerFormat === "DOCUMENT" || !t.headerFormat || t.headerFormat === "NONE" || t.headerFormat === "TEXT"));
  const auto = !!tpl;
  const urlBtn = (tpl?.buttons ?? []).find((b) => b.type === "URL" && /\{\{\d\}\}$/.test(b.url ?? ""));
  useEffect(() => {
    if (!tpl) return;
    setVars(fillDocTemplateVars(tpl.body, tpl.examples, { name: d.partyName, number: d.number, total: rs(d.total), date: d.dueDate ? fmtDay(d.dueDate, true) : fmtDay(d.date, true), company: s.team.name }));
    setBtn(d.id);
  }, [tpl?.id]);
  /** Sends the approved template with the PDF attached (WhatsApp allows nothing else to a customer who did not message first). */
  const sendAuto = async () => {
    if (!tpl) return;
    const bad = templateVarProblems(tpl.body, vars);
    if (bad.length) { setDone(`Not sent. ${bad[0]}. Fix the value above.`); return; }
    setWorking(true); setDone(undefined);
    try {
      const needPdf = tpl.headerFormat === "DOCUMENT";
      let file: { filename: string; mime: string; base64: string } | undefined;
      if (needPdf) {
        const pdf = await pagePdf();
        file = { filename: pdfName(d), mime: "application/pdf", base64: await new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(r.error); r.readAsDataURL(pdf); }) };
      }
      const r = await whatsapp.sendTemplate(s.team.id, whatsappNumber(to), { templateId: tpl.id, vars, buttonVars: urlBtn ? [btn] : [], ...(file ? { file } : {}) });
      if (r.error) { setDone(r.error); } else setDone(`Sent to +${whatsappNumber(to)} with the "${tpl.name}" template.`);
    } catch (e) { setDone(e instanceof ApiError ? e.message : "Could not send. Check your connection and try again."); }
    finally { setWorking(false); }
  };
  const send = async () => {
    if (how === "whatsapp" && auto) return sendAuto();
    if (how === "whatsapp" || how === "pdf") {
      setWorking(true); setDone(undefined);
      // Opened now, while the click still counts, and pointed at WhatsApp once the PDF is ready (browsers block windows opened later).
      const chat = how === "whatsapp" ? window.open("", "_blank") : null;
      try {
        const pdf = await pagePdf();
        if (how === "pdf") { downloadBlob(pdf, pdfName(d)); onClose(); return; }
        // On a phone the share sheet sends the PDF itself. A computer cannot attach a file through a link, so it gets the PDF and the chat.
        if (await sharePdf(pdf, pdfName(d), msg)) { chat?.close(); onClose(); return; }
        downloadBlob(pdf, pdfName(d));
        if (chat) chat.location.href = whatsappLink(to, msg); else window.open(whatsappLink(to, msg), "_blank", "noopener");
        setDone(`The PDF ${pdfName(d)} was saved to your downloads. WhatsApp is open: attach the PDF in the chat and press Send.`);
      } catch { chat?.close(); setDone("Could not make the PDF. Try Print, then Save as PDF."); }
      finally { setWorking(false); }
      return;
    }
    if (how === "email") {
      if (!/^\S+@\S+\.\S+$/.test(mail.trim())) { setDone("Type the customer's email address first."); return; }
      setWorking(true); setDone(undefined);
      try { downloadBlob(await pagePdf(), pdfName(d)); } catch { setDone("Could not make the PDF. Try Print, then Save as PDF."); setWorking(false); return; }
      setWorking(false);
      window.location.href = `mailto:${mail.trim()}?subject=${encodeURIComponent(`${NAME[d.kind][0]} ${d.number}`)}&body=${encodeURIComponent(msg)}`;
      setDone(`Your email app is opening. The PDF ${pdfName(d)} was saved to your downloads: attach it to the email before you send.`);
      return;
    }
    onClose();
  };
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl" role="dialog" aria-modal="true" aria-label={`Share ${d.number}`}>
        <div className="mdl-h"><h2>Share {d.number}</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="mdl-b">
          <div className="seg2" role="group" aria-label="How to share">{([["whatsapp", "WhatsApp"], ["email", "Email"], ["pdf", "Download PDF"]] as const).map(([k, l]) => <button type="button" key={k} aria-pressed={how === k} onClick={() => setHow(k)}>{l}</button>)}</div>
          {how === "whatsapp" && <Input label="Send to (phone number)" value={to} onChange={(e) => setTo(e.target.value)} />}
          {how === "email" && <Input label="Send to (email address)" type="email" value={mail} onChange={(e) => setMail(e.target.value)} hint="The PDF is saved to your downloads. You attach it in your email app." />}
          {how === "whatsapp" && auto && tpl && <>
            <p className="hint" style={{ margin: 0 }}>Sent with your approved template <b>{tpl.name}</b>{tpl.headerFormat === "DOCUMENT" ? ", with the PDF attached" : ""}.</p>
            <p className="hint" style={{ margin: 0, whiteSpace: "pre-wrap" }} aria-label="Message preview">Preview: {fillTemplate(tpl.body, vars)}</p>
            {vars.map((v, i) => <Input key={i} label={`Variable {{${i + 1}}}`} value={v} onChange={(e) => setVars(vars.map((x, j) => (j === i ? e.target.value : x)))} />)}
            {urlBtn && <Input label={`Button "${urlBtn.text}" value`} value={btn} onChange={(e) => setBtn(e.target.value)} hint={urlBtn.url} />}
          </>}
          {how === "whatsapp" && tpls && !auto && <p className="hint" style={{ margin: 0 }}>{(DOC_TEMPLATE[d.kind] ?? []).length ? `No approved template named "${(DOC_TEMPLATE[d.kind] ?? [])[0]}" yet. Create it in Meta with exactly this name, then press Import from Meta in WhatsApp, Templates.` : "This saves the PDF and opens WhatsApp. You attach the PDF in the chat and press Send there."}</p>}
          {(how === "email" || (how === "whatsapp" && !auto)) && <Area label="Message" value={msg} onChange={(e) => setMsg(e.target.value)} />}
          {done && <p role="status" style={{ margin: 0 }}>{done}</p>}
        </div>
        <div className="mdl-f"><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={working} onClick={() => void send()}>{how === "pdf" ? "Download" : how === "whatsapp" ? (auto ? "Send now" : "Open WhatsApp") : "Open email app"}</Btn></div>
      </div>
    </div>
  );
}

const ewayText = (w?: EWayBillRow) => (!w ? undefined : w.status === "cancelled" ? "Cancelled" : w.status === "draft" ? "Pending" : `${w.billNo}${w.validTill ? ` · valid upto ${w.validTill.slice(8, 10)}/${w.validTill.slice(5, 7)}/${w.validTill.slice(0, 4)}` : ""}`);
/** One e-way bill per invoice: Create e-way bill, or its number with Open e-way bill once made. */
function EwayAction({ row, busy, onCreate, canCreate = true }: { row?: EWayBillRow; busy: boolean; onCreate: () => void; canCreate?: boolean }) {
  if (!row && !canCreate) return null;
  if (!row) return <Btn kind="secondary" busy={busy} onClick={onCreate}>Create e-way bill</Btn>;
  return <div className="ewb-chip"><Chip tone={row.status === "cancelled" ? "red" : row.status === "draft" ? "yellow" : "green"}>e-Way bill: {ewayText(row)}</Chip><Link className="btn secondary" href={`/app/e-way-bill/${row.id}`}>Open e-way bill</Link></div>;
}
function Inner({ kind }: { kind: DocKind }) {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const ewayLimit = useEwayLimit();
  const r = useRouter();
  const sp = useSearchParams();
  const [d, setD] = useState<SalesDoc | null>(null);
  const [co, setCo] = useState<Company | null>(null), [br, setBr] = useState<Prefs["branding"] | null>(null);
  const [error, setError] = useState<string>();
  useEffect(() => { const m = new URLSearchParams(window.location.search).get("error"); if (m) setError(m); }, []);
  const [noEdit, setNoEdit] = useState(false);
  const [share, setShare] = useState(false), [cancel, setCancel] = useState(false), [pdfBusy, setPdfBusy] = useState(false);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]); const [godownId, setGodown] = useState("");
  const [busy, setBusy] = useState(false);
  const [ewayBy, setEwayBy] = useState<Record<string, EWayBillRow>>({}), [ewayBusy, setEwayBusy] = useState(false);
  const [pay, setPay] = useState<SalesDoc | null>(null), [refundable, setRefundable] = useState(0), [refunding, setRefunding] = useState(false), [linked, setLinked] = useState<SalesDoc | null>(null);
  const key = useRef(crypto.randomUUID());
  const bill = kind === "bill" || kind === "debit_note";
  const downloadPdf = async () => { if (!d) return; setPdfBusy(true); try { downloadBlob(await pagePdf(), pdfName(d)); } catch { setError("Could not make the PDF. Try Print, then Save as PDF."); } finally { setPdfBusy(false); } };
  const load = useCallback(() => (bill ? sales.getBill(s.team.id, id) : sales.get(s.team.id, id)).then(setD, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id, bill]);
  useEffect(() => { void load(); void settings.printProfile(s.team.id).then((p) => { setCo(p.company); setBr(p.branding); }, () => undefined); void settings.masters(s.team.id, "godowns").then((g) => { setGodowns(g); setGodown(g[0]?.id ?? ""); }, () => undefined); }, [load, s.team.id]);
  useEffect(() => { if (d && sp.get("share") === "1") setShare(true); if (d && sp.get("pay") === "1" && d.outstanding > 0 && s.can("payments", "create")) setPay(d); if (d && sp.get("print") === "1") r.replace(`${NAME[d.kind][2]}/${d.id}/print`); }, [d, sp, r, s]);
  const noteKind = d?.kind === "credit_note" || d?.kind === "debit_note" ? d.kind : null, notePartyId = d?.partyId, noteLive = d?.status !== "cancelled";
  const loadRefundable = useCallback(() => { if (!noteKind || !notePartyId || !noteLive) { setRefundable(0); return; } void sales.context(s.team.id, noteKind === "credit_note" ? "invoice" : "bill", notePartyId).then((c) => setRefundable(c.refundable), () => setRefundable(0)); }, [noteKind, notePartyId, noteLive, s.team.id]);
  useEffect(loadRefundable, [loadRefundable]);
  const invId = d?.kind === "order" ? d.related.find((x) => x.kind === "invoice" && x.status !== "cancelled")?.id : undefined;
  useEffect(() => { if (!invId) { setLinked(null); return; } void sales.get(s.team.id, invId).then(setLinked, () => setLinked(null)); }, [invId, s.team.id]);
  /** The CH bill that was made together with this sale (or with the invoice made from this order), so it can be paid from here. */
  const [pair, setPair] = useState<SalesDoc | null>(null), [pairTick, setPairTick] = useState(0);
  const pairId = (d?.kind === "invoice" ? d.pairId : d?.kind === "order" ? linked?.pairId : null) ?? null;
  const chOn = s.team.ch;
  useEffect(() => { if (!pairId || !chOn) { setPair(null); return; } void sales.get(s.team.id, pairId).then(setPair, () => setPair(null)); }, [pairId, chOn, s.team.id, pairTick]);
  const loadEway = useCallback(() => { void gst.eways(s.team.id).then((l) => setEwayBy(Object.fromEntries(l.rows.map((r) => [r.invoice, r]))), () => undefined); }, [s.team.id]);
  const createEway = async (docId: string) => { setEwayBusy(true); try { r.push(`/app/e-way-bill/${(await gst.createEway(s.team.id, docId)).id}`); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not make the e-way bill."); setEwayBusy(false); } };
  const hasEway = d?.kind === "invoice" || d?.kind === "order";
  useEffect(() => { if (hasEway) loadEway(); }, [hasEway, loadEway]);
  if (!d) return <>{error ? <p className="err" role="alert">{error}</p> : <SkelBlock />}</>;

  const [one, many, base] = NAME[d.kind];
  const taxWarning = d.status !== "cancelled" ? d.taxWarning : null;
  const edit = (d.kind === "quotation" && d.status === "draft") || (d.kind === "order" && d.status === "confirmed");
  const live = d.status !== "cancelled";
  /** A saved invoice or vendor bill can be corrected, unless something was made from it; then Edit says what is in the way. */
  const fixable = d.status === "confirmed" && (d.kind === "invoice" || d.kind === "bill") && s.can(d.kind === "bill" ? "purchase" : "sales", "edit");
  const run = async (f: () => Promise<SalesDoc>, go = false) => { setBusy(true); setError(undefined); try { const n = await f(); key.current = crypto.randomUUID(); if (go || n.id !== d.id) r.push(`${NAME[n.kind][2]}/${n.id}`); else setD(n); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second document."); } finally { setBusy(false); } };
  /** From a quotation: make the order, then the production and material orders for what is short, and open the order. */
  const makeFromQuote = async () => {
    setBusy(true); setError(undefined);
    let order: SalesDoc | undefined;
    try { order = await sales.convert(s.team.id, d.id, {}, key.current); key.current = crypto.randomUUID(); await production.makeForOrder(s.team.id, order.id); r.push(`/app/sales-orders/${order.id}`); }
    catch (e) { if (order) { r.push(`/app/sales-orders/${order.id}?error=${encodeURIComponent(`The order is made, but production could not start: ${e instanceof ApiError ? e.message : "could not reach the server"}`)}`); return; } setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again."); setBusy(false); }
  };
  const orderAndInvoice = async () => {
    setBusy(true); setError(undefined);
    let order: SalesDoc | undefined;
    try {
      order = await sales.convert(s.team.id, d.id, {}, key.current);
      await sales.convert(s.team.id, order.id, { godownId }, crypto.randomUUID());
      key.current = crypto.randomUUID(); r.push(`/app/sales-orders/${order.id}`);
    } catch (e) { if (order) { r.push(`/app/sales-orders/${order.id}?error=${encodeURIComponent(`The order is made, but the bill could not be: ${e instanceof ApiError ? e.message : "could not reach the server"}`)}`); return; } setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again."); setBusy(false); }
  };
  const invoiceHere = async () => {
    setBusy(true); setError(undefined);
    try { await sales.convert(s.team.id, d.id, { godownId }, key.current); key.current = crypto.randomUUID(); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server. Press the button again: it will not make a second bill."); } finally { setBusy(false); }
  };
  const qty = d.lines.reduce((a, l) => a + l.qty, 0);
  const paid = d.outstanding <= 0 ? "Paid" : d.paid > 0 ? `Part paid, ${rs(d.outstanding)} left` : d.dueDate ? `Due ${fmtDay(d.dueDate)}` : "Due";
  const status: [string, string][] = d.kind === "invoice" || d.kind === "bill" ? [
    ["Payment", live ? paid : "Cancelled"], ...(d.kind === "invoice" ? [["e-Invoice", d.einv === "done" ? "IRN done" : d.einv === "pending" ? "IRN pending" : "Not needed"] as [string, string], ["e-Way bill", ewayText(ewayBy[d.number]) ?? (d.total > ewayLimit ? "Needed" : "Not needed")] as [string, string]] : []),
    ["Stock", !live ? "Put back" : d.kind === "bill" ? `Raised by ${qty}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}${Object.values(d.credited).some((n) => n > 0) ? `, returned ${Object.values(d.credited).reduce((x, n) => x + n, 0)}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}` : ""}` : `Reduced by ${qty}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}`], ...((d.kind === "invoice" || d.kind === "bill") && Object.values(d.credited).some((n) => n > 0) ? [["Returned", `${Object.values(d.credited).reduce((a, n) => a + n, 0)}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}, ${d.kind === "bill" ? "purchase return" : "sale return"} made`] as [string, string]] : [])] : d.kind === "order" ? [["Order", d.status === "cancelled" ? "Cancelled" : "Confirmed"], ["Delivery", d.status === "invoiced" || d.fulfil === "delivered" ? "Delivered" : d.fulfil === "ready" ? "Packed, ready to ship" : "To pack"], ["Bill", linked ? `${linked.number}, ${rs(linked.total)}` : "Not made yet"], ["Payment", linked ? (linked.outstanding <= 0 ? "Paid" : linked.paid > 0 ? `Part paid, ${rs(linked.outstanding)} left` : `${rs(linked.outstanding)} to receive`) : "–"]] : d.kind === "credit_note" || d.kind === "debit_note" ? [["Status", live ? "Confirmed" : "Cancelled"], ["Against", d.against ? `${d.kind === "credit_note" ? "Bill" : "Purchase bill"} ${d.against}` : "–"], ["Stock", !live ? "Put back as before" : d.kind === "debit_note" ? `Went back to the supplier: ${qty}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}` : `Came back: ${qty}${unitOf(d.lines) ? ` ${unitOf(d.lines)}` : ""}`], ...(d.kind === "debit_note" && d.tax > 0 ? [["Input GST reversed", rs(d.tax)] as [string, string]] : [])] : [["Status", d.status === "cancelled" ? "Cancelled" : d.status === "converted" ? "Won" : d.validTill && d.validTill < new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10) ? "Expired" : "Open"]];
  const sub = d.status === "draft" ? `Saved on ${fmtDay(d.date, true)}` : `${live ? "Confirmed" : "Cancelled"} on ${fmtDay(d.date, true)}${d.kind === "invoice" && d.einv === "done" ? " · e-invoice created" : ""}`;

  return (
    <>
      <PageHead title={d.number} sub={sub} crumbs={[{ label: many, href: base }, { label: d.number }]}
        primary={{ label: "Share", icon: "share", onClick: () => setShare(true), inline: true, hidden: !live }}
        more={[
          { label: "Edit", ...(fixable && d.editBlock ? { onClick: () => setNoEdit(true) } : { href: `${base}/new?edit=${d.id}` }), keep: true, hidden: !(fixable || (edit && s.can("sales", "edit"))) },
          { label: "Print", icon: "print", href: `${base}/${d.id}/print?auto=1`, keep: true },
          { label: "Duplicate", href: `${base}/new?from=${d.id}`, hidden: !((d.kind === "invoice" || d.kind === "quotation") && s.can("sales", "create")) },
          { label: pdfBusy ? "Please wait…" : "Download PDF", icon: "download", onClick: () => void downloadPdf(), keep: true, disabled: pdfBusy },
          { label: `Cancel ${one.toLowerCase()}`, danger: true, phone: true, onClick: () => setCancel(true), hidden: !(live && !(d.kind === "order" && invId) && s.can(bill || d.kind === "debit_note" ? "purchase" : "sales", "delete")) },
        ]} />
      {live && s.can("sales", "create") && ((d.kind === "quotation" && d.status === "draft") || (d.kind === "order" && d.status === "confirmed")) && <div className="dv-sticky">
        {d.kind === "quotation" ? <Btn block busy={busy} disabled={!godownId} onClick={() => void orderAndInvoice()}>Convert to order and bill</Btn> : <Btn block busy={busy} disabled={!godownId} onClick={() => void invoiceHere()}>Bill and deliver</Btn>}
      </div>}
      <ArchivedNote kind={d.kind} id={d.id} show={d.archived} canEdit={s.can(bill || d.kind === "debit_note" ? "purchase" : "sales", "edit")} onBack={load} />
      <div className="sl-form dv">
        <Paper d={d} co={co} br={br} />
        <div className="sl-side">
          {d.kind === "quotation" && d.status === "draft" && <QuoteStock tid={s.team.id} lines={d.lines.map((l) => ({ variantId: l.variantId, label: l.label || l.name, qty: l.qty }))} canMake={s.can("sales", "create") && s.can("production", "create")} busy={busy} onMake={() => void makeFromQuote()} err={error} />}
          {d.kind === "order" && d.status === "confirmed" && <OrderStock tid={s.team.id} orderId={d.id} canMake={s.can("production", "create")} />}
          {(live || pair || error) && <Card title="Next steps">
            <div className="stack" style={{ gap: 10 }}>
              {d.kind === "invoice" && live && d.outstanding > 0 && s.can("payments", "create") && <Btn onClick={() => setPay(d)}>Receive payment</Btn>}
              {d.kind === "bill" && live && d.outstanding > 0 && s.can("payments", "create") && <Btn onClick={() => setPay(d)}>Pay supplier</Btn>}
              {noteKind && live && refundable > 0 && s.can("payments", "create") && <Btn onClick={() => setRefunding(true)}>{noteKind === "credit_note" ? "Refund the customer" : "Record refund from supplier"} {rs(refundable)}</Btn>}
              {d.kind === "invoice" && live && <EwayAction canCreate={s.can("sales", "create")} row={ewayBy[d.number]} busy={ewayBusy} onCreate={() => void createEway(d.id)} />}
              {d.kind === "invoice" && live && s.can("sales", "create") && <LinkBtn kind="secondary" href={`/app/credit-notes/new?invoice=${d.id}`}>Make sale return</LinkBtn>}
              {d.kind === "bill" && live && s.can("purchase", "create") && <LinkBtn kind="secondary" href={`/app/debit-notes/new?bill=${d.id}`}>Make purchase return</LinkBtn>}
              {d.kind === "quotation" && d.status === "draft" && s.can("sales", "create") && <><Btn className="dv-hide-phone" busy={busy} disabled={!godownId} onClick={() => void orderAndInvoice()}>Convert to order and bill</Btn></>}
              {d.kind === "order" && d.status === "confirmed" && s.can("sales", "create") && godowns.length > 1 && <Sel label="Goods leave from" value={godownId} onChange={(e) => setGodown(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
              {d.kind === "order" && d.status === "confirmed" && s.can("sales", "create") && <Btn className="dv-hide-phone" busy={busy} disabled={!godownId} onClick={() => void invoiceHere()}>Bill and deliver{d.chPercent && s.team.ch ? " (GST bill and CH bill)" : ""}</Btn>}
              {d.kind === "order" && d.status === "confirmed" && s.can("sales", "edit") && (d.fulfil === "ready" && !d.related.some((x) => x.kind === "invoice" && x.status !== "cancelled") ? <p className="hint" style={{ margin: 0 }}>Make the bill before marking this order delivered.</p> : <Btn kind="secondary" busy={busy} onClick={() => void run(() => sales.fulfil(s.team.id, d.id, d.fulfil === "delivered" ? "to_pack" : d.fulfil === "ready" ? "delivered" : "ready"))}>{d.fulfil === "delivered" ? "Undo delivered" : d.fulfil === "ready" ? "Mark delivered" : "Mark packed, ready to ship"}</Btn>)}
              {d.kind === "order" && linked && <>
                {linked.outstanding > 0 && s.can("payments", "create") && <Btn onClick={() => setPay(linked)}>Receive payment {rs(linked.outstanding)}</Btn>}
                <EwayAction canCreate={s.can("sales", "create")} row={ewayBy[linked.number]} busy={ewayBusy} onCreate={() => void createEway(linked.id)} />
                <LinkBtn kind="secondary" href={`/app/invoices/${linked.id}/print`}>Print bill {linked.number}</LinkBtn>
                <Link className="btn ghost" href={`/app/invoices/${linked.id}`}>Open bill</Link>
              </>}
              {live && !(d.kind === "order" && invId) && s.can(bill || d.kind === "debit_note" ? "purchase" : "sales", "delete") && <Btn kind="danger" className="dv-hide-phone" onClick={() => setCancel(true)}>Cancel {one.toLowerCase()}</Btn>}
              {pair && <>
                {pair.status === "confirmed" && pair.outstanding > 0 && s.can("payments", "create") && <Btn onClick={() => setPay(pair)}>Receive payment on CH bill {rs(pair.outstanding)}</Btn>}
                <Link className="btn ghost" href={`/app/invoices/${pair.id}`}>Open the CH bill {pair.number}</Link>
              </>}
              {taxWarning && <p className="err" role="status" style={{ margin: 0 }}>{taxWarning}</p>}
              {error && <p className="err" role="alert" style={{ margin: 0 }}>{error}</p>}
            </div>
          </Card>}
          <OrderDispatch d={d} godownId={godownId} onDone={() => void load()} />
          <Card title="Status"><div className="sl-rows">{status.map(([k, v]) => <div className="tr" key={k}><span>{k}</span><strong>{v}</strong></div>)}</div></Card>
          {(d.kind === "quotation" || d.kind === "order") && d.chPercent && s.team.ch ? (() => { const sp = splitAmount(d.subtotal, d.chPercent), gstBill = r2(sp.gst + d.tax * (sp.gst / (d.subtotal || 1))); return (
            <Card title="Two bills" sub={`${100 - d.chPercent}% GST and ${d.chPercent}% CH`}><div className="sl-rows">
              <div className="tr"><span>GST bill (with tax)</span><strong data-testid="gst-bill">{rs2(gstBill)}</strong></div>
              <div className="tr"><span>CH bill (no tax)</span><strong data-testid="ch-bill">{rs2(sp.ch)}</strong></div>
              <p className="hint" style={{ margin: 0 }}>Making the bill creates the GST bill and its CH bill together. Each can be paid on its own.</p></div></Card>); })() : null}
          {d.payments.length > 0 && <Card title={bill ? "Payments made" : "Payments received"}><div className="sl-rows">{d.payments.map((x) => <div className="tr" key={x.id}><Link href={`/app/payments/${x.id}`}>{x.number} · {fmtDay(x.date)} · {x.mode === "upi" ? "UPI" : x.mode === "bank" ? "Bank transfer" : x.mode.charAt(0).toUpperCase() + x.mode.slice(1)}</Link><strong>{rs(x.amount)}</strong></div>)}</div></Card>}
          {d.kind === "invoice" && Object.values(d.credited).some((n) => n > 0) && (
            <Card title="Goods returned">
              <div className="sl-rows">
                {d.lines.filter((l) => (d.credited[l.variantId] ?? 0) > 0).map((l) => <div className="tr" key={l.id}><span>{l.name}, {[l.colour, l.size].filter(Boolean).join(" ")}</span><strong>{d.credited[l.variantId]} of {l.qty} returned</strong></div>)}
                {d.related.filter((x) => x.kind === "credit_note" && x.status !== "cancelled").map((x) => <div className="tr" key={x.id}><Link href={`/app/credit-notes/${x.id}`}>Sale return {x.number}</Link><span>{rs(x.total)}</span></div>)}
              </div>
            </Card>)}
          <Attachments tid={s.team.id} kind="sales_doc" entityId={d.id} canEdit={s.can("sales", "edit")} />
          {s.can("settings", "view") && <History id={d.id} tid={s.team.id} />}
          <Card title="Who is on this document"><div className="sl-rows">
            <div className="tr"><span>{d.kind === "bill" || d.kind === "debit_note" ? "Supplier" : "Customer"}</span><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></div>
            {d.agentId && <div className="tr"><span>Agent</span><Link href={`/app/agents/${d.agentId}`}>{d.agentName ?? "Agent"}</Link></div>}
            {d.transporterName && <div className="tr"><span>Transporter</span><Link href="/app/transporters">{d.transporterName}{d.lrNo ? ` · LR ${d.lrNo}` : ""}</Link></div>}
            {!d.transporterName && d.lrNo && <div className="tr"><span>LR number</span><strong>{d.lrNo}</strong></div>}
            {d.vehicleNo && <div className="tr"><span>Vehicle</span><strong>{d.vehicleNo}</strong></div>}
            {d.dispatchedOn && <div className="tr"><span>Sent on</span><strong>{fmtDay(d.dispatchedOn, true)}</strong></div>}
            {(d.kind === "order" || d.kind === "invoice") && d.status !== "draft" && <DocChallans key={d.id} d={d} />}
            <DispatchEdit key={`${d.id}:${d.lrNo}:${d.vehicleNo}:${d.transporterId}`} d={d} onSaved={() => void load()} />
          </div></Card>
          {(d.purchaseOrders?.length ?? 0) > 0 && <Card title="Made from"><div className="sl-rows">{d.purchaseOrders!.map((x) => <div className="tr" key={x.id}><Link href={`/app/purchase-orders/${x.id}`}>Purchase order {x.number}</Link></div>)}</div></Card>}
          {d.related.length > 0 && <Card title="Linked documents"><div className="sl-rows">{d.related.map((x) => <div className="tr" key={x.id}><Link href={`${NAME[x.kind][2]}/${x.id}`}>{NAME[x.kind][0]} {x.number}{x.status === "cancelled" ? " (cancelled)" : ""}</Link><span>{rs(x.total)}</span></div>)}{(d.kind === "invoice" || d.kind === "quotation") && (d.kind === "invoice" ? d.parentId : d.related.find((x) => x.kind === "order")?.id) ? <OrderLinks tid={s.team.id} orderId={(d.kind === "invoice" ? d.parentId : d.related.find((x) => x.kind === "order")?.id)!} /> : null}{d.kind === "order" && <OrderLinks tid={s.team.id} orderId={d.id} />}</div></Card>}
        </div>
      </div>
      {pay && <QuickPay d={pay} onClose={() => setPay(null)} onDone={() => { setPairTick((n) => n + 1); void load(); if (linked) void sales.get(s.team.id, linked.id).then(setLinked, () => undefined); }} />}
      {refunding && <QuickPay d={d} refund={refundable} onClose={() => setRefunding(false)} onDone={() => { loadRefundable(); void load(); }} />}
      {noEdit && (
        <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setNoEdit(false); }}>
          <div className="mdl" role="dialog" aria-modal="true" aria-label="This bill cannot be changed">
            <div className="mdl-h"><h2>This bill cannot be changed</h2><button type="button" className="iconbtn" aria-label="Close" onClick={() => setNoEdit(false)}><Ico n="close" /></button></div>
            <div className="mdl-b"><p style={{ margin: 0 }}>{d.editBlock}</p></div>
            <div className="mdl-f"><Btn onClick={() => setNoEdit(false)}>OK</Btn></div>
          </div>
        </div>)}
      {share && <Share d={d} onClose={() => setShare(false)} />}
      {cancel && <CancelDialog doc={d} label={one.toLowerCase()} onClose={() => setCancel(false)} onDone={() => void load()} />}
    </>
  );
}
export function DocView({ kind }: { kind: DocKind }) { return <Suspense><Inner kind={kind} /></Suspense>; }

/** The print page: the GST document and, for a split sale, its CH bill on the next page. The browser's Print also saves PDF. */
export function DocPrint() { return <Suspense><PrintInner /></Suspense>; }
function PrintInner() {
  const { id } = useParams<{ id: string }>();
  const q = useSearchParams(), auto = q.get("auto") === "1", rcpt = q.get("receipt") === "1"; // receipt=1: a narrow 80 mm counter receipt
  const s = useSession();
  const [docs, setDocs] = useState<SalesDoc[] | null>(null); const [co, setCo] = useState<Company | null>(null), [br, setBr] = useState<Prefs["branding"] | null>(null);
  useEffect(() => {
    void (async () => {
      const pp = await settings.printProfile(s.team.id).catch(() => null);
      setCo(pp?.company ?? null); setBr(pp?.branding ?? null);
      const many = (q.get("ids") ?? "").split(",").filter((x) => /^[0-9a-f-]{36}$/i.test(x)).slice(0, 50);
      if (many.length > 1) {
        const got = await Promise.all(many.map((x) => sales.get(s.team.id, x).catch(() => sales.getBill(s.team.id, x).catch(() => null))));
        setDocs(got.filter((x): x is SalesDoc => !!x)); return;
      }
      let d: SalesDoc;
      try { d = await sales.get(s.team.id, id); } catch { d = await sales.getBill(s.team.id, id); }
      const pair = d.pairId && s.team.ch ? await sales.get(s.team.id, d.pairId).catch(() => null) : null;
      setDocs(pair ? (d.book === "gst" ? [d, pair] : [pair, d]) : [d]);
    })();
  }, [s.team.id, s.team.ch, id, q]);
  // The paper chosen in Settings > Logo and print look: A4, A5, or the narrow 3 inch counter receipt (also ?receipt=1).
  const size = paperOf(br?.invoicePaper), narrow = rcpt || size === "3 inch";
  const root = useRef<HTMLDivElement>(null), [roll, setRoll] = useState(0); // the receipt page length in mm: the tallest receipt plus its margins
  useEffect(() => {
    if (!docs || !narrow) return;
    let live = true;
    void document.fonts.ready.then(() => {
      const h = Math.max(0, ...[...(root.current?.querySelectorAll<HTMLElement>(".print-page") ?? [])].map((x) => x.getBoundingClientRect().height));
      if (live) setRoll(Math.max(90, Math.ceil((h * 25.4) / 96) + 10)); // never shorter than it is wide, or printers turn it sideways
    });
    return () => { live = false; };
  }, [docs, narrow, co]);
  const ready = !!docs && (!narrow || roll > 0);
  useEffect(() => { if (ready && auto) { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [ready, auto]);
  if (!docs) return <SkelBlock />;
  return (
    <div ref={root} className={`print-root${narrow ? " rcpt" : ""}`}>
      {narrow && roll > 0 && <style>{`@page{size:80mm ${roll}mm;margin:3mm;@bottom-right{content:none}}`}</style>}
      {size === "A5" && !narrow && <style>{"@page{size:A5;margin:8mm}"}</style>}
      <p className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Btn onClick={() => window.print()} icon="print">Print</Btn><Btn kind="secondary" onClick={() => void paperToPdf([...document.querySelectorAll<HTMLElement>(".sl-inv")]).then((b) => downloadBlob(b, pdfName(docs[0]!)))}>Download PDF</Btn>{q.get("pos") === "1" && <Link className="btn" href="/app/pos">Next bill</Link>}<a className="btn secondary" href={rcpt ? "?" : "?receipt=1"}>{rcpt ? "Full page (A4)" : "Receipt (80 mm)"}</a></p>
      {docs.map((d) => <div key={d.id} className="print-page">{narrow && d.kind === "invoice" ? <Receipt d={d} co={co} /> : <Paper d={d} co={co} br={br} />}</div>)}
    </div>
  );
}
