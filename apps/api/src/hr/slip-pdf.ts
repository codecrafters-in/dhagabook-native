import { jsPDF } from "jspdf";
import { slipLines, slipMonth, type Company, type PayrollRow } from "@dhagabook/shared";

const money = (n: number): string => `Rs. ${new Intl.NumberFormat("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** A one-page A4 salary slip, in the same plain style as the bill PDF. */
export function slipPdf(r: PayrollRow, month: string, co: Company): Buffer {
  const pdf = new jsPDF({ unit: "mm", format: "a4", orientation: "portrait" }), M = 20, R = 190;
  let y = 24;
  const text = (s: string, x: number, size: number, bold = false, right = false) => { pdf.setFont("helvetica", bold ? "bold" : "normal"); pdf.setFontSize(size); pdf.text(s, x, y, { align: right ? "right" : "left" }); };
  const rule = () => { pdf.setDrawColor(190); pdf.line(M, y, R, y); };
  const wrap = (s: string, w: number) => pdf.splitTextToSize(s, w) as string[];
  text("SALARY SLIP", R, 13, true, true);
  for (const l of wrap(co.legalName || co.tradeName || "Company", 110)) { text(l, M, 15, true); y += 6; }
  pdf.setFontSize(9);
  for (const l of wrap([co.address, [co.city, co.pincode].filter(Boolean).join(" "), co.state].filter(Boolean).join(", "), 110)) { text(l, M, 9); y += 4.2; }
  if (co.phone) { text(`Phone: ${co.phone}`, M, 9); y += 4.2; }
  y += 2; rule(); y += 9;
  text(r.name, M, 13, true); text(slipMonth(month), R, 11, true, true); y += 4;
  if (r.leftOn) { y += 2; text(`Last working day ${r.leftOn.split("-").reverse().join("/")}`, M, 9); y += 3; }
  y += 4; rule(); y += 8;
  for (const [k, v] of slipLines(r, money)) {
    const net = k === "Net pay";
    if (net) { pdf.setFillColor(232, 242, 236); pdf.rect(M, y - 6, R - M, 9, "F"); }
    text(k, M + 2, net ? 12 : 10.5, net); text(v, R - 2, net ? 12 : 10.5, net, true); y += net ? 10 : 8;
  }
  y += 30; pdf.setDrawColor(120); pdf.line(M, y, M + 55, y); pdf.line(R - 55, y, R, y); y += 5;
  text("Employee signature", M, 9); text("For the company", R, 9, false, true);
  return Buffer.from(pdf.output("arraybuffer"));
}
