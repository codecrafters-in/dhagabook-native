import { describe, expect, it } from "vitest";
import { blankParty, fromGstin, gstinError, partyBody, partyProblem, termLabel } from "./party-logic";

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
});
