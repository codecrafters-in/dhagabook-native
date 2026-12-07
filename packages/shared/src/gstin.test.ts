import { describe, expect, it } from "vitest";
import { gstinCheckChar, gstinProblem } from "./gstin";

const make = (body14: string) => body14 + gstinCheckChar(body14);

describe("GSTIN (S4-AT-02, S4-TC-01)", () => {
  it("accepts a well-formed number with the right state and check character", () => {
    expect(gstinProblem(make("24ABCDE1234F1Z"))).toBeNull();
    expect(gstinProblem(make("27AAPFU0939F1Z").toLowerCase())).toBeNull();
    expect(gstinProblem("27AAPFU0939F1ZV")).toBeNull(); // a published example GSTIN
  });
  it("refuses wrong format, unknown state code and a wrong check character", () => {
    expect(gstinProblem("24ABCDE1234F1")).toBe("format");
    expect(gstinProblem("ABCDEFGHIJKLMNO")).toBe("format");
    expect(gstinProblem(make("00ABCDE1234F1Z"))).toBe("state");
    expect(gstinProblem(make("39ABCDE1234F1Z"))).toBe("state");
    expect(gstinProblem("24ABCDE1234F1Z0")).toBe("checksum");
  });
});
