"use client";
import JsBarcode from "jsbarcode";
import QRCode from "qrcode";
import { useEffect, useRef, useState } from "react";

/** EAN-13 when the value is 13 digits, otherwise Code 128. Drawn as SVG so it prints sharp at any size. */
export function Barcode({ code, format, height = 28, width = 1.4, fontSize = 10, text = true }: { code: string; format?: "EAN13" | "CODE128"; height?: number; width?: number; fontSize?: number; text?: boolean }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    try { JsBarcode(ref.current, code, { format: format ?? (/^\d{13}$/.test(code) ? "EAN13" : "CODE128"), height, fontSize, margin: 0, width, displayValue: text }); } catch { /* invalid value: leave empty */ }
  }, [code, format, height, width, fontSize, text]);
  return <svg ref={ref} role="img" aria-label={`Barcode ${code}`} className="bcsvg" />;
}

export function Qr({ code, size = 80 }: { code: string; size?: number }) {
  const [svg, setSvg] = useState("");
  useEffect(() => { let on = true; void QRCode.toString(code, { type: "svg", margin: 0, width: size }).then((s) => { if (on) setSvg(s); }); return () => { on = false; }; }, [code, size]);
  return <span className="qrsvg" role="img" aria-label={`QR code ${code}`} style={{ width: size, height: size }} dangerouslySetInnerHTML={{ __html: svg }} />;
}
