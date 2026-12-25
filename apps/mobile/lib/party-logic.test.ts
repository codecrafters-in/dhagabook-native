import { describe, expect, it } from "vitest";
import { blankParty, fromGstin, gstinError, ledgerEntry, ledgerHref, partyBody, partyProblem, statementText, termLabel } from "./party-logic";

describe("party form logic", () => {
  it("checks the GSTIN like web", () => {
    expect(gstinError("")).toBe("");
    expect(gstinError("27AAA")).toBe("GSTIN has 15 characters");
    expect(gstinError("27AAPFU0939F1ZV")).toBe("");
    expect(fromGstin("27AAPFU0939F1ZV")).toEqual({ stateCode: "27", pan: "AAPFU0939F" });
    expect(fromGstin("27AAPFU0939F1ZX")).toBeNull();
  });
  it("builds the body and keeps vehicle only for transporters", () => {
    const b = partyBody(["transporter"], { ...blankParty, name: " Raj Roadways ", vehicle: "GJ05AB1234", creditLimit: "5,00,000", agentId: "" }, { openingChanged: false });
    expect(b).toMatchObject({ name: "Raj Roadways", creditLimit: 500000, agentId: null, extra: [{ label: "Vehicle number", value: "GJ05AB1234" }], opening: undefined });
    expect(partyBody(["customer"], { ...blankParty, name: "A", vehicle: "x" }, { openingChanged: true, force: true })).toMatchObject({ extra: [], force: true, opening: { amount: 0, type: "receivable", book: "gst" } });
  });
  it("explains problems", () => {
    expect(partyProblem(blankParty, [])).toMatch(/what this party/);
    expect(partyProblem({ ...blankParty, name: "A", phone: "123" }, ["customer"])).toMatch(/10 digits/);
    expect(partyProblem({ ...blankParty, name: "A", delivery: "other" }, ["customer"])).toMatch(/delivery/);
    expect(partyProblem({ ...blankParty, name: "A" }, ["customer"])).toBe("");
  });
  it("words the terms", () => { expect(termLabel(0)).toBe("Immediate"); expect(termLabel(30)).toBe("Net 30 days"); });
  it("sends the goods to the chosen address", () => {
    expect(partyBody(["customer"], { ...blankParty, name: "A", delivery: "x1" }, { openingChanged: false, deliverTo: "GIDC, Surat" }).deliveryAddress).toBe("GIDC, Surat");
    expect(partyBody(["customer"], { ...blankParty, name: "A" }, { openingChanged: false }).deliveryAddress).toBe("");
  });
  it("names ledger lines and links them", () => {
    for (const ref of ["Opening", "Opening balance"]) expect(ledgerEntry({ kind: "opening", ref })).toBe("Opening balance"); expect(ledgerEntry({ kind: "opening", ref: "OLD-1" })).toBe("Opening balance OLD-1"); expect(ledgerEntry({ kind: "receipt", ref: "RC-1" })).toBe("Receipt RC-1"); expect(ledgerEntry({ kind: "invoice", ref: "INV-1" })).toBe("INV-1");
    expect(ledgerHref({ kind: "bill", id: "b" })).toBe("/purchase/b"); expect(ledgerHref({ kind: "opening", id: null })).toBeUndefined();
  });
  it("writes the statement", () => {
    const m = (n: number) => `Rs ${n}`, d = (x: string) => x, bill = { target: "invoice" as const, id: "1", ref: "INV-1", date: "2026-12-01", due: "", outstanding: 500 };
    expect(statementText({ name: "Raj", kinds: ["customer"], owes: 500, owe: 0 }, [bill], { id: "a@b", name: "Me" }, "2026-12-25", m, d)).toBe("Raj: balance Rs 500 as on 2026-12-25.\nOpen bills:\nINV-1 (2026-12-01): Rs 500\nPay by UPI to a@b: upi://pay?pa=a%40b&pn=Me&am=500.00&cu=INR");
    expect(statementText({ name: "Mill", kinds: ["vendor"], owes: 0, owe: 70 }, [], { id: "a@b", name: "Me" }, "2026-12-25", m, d)).toBe("Mill: balance Rs 70 as on 2026-12-25.");
    expect(statementText({ name: "Both", kinds: ["customer", "vendor"], owes: 10, owe: 70 }, [], { id: "a@b", name: "Me" }, "2026-12-25", m, d)).toBe("Both: we owe you Rs 60 net as on 2026-12-25.");
  });
});
