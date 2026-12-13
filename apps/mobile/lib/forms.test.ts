import { describe, expect, it } from "vitest";
import { isDuplicateMsg, addDays, designNoFrom, digits, docStatus, parseAmount, phoneOk, printUrl } from "./forms";

describe("forms helpers", () => {
  it("parseAmount accepts commas and rupee signs, rejects empty, zero and junk", () => {
    expect(parseAmount("1,250.50")).toBe(1250.5);
    expect(parseAmount("₹ 99")).toBe(99);
    expect(parseAmount("")).toBeNull();
    expect(parseAmount("0")).toBeNull();
    expect(parseAmount("abc")).toBeNull();
    expect(parseAmount("-5")).toBeNull();
  });
  it("digits strips everything but numbers", () => expect(digits("+91 98765-43210")).toBe("919876543210"));
  it("designNoFrom makes a short upper-case code", () => {
    expect(designNoFrom(" Cotton Poplin 44 ")).toBe("COTTON-POPLIN-44");
    expect(designNoFrom("a".repeat(50))).toHaveLength(30);
  });
  it("phoneOk allows blank or 10+ digits", () => {
    expect(phoneOk("")).toBe(true);
    expect(phoneOk("98765 43210")).toBe(true);
    expect(phoneOk("12345")).toBe(false);
  });
  it("addDays crosses month and year ends", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("docStatus", () => {
    expect(docStatus({ status: "draft", outstanding: 10 })).toBe("Draft");
    expect(docStatus({ status: "confirmed", outstanding: 10 })).toBe("Unpaid");
    expect(docStatus({ status: "confirmed", outstanding: 0 })).toBe("Paid");
  });
  it("isDuplicateMsg spots the duplicate-party refusal", () => {
    expect(isDuplicateMsg("A party named X already exists. Save anyway if it is a different party.")).toBe(true);
    expect(isDuplicateMsg("Enter a name")).toBe(false);
  });
  it("printUrl", () => expect(printUrl("https://w.example/", "abc")).toBe("https://w.example/app/invoices/abc/print"));
});
