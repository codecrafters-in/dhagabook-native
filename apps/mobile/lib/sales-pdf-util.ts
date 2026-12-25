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


/** Base64 to bytes (a data URL prefix must be cut off first). */
export function fromBase64(s: string): Uint8Array {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", at = new Uint8Array(128);
  for (let i = 0; i < 64; i++) at[abc.charCodeAt(i)] = i;
  const text = s.replace(/[\s=]+/g, ""), out = new Uint8Array(Math.floor((text.length * 3) / 4));
  for (let i = 0, n = 0; i < text.length; i += 4) {
    const v = (at[text.charCodeAt(i)]! << 18) | ((at[text.charCodeAt(i + 1)] ?? 0) << 12) | ((at[text.charCodeAt(i + 2)] ?? 0) << 6) | (at[text.charCodeAt(i + 3)] ?? 0);
    if (n < out.length) out[n++] = v >> 16; if (n < out.length) out[n++] = (v >> 8) & 255; if (n < out.length) out[n++] = v & 255;
  }
  return out;
}
