import { describe, expect, it } from "vitest";
import { pdfFileName, pdfPath, toBase64 } from "./sales-pdf-util";

describe("pdf helpers", () => {
  it("encodes base64 like the standard", () => {
    const enc = (s: string) => toBase64(new TextEncoder().encode(s).buffer as ArrayBuffer);
    expect(enc("")).toBe("");
    expect(enc("f")).toBe("Zg==");
    expect(enc("fo")).toBe("Zm8=");
    expect(enc("foo")).toBe("Zm9v");
    expect(enc("%PDF-1.3")).toBe(Buffer.from("%PDF-1.3").toString("base64"));
  });
  it("names the file after the number", () => {
    expect(pdfFileName("FT/26-27/0096")).toBe("FT-26-27-0096.pdf");
    expect(pdfFileName("")).toBe("document.pdf");
  });
  it("uses the purchase route for bills", () => {
    expect(pdfPath("x", false)).toBe("/sales/docs/x/pdf");
    expect(pdfPath("x", true)).toBe("/purchase/docs/x/pdf");
  });
});
