import { describe, expect, it } from "vitest";
import { initials, inr, meters, monthOf, rupees, shortDate, todayIso } from "./format";

describe("format", () => {
  it("groups digits the Indian way", () => expect(inr(1234567)).toBe("12,34,567"));
  it("shows rupees with the sign in front", () => {
    expect(rupees(334850)).toBe("₹3,34,850");
    expect(rupees(-625)).toBe("-₹625");
    expect(rupees(0)).toBe("₹0");
  });
  it("keeps paise", () => expect(rupees(45302.5)).toBe("₹45,302.50"));
  it("formats meters", () => expect(meters(1250)).toBe("1,250 m"));
  it("formats dates", () => {
    expect(shortDate("2026-12-07")).toBe("07 Dec");
    expect(shortDate("2026-12-07T10:00:00Z", true)).toBe("07 Dec 2026");
    expect(shortDate("soon")).toBe("soon");
  });
  it("builds a local ISO date", () => expect(todayIso(new Date(2026, 0, 5))).toBe("2026-01-05"));
  it("gets the month", () => expect(monthOf("2026-12-07")).toBe("2026-12"));
  it("makes initials", () => {
    expect(initials("Mehta Fabrics")).toBe("MF");
    expect(initials("  ")).toBe("");
  });
});
