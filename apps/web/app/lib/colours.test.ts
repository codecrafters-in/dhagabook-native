import { describe, expect, it } from "vitest";
import { colourHex } from "./colours";

describe("colourHex", () => {
  it("knows plain names and shades", () => {
    expect(colourHex("Silver")).toBe("#C0C0C0");
    expect(colourHex("sky blue")).toBe("#7EC8F2");
    expect(colourHex("Peacock green")).toBe("#0F7F86");
    expect(colourHex("Dark green")).toBe("#2E8B4B");
  });
  it("says nothing for names it does not know", () => { expect(colourHex("Zzz")).toBeNull(); });
});
