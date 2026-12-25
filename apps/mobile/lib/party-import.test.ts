import { describe, expect, it } from "vitest";
import { importRows } from "./party-import";

describe("importRows", () => {
  it("knows the column names people use and leaves empty cells out", () => { expect(importRows("a.csv", [["Name", "Type", "Credit days", "City"], ["Raj", "customer", "30", ""]]).rows).toEqual([{ name: "Raj", kind: "customer", creditDays: "30" }]); });
  it("says what is wrong", () => { expect(() => importRows("a", [["city"], ["x"]])).toThrow(/name column/); expect(() => importRows("a", [["name"]])).toThrow(/no rows/); });
});
