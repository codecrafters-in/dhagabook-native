const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
/** Base64 of some bytes (the WhatsApp upload takes the PDF as base64). */
export function toBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let out = "";
  for (let i = 0; i < b.length; i += 3) {
    const n = ((b[i] ?? 0) << 16) | ((b[i + 1] ?? 0) << 8) | (b[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < b.length ? B64[(n >> 6) & 63]! : "=") + (i + 2 < b.length ? B64[n & 63]! : "=");
  }
  return out;
}

/** A safe file name for a document number, like "FT-26-27-0096.pdf". */
export const pdfFileName = (number: string, fallback = "document"): string => `${(number || fallback).replace(/[^\w.-]+/g, "-")}.pdf`;

/** The API path of a document's PDF: sales documents and purchase bills have their own route, the PDF is the same. */
export const pdfPath = (id: string, bill: boolean): string => `${bill ? "/purchase" : "/sales"}/docs/${id}/pdf`;

