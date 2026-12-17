import JsBarcode from "jsbarcode";
import QRCode from "qrcode";

export type LabelMode = "barcode" | "qr";
export interface LabelItem { variantId: string; name: string; designNo: string; colour: string; size: string; sku: string; ean13: string; price: number; unit: string; count: number }
export const LABEL_SIZES: Record<LabelMode, string[]> = { barcode: ["50 x 25 mm", "38 x 38 mm", "75 x 50 mm"], qr: ["50 x 30 mm", "38 x 38 mm", "75 x 50 mm"] };
export const PAPERS = [["A4 sheet, 3 across", 3], ["A4 sheet, 4 across", 4], ["A4 sheet, 2 across", 2], ["Roll, 1 across", 1]] as const;
export const SHOW_KEYS = ["Product name", "Color", "Width", "Price per meter", "Company name", "Product code"] as const;
export type ShowKey = (typeof SHOW_KEYS)[number];
export const defaultShow = (): Record<ShowKey, boolean> => ({ "Product name": true, Color: true, Width: true, "Price per meter": true, "Company name": true, "Product code": false });

export const sizeMm = (size: string): [number, number] => { const [w, h] = (size.match(/\d+/g) ?? ["50", "25"]).map(Number); return [w ?? 50, h ?? 25]; };
export const isRoll = (paper: string) => paper.startsWith("Roll");
export const acrossOf = (paper: string) => PAPERS.find(([p]) => p === paper)?.[1] ?? 3;
/** Labels that fit on one A4 sheet (277 mm usable height). */
export const perSheet = (paper: string, size: string): number => (isRoll(paper) ? 0 : acrossOf(paper) * Math.max(1, Math.floor(277 / sizeMm(size)[1])));
export const totalLabels = (items: LabelItem[]): number => items.reduce((n, i) => n + i.count, 0);

/** Slots per page: a roll has one label per page; a sheet skips `start - 1` used labels on the first page. */
export function paginate<T>(flat: T[], paper: string, size: string, start: number): (T | null)[][] {
  const roll = isRoll(paper);
  const slots: (T | null)[] = roll ? flat : [...Array.from({ length: Math.max(0, start - 1) }, () => null), ...flat];
  const per = roll ? 1 : Math.max(1, perSheet(paper, size));
  return Array.from({ length: Math.ceil(slots.length / per) }, (_, i) => slots.slice(i * per, i * per + per));
}
export const flatten = (items: LabelItem[]): LabelItem[] => items.flatMap((i) => Array.from({ length: i.count }, () => i));

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const rs = (n: number) => `Rs ${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n)}`;

/** Code 128 / EAN-13 bars as SVG rects (no DOM needed). */
export function barcodeSvg(code: string, wMm: number, hMm: number, ean: boolean): string {
  const enc: { encodings?: { data: string }[] } = {};
  try { JsBarcode(enc, code, { format: ean && /^\d{13}$/.test(code) ? "EAN13" : "CODE128", margin: 0, displayValue: false }); } catch { return ""; }
  const bits = (enc.encodings ?? []).map((e) => e.data).join("");
  if (!bits) return "";
  let rects = "";
  for (let i = 0; i < bits.length; ) { if (bits[i] === "1") { let j = i; while (bits[j] === "1") j++; rects += `<rect x="${i}" y="0" width="${j - i}" height="1"/>`; i = j; } else i++; }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${bits.length} 1" preserveAspectRatio="none" width="${wMm}mm" height="${hMm}mm" fill="#000">${rects}</svg>`;
}

/** QR as SVG (same library as the web label studio). */
export function qrSvg(code: string, mm: number): string {
  let q: ReturnType<typeof QRCode.create>;
  try { q = QRCode.create(code, { errorCorrectionLevel: "M" }); } catch { return ""; }
  const n = q.modules.size; let r = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.modules.get(x, y)) r += `<rect x="${x}" y="${y}" width="1" height="1"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" width="${mm}mm" height="${mm}mm" fill="#000" shape-rendering="crispEdges">${r}</svg>`;
}

export interface LabelOpts { mode: LabelMode; size: string; code: "CODE128" | "EAN13"; show: Record<ShowKey, boolean>; company: string }

/** One label as HTML, sized in mm. */
export function labelHtml(i: LabelItem, o: LabelOpts): string {
  const [w, h] = sizeMm(o.size);
  const sub = [o.show["Product code"] && i.designNo, o.show.Color && i.colour, o.show.Width && i.size].filter(Boolean).join(" · ");
  const value = o.mode === "qr" ? i.sku : o.code === "EAN13" ? i.ean13 : i.sku;
  const codeH = Math.max(6, h - 13);
  const art = o.mode === "qr" ? qrSvg(value, Math.max(10, h - 11)) : barcodeSvg(value, w - 6, codeH, o.code === "EAN13");
  return `<div class="l" style="width:${w}mm;height:${h}mm"><div class="t"><div class="n">${o.show["Product name"] ? `<b>${esc(i.name)}</b>` : ""}<span>${esc(sub)}</span></div>${o.show["Price per meter"] ? `<b>${esc(rs(i.price))}</b>` : ""}</div><div class="c">${art}</div><div class="v">${esc(value)}</div>${o.show["Company name"] ? `<div class="co">${esc(o.company)}</div>` : ""}</div>`;
}

/** The whole print document: A4 pages with the grid, or one label per page for a roll. */
export function labelsDocument(items: LabelItem[], paper: string, start: number, o: LabelOpts): string {
  const [w, h] = sizeMm(o.size);
  const roll = isRoll(paper), across = acrossOf(paper);
  const pages = paginate(flatten(items), paper, o.size, start);
  const pw = roll ? w : 210, ph = roll ? h : 297;
  const css = `@page{size:${pw}mm ${ph}mm;margin:0}*{box-sizing:border-box}body{margin:0;font-family:Arial,sans-serif;color:#000}.p{width:${pw}mm;height:${ph}mm;padding-top:${roll ? 0 : 10}mm;display:grid;grid-template-columns:repeat(${roll ? 1 : across},${w}mm);grid-auto-rows:${h}mm;page-break-after:always;overflow:hidden}.l{padding:1.5mm 2mm;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;font-size:8pt}.t{display:flex;justify-content:space-between;gap:2mm;line-height:1.15}.n{display:flex;flex-direction:column;min-width:0}.n b{font-size:9pt}.n span{font-size:7pt}.c{display:flex;justify-content:center;align-items:center;flex:1}.v{text-align:center;font-size:7pt;letter-spacing:.5px}.co{text-align:center;font-size:6pt;color:#444}`;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body>${pages.map((pg) => `<div class="p">${pg.map((i) => (i ? labelHtml(i, o) : `<div style="width:${w}mm;height:${h}mm"></div>`)).join("")}</div>`).join("")}</body></html>`;
}
