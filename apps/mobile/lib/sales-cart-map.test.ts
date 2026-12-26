import { describe, expect, it } from "vitest";
import type { DraftInfo, SalesDoc, SalesItem } from "@dhagabook/shared";
import { cartFromDoc, cartFromDraft } from "./sales-cart-map";

const doc = { id: "d1", kind: "invoice", partyId: "p", partyName: "P", partyPhone: "9", note: "n", date: "2026-11-01", termsDays: 30, placeOfSupply: "27", agentId: "a", agentName: "A", agentCommissionPct: 2, transporterId: "t", transporterName: "T", lrNo: "L", vendorBillNo: "", validTill: null, godownId: "g", charges: [{ label: "Freight", amount: 50, taxPct: 18 }], tcsPct: 0, lines: [{ variantId: "v", label: "X", name: "Poplin", qty: 3, rate: 100, discPct: 5, taxPct: 5, colour: "Red", size: "44", designNo: "P", unit: "m" }] } as unknown as SalesDoc;

describe("cart from a saved document", () => {
  it("a duplicate gets today's date and no edit id", () => {
    const c = cartFromDoc(doc, { edit: false, today: "2026-12-14" });
    expect(c).toMatchObject({ kind: "invoice", date: "2026-12-14", editId: "", termsDays: "30", dueDate: "2027-01-13", place: "27", agentPct: 2, lrNo: "L" });
    expect(c.lines?.[0]).toMatchObject({ qty: 3, discPct: 5, name: "Poplin" });
    expect(c.charges).toEqual([{ label: "Freight", amount: "50", taxPct: 18 }]);
  });
  it("an edit keeps the date and remembers the document", () => {
    expect(cartFromDoc(doc, { edit: true, today: "2026-12-14" })).toMatchObject({ date: "2026-11-01", editId: "d1" });
  });
  it("an edit of a bill saved without credit days keeps its due date", () => {
    const d = { ...doc, termsDays: null, dueDate: "2026-11-16" } as SalesDoc;
    expect(cartFromDoc(d, { edit: true, today: "2026-12-14" })).toMatchObject({ termsDays: "15", dueDate: "2026-11-16" });
    expect(cartFromDoc(d, { edit: false, today: "2026-12-14" })).toMatchObject({ termsDays: "0", dueDate: "2026-12-14" });
  });
});

describe("cart from a draft", () => {
  it("fills names from the item list", () => {
    const d = { id: "dr", kind: "invoice", partyId: "p", partyName: "P", note: "", date: "2026-12-01", termsDays: 0, lines: [{ variantId: "v", qty: 2, rate: 10, taxPct: 5, discPct: 0 }, { variantId: "z", qty: 1, rate: 5, taxPct: 0, discPct: 0 }], charges: [] } as unknown as DraftInfo;
    const c = cartFromDraft(d, [{ variantId: "v", label: "L", name: "Poplin", colour: "Red", size: "", designNo: "P1", unit: "m" } as SalesItem], "2026-12-14");
    expect(c.draftId).toBe("dr");
    expect(c.date).toBe("2026-12-01");
    expect(c.lines?.map((l) => l.name)).toEqual(["Poplin", "Item"]);
  });
});
