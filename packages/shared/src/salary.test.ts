import { describe, expect, it } from "vitest";
import { BLANK_BANK, bankLine, checkBank, slipText } from "./salary";

const bank = { ...BLANK_BANK, bankName: "SBI", bankAccountNo: "00123456789", bankIfsc: "SBIN0001234" };
describe("salary bank details", () => {
  it("tidies what is typed and asks for the missing half", () => {
    expect(checkBank({ ...bank, bankAccountNo: "0012 3456 789", bankIfsc: "sbin0001234" })).toEqual({ bank });
    expect(checkBank(BLANK_BANK)).toEqual({ bank: BLANK_BANK });
    expect(checkBank({ ...bank, bankIfsc: "" })).toEqual({ error: "Enter the IFSC of the bank too." });
    expect(checkBank({ ...bank, bankAccountNo: "" })).toEqual({ error: "Enter the account number too." });
    expect(checkBank({ ...bank, bankIfsc: "SBI123" })).toHaveProperty("error"); expect(checkBank({ ...BLANK_BANK, upiId: "ravi" })).toHaveProperty("error");
  });
  it("writes the slip with only the last four digits of the account", () => {
    expect(bankLine(bank)).toBe("SBI, A/c 00123456789, SBIN0001234"); expect(bankLine({ upiId: "ravi@ybl" })).toBe("UPI ravi@ybl"); expect(bankLine({})).toBe("");
    const t = slipText({ ...bank, name: "Ravi", basic: 15000, daysPaid: 29, daysInMonth: 31, absentDays: 2, earned: 14032, advance: 1000, netPay: 13032, paidOn: "2027-01-01", accountName: "HDFC" }, "2026-12", "Asha Textiles");
    expect(t).toContain("Salary slip, December 2026"); expect(t).toContain("*Net pay: ₹13,032*"); expect(t).toContain("Paid on 01/01/2027"); expect(t).toContain("SBI, A/c XXXX6789"); expect(t).not.toContain("00123456789");
  });
});
