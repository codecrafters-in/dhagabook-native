import { describe, expect, it } from "vitest";
import { whatsappLink, whatsappNumber } from "./whatsapp";

describe("whatsappNumber", () => {
  it.each([
    ["98765 43210", "919876543210"], ["098765 43210", "919876543210"], ["+91 98765 43210", "919876543210"], ["0091-98765-43210", "919876543210"],
    ["91 9876543210", "919876543210"], ["+971 50 123 4567", "971501234567"], ["+1 (415) 555-0132", "14155550132"],
  ])("%s becomes %s", (typed, want) => expect(whatsappNumber(typed)).toBe(want));
  it.each([["", ""], ["-", ""], ["12345", ""], [null, ""], ["abc", ""]])("%s has no usable number", (typed, want) => expect(whatsappNumber(typed as string)).toBe(want));
});
describe("whatsappLink", () => {
  it("puts the encoded message after the number, and with no number opens the chooser", () => {
    expect(whatsappLink("9876543210", "Hello & thanks, ₹1,200")).toBe("https://wa.me/919876543210?text=Hello%20%26%20thanks%2C%20%E2%82%B91%2C200");
    expect(whatsappLink("", "Hi")).toBe("https://wa.me/?text=Hi");
  });
});
