import { jsPDF } from "jspdf";
import { paperRows, type Company, type SalesDoc } from "@dhagabook/shared";

const TITLE: Record<string, string> = { invoice: "TAX INVOICE", bill: "PURCHASE BILL", quotation: "ESTIMATE", order: "SALES ORDER", credit_note: "CREDIT NOTE", debit_note: "DEBIT NOTE" };
const money = (n: number): string => `Rs. ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;
const qty = (n: number): string => new Intl.NumberFormat("en-IN", { maximumFractionDigits: 3 }).format(n);
const day = (iso: string | null | undefined): string => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? ""); return m ? `${m[3]}-${m[2]}-${m[1]}` : ""; };

/** File name for a document PDF: the number with anything unsafe turned into a dash. */
export const docPdfName = (d: Pick<SalesDoc, "number" | "kind">): string => `${(d.number || d.kind).replace(/[^\w.-]+/g, "-")}.pdf`;

/**
 * A plain A4 PDF of one sales or purchase document: company, party, items, tax split, totals and bank details.
 * Text only (standard fonts), so it is small and the same on every phone. Used by the mobile app to download and share.
 */
export function docPdf(d: SalesDoc, co: Company): Buffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" });
  const W = 210, M = 12, R = W - M;
  let y = M;
  const text = (s: string, x: number, size = 9, opts: { bold?: boolean; align?: "left" | "right" | "center" } = {}) => {
    pdf.setFont("helvetica", opts.bold ? "bold" : "normal"); pdf.setFontSize(size);
    pdf.text(s, x, y, { align: opts.align ?? "left" });
  };
  const wrap = (s: string, w: number): string[] => pdf.splitTextToSize(s, w) as string[];
  const rule = () => { pdf.setDrawColor(190); pdf.line(M, y, R, y); };
  const room = (h: number) => { if (y + h > 285) { pdf.addPage(); y = M; head(); } };

  const cols = { n: M, item: M + 7, hsn: 98, qty: 122, rate: 142, disc: 158, tax: 172, amt: R };
  const head = () => {
    pdf.setFillColor(243, 244, 246); pdf.rect(M, y - 4, R - M, 6.5, "F");
    text("#", cols.n, 8, { bold: true }); text("Item", cols.item, 8, { bold: true }); text("HSN", cols.hsn, 8, { bold: true });
    text("Qty", cols.qty, 8, { bold: true, align: "right" }); text("Rate", cols.rate, 8, { bold: true, align: "right" }); text("Disc%", cols.disc, 8, { bold: true, align: "right" });
    text("GST%", cols.tax, 8, { bold: true, align: "right" }); text("Amount", cols.amt, 8, { bold: true, align: "right" });
    y += 6;
  };

  // Header: company on the left, document on the right.
  const name = co.tradeName || co.legalName || "Company";
  text(name, M, 15, { bold: true });
  text(TITLE[d.kind] ?? "DOCUMENT", R, 13, { bold: true, align: "right" });
  y += 5.5;
  const addr = [co.address, [co.city, co.pincode].filter(Boolean).join(" "), co.state].filter(Boolean).join(", ");
  for (const l of wrap(addr, 100)) { text(l, M, 8.5); y += 4; }
  if (co.gstin) { text(`GSTIN: ${co.gstin}`, M, 8.5); y += 4; }
  if (co.phone) { text(`Phone: ${co.phone}`, M, 8.5); y += 4; }
  const right: [string, string][] = [["No.", d.number || "Draft"], ["Date", day(d.date)]];
  if (d.dueDate && d.kind === "invoice") right.push(["Due", day(d.dueDate)]);
  if (d.validTill) right.push(["Valid till", day(d.validTill)]);
  if (d.kind === "bill" && d.vendorBillNo) right.push(["Supplier bill no", d.vendorBillNo]);
  let ry = M + 11;
  for (const [k, v] of right) { const keep = y; y = ry; text(`${k}: ${v}`, R, 9, { align: "right", bold: k === "No." }); y = keep; ry += 4.5; }
  y = Math.max(y, ry) + 2;
  rule(); y += 5;

  // Party and transport.
  text(d.kind === "bill" ? "Supplier" : "Bill to", M, 8); y += 4.5;
  text(d.partyName, M, 11, { bold: true }); y += 4.5;
  for (const l of wrap([d.partyAddress, d.partyCity].filter(Boolean).join(", "), 90)) { text(l, M, 8.5); y += 4; }
  if (d.partyGstin) { text(`GSTIN: ${d.partyGstin}`, M, 8.5); y += 4; }
  if (d.partyPhone) { text(`Phone: ${d.partyPhone}`, M, 8.5); y += 4; }
  const side: string[] = [];
  if (d.partyDelivery) { side.push(`Ship to: ${d.partyDelivery}`); const who = [d.shipTo?.contactName, d.shipTo?.phone].filter(Boolean).join(", "); if (who) side.push(`Contact there: ${who}`); }
  if (d.placeOfSupply) side.push(`Place of supply: ${d.placeOfSupply}`);
  if (d.transporterName) side.push(`Transporter: ${d.transporterName}`);
  if (d.lrNo) side.push(`LR no.: ${d.lrNo}`);
  if (d.vehicleNo) side.push(`Vehicle: ${d.vehicleNo}`);
  if (d.bales) side.push(`Bales: ${d.bales}`);
  if (d.agentName) side.push(`Agent: ${d.agentName}`);
  if (d.irn) side.push(`IRN: ${d.irn}`);
  let sy = y - 20;
  for (const s of side.flatMap((x) => wrap(x, 85))) { const keep = y; y = Math.max(sy, M + 30); text(s, 112, 8.5); sy = y + 4; y = keep; }
  y = Math.max(y, sy) + 3;

  // Items.
  head();
  paperRows(d.lines, d.bundles).forEach((x, i) => {
    const l = x.line;
    const label = x.bundle ? `${x.bundle.name} - ${x.bundle.count} bundle${x.bundle.count > 1 ? "s" : ""}` : [l.name || l.label, [l.colour, l.size].filter(Boolean).join(" "), l.designNo].filter(Boolean).join(" - ");
    const rows = wrap(label, 74);
    room(rows.length * 4 + 3);
    text(String(i + 1), cols.n, 8.5); rows.forEach((r, k) => { const keep = y; y += k * 4; text(r, cols.item, 8.5); y = keep; });
    text(x.hsn, cols.hsn, 8.5); text(`${qty(x.qty)}${x.unit ? ` ${x.unit}` : ""}`, cols.qty, 8.5, { align: "right" });
    text(qty(x.rate), cols.rate, 8.5, { align: "right" }); text(x.disc === "0" ? "" : x.disc, cols.disc, 8.5, { align: "right" });
    text(x.tax, cols.tax, 8.5, { align: "right" }); text(qty(x.taxable), cols.amt, 8.5, { align: "right" });
    y += rows.length * 4 + 1.5;
  });
  rule(); y += 5;

  // Totals.
  room(60);
  const line = (k: string, v: string, bold = false) => { text(k, 135, bold ? 10.5 : 9, { bold }); text(v, R, bold ? 10.5 : 9, { align: "right", bold }); y += bold ? 6 : 4.8; };
  line("Taxable value", money(d.subtotal));
  for (const c of d.charges ?? []) line(c.label, money(c.amount));
  if (d.cgst) line("CGST", money(d.cgst));
  if (d.sgst) line("SGST", money(d.sgst));
  if (d.igst) line("IGST", money(d.igst));
  if (d.cess) line("Cess", money(d.cess));
  if (d.tcs) line("TCS", money(d.tcs));
  if (d.roundOff) line("Round off", money(d.roundOff));
  line("Total", money(d.total), true);
  if (d.kind === "invoice" || d.kind === "bill") {
    if (d.paid > 0) line("Paid", money(d.paid));
    if (d.outstanding > 0) line("Balance due", money(d.outstanding), true);
  }
  y += 2;
  if (d.note) { for (const l of wrap(`Note: ${d.note}`, R - M)) { room(5); text(l, M, 8.5); y += 4; } y += 2; }
  const bank = [co.bankName && `Bank: ${co.bankName}`, co.bankAccount && `A/c: ${co.bankAccount}`, co.bankIfsc && `IFSC: ${co.bankIfsc}`, co.upiId && `UPI: ${co.upiId}`].filter(Boolean) as string[];
  if (bank.length && d.kind !== "bill") { room(10); text(bank.join("   "), M, 8.5); y += 5; }
  if (d.status === "cancelled") { pdf.setTextColor(200, 30, 30); text("CANCELLED", W / 2, 40, { bold: true, align: "center" }); pdf.setTextColor(0); }
  return Buffer.from(pdf.output("arraybuffer"));
}
