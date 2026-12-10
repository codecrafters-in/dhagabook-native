import { describe, expect, it } from "vitest";
import { rupeesInWords } from "./words";

describe("rupeesInWords", () => {
  it("uses lakh and crore", () => {
    expect(rupeesInWords(123456)).toBe("Rupees one lakh twenty three thousand four hundred fifty six only");
    expect(rupeesInWords(12_500_000)).toBe("Rupees one crore twenty five lakh only");
  });
  it("handles paise, zero and small values", () => {
    expect(rupeesInWords(2330.5)).toBe("Rupees two thousand three hundred thirty and fifty paise only");
    expect(rupeesInWords(0)).toBe("Rupees zero only");
    expect(rupeesInWords(19)).toBe("Rupees nineteen only");
    expect(rupeesInWords(100)).toBe("Rupees one hundred only");
  });
});
