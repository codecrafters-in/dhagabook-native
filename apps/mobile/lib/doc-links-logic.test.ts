import { describe, expect, it } from "vitest";
import { chainOf, docHref, docName, orderIdOf } from "./doc-links-logic";

const doc = (id: string, kind: string, related: unknown[] = [], x = {}) => ({ id, kind, book: "gst", number: id, status: "confirmed", total: 1, parentId: null, related, ...x }) as never;
const Q = doc("Q", "quotation"), O = doc("O", "order"), I = doc("I", "invoice"), CN = doc("CN", "credit_note");
const ids = (l: { id: string }[]) => l.map((x) => x.id);

describe("linked documents", () => {
  it("a quote shows its order and the invoice made from it", () => {
    const q = doc("Q", "quotation", [O]);
    expect(orderIdOf(q)).toBe("O");
    expect(ids(chainOf(q, doc("O", "order", [Q, I])))).toEqual(["O", "I"]);
  });
  it("an invoice shows the quote, the order and its own credit note", () => {
    expect(ids(chainOf(doc("I", "invoice", [CN, O]), doc("O", "order", [Q, I])))).toEqual(["Q", "O", "CN"]);
  });
  it("prefers the order that is not cancelled, and a plain invoice has none", () => {
    expect(orderIdOf(doc("Q", "quotation", [doc("X", "order", [], { status: "cancelled" }), O]))).toBe("O");
    expect(orderIdOf(I)).toBeNull();
    expect(chainOf(I, null)).toEqual([]);
  });
  it("opens each kind on its own page", () => {
    expect([Q, CN, doc("B", "bill"), doc("D", "debit_note")].map(docHref)).toEqual(["/invoice/Q", "/credit-notes/CN", "/purchase/B", "/purchase/debit-notes/D"]);
    expect(docName(doc("C", "invoice", [], { book: "ch" }))).toBe("CH bill");
  });
});
