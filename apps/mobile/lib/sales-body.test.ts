import { describe, expect, it } from "vitest";
import { addLine, clearCart, getCart, patchCart, patchLine, setKind, setParty } from "./cart";
import { buildDocBody, cartCharges, cartBillDisc, cartDue, cartTerms, dispatchBody } from "./sales-body";

const line = (id = "a") => ({ variantId: id, label: id, taxPct: 5 });

describe("sales body", () => {
  it("builds the bill the way the web form does", () => {
    clearCart(); setParty({ id: "p", name: "P" });
    addLine(line(), 10, 100); addLine(line("b"), 0, 50);
    patchLine("a", { discPct: 10 });
    patchCart({ date: "2026-12-14", termsDays: "30", lrNo: " LR7 ", place: "27", agentId: "ag", agentPct: 2, transporterId: "tr" });
    const b = buildDocBody(getCart(), "p", "g");
    expect(b).toMatchObject({ partyId: "p", godownId: "g", book: "gst", termsDays: 30, placeOfSupply: "27", agentId: "ag", agentCommissionPct: 2, transporterId: "tr", lrNo: "LR7", charges: [], date: "2026-12-14" });
    expect(b.lines).toEqual([{ variantId: "a", qty: 10, rate: 100, taxPct: 5, discPct: 10, cessPct: 0 }]);
    expect(cartDue(getCart())).toBe("2027-01-13");
  });
  it("folds the bill discount into every line", () => {
    clearCart(); setParty({ id: "p", name: "P" });
    addLine(line(), 10, 100);
    patchCart({ billDisc: "10", billDiscMode: "pct" });
    expect((buildDocBody(getCart(), "p", "g").lines as { discPct: number }[])[0]?.discPct).toBe(10);
    patchCart({ billDisc: "50", billDiscMode: "amt" });
    expect(cartBillDisc(getCart())).toBe(5);
  });
  it("an estimate carries a valid-till date and no godown", () => {
    clearCart(); setParty({ id: "p", name: "P" }); addLine(line(), 1, 10); setKind("quotation");
    patchCart({ date: "2026-12-14" });
    const b = buildDocBody(getCart(), "p");
    expect(b).toMatchObject({ kind: "quotation", validTill: "2026-12-21" });
    expect(b).not.toHaveProperty("godownId");
  });
  it("a purchase takes its credit days from the due date", () => {
    clearCart(); setKind("bill");
    patchCart({ date: "2026-12-01", dueDate: "2026-12-31", vendorBillNo: "V-9" });
    expect(cartTerms(getCart())).toBe(30);
    clearCart();
  });
  it("dispatch details are only sent when something was entered", () => {
    clearCart();
    expect(dispatchBody(getCart())).toBeNull();
    patchCart({ vehicleNo: "GJ05AB1234", bales: "12", freightTerms: "paid", transporterId: "tr", lrNo: "L1" });
    expect(dispatchBody(getCart())).toEqual({ transporterId: "tr", lrNo: "L1", vehicleNo: "GJ05AB1234", dispatchedOn: null, bales: 12, freightTerms: "paid" });
    clearCart();
  });
  it("sends charges, TCS, supply type and reverse charge like the web form", () => {
    clearCart(); setParty({ id: "p", name: "P" }); addLine(line(), 1, 100);
    patchCart({ charges: [{ label: " Freight ", amount: "50", taxPct: 18 }, { label: "", amount: "9", taxPct: 18 }], tcsPct: "0.1", supplyType: "sez_with_tax" });
    expect(cartCharges(getCart())).toEqual([{ label: "Freight", sac: "", amount: 50, taxPct: 18 }]);
    expect(buildDocBody(getCart(), "p", "g")).toMatchObject({ charges: [{ label: "Freight", sac: "", amount: 50, taxPct: 18 }], tcsPct: 0.1, supplyType: "sez_with_tax" });
    setKind("bill"); patchCart({ rcm: true });
    expect(buildDocBody(getCart(), "p", "g")).toMatchObject({ reverseCharge: true });
    expect(buildDocBody(getCart(), "p", "g")).not.toHaveProperty("supplyType");
    clearCart();
  });
});
