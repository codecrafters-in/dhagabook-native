import { describe, expect, it } from "vitest";
import { toggleAll, toggleId } from "./selection";

describe("selection", () => {
  it("adds then removes an id", () => {
    const a = toggleId(new Set(), "x");
    expect([...a]).toEqual(["x"]);
    expect(toggleId(a, "x").size).toBe(0);
  });
  it("selects all, then none", () => {
    const all = toggleAll(new Set(["a"]), ["a", "b", "c"]);
    expect(all.size).toBe(3);
    expect(toggleAll(all, ["a", "b", "c"]).size).toBe(0);
  });
  it("does nothing for an empty list", () => expect(toggleAll(new Set(), []).size).toBe(0));
});
