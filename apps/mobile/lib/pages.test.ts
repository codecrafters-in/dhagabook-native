import { describe, expect, it } from "vitest";
import { pageSlots } from "./pages";

describe("pageSlots", () => {
  it("shows every page when there are few", () => { expect(pageSlots(2, 4)).toEqual([1, 2, 3, 4]); expect(pageSlots(5, 5)).toEqual([1, 2, 3, 4, 5]); });
  it("keeps the first, the last and the page you are on", () => {
    expect(pageSlots(1, 12)).toEqual([1, 2, 3, null, 12]);
    expect(pageSlots(6, 12)).toEqual([1, null, 6, null, 12]);
    expect(pageSlots(12, 12)).toEqual([1, null, 10, 11, 12]);
    for (let last = 1; last < 30; last++) for (let p = 1; p <= last; p++) { const s = pageSlots(p, last); expect(s).toContain(p); expect(s).toContain(last); expect(s.length).toBeLessThanOrEqual(5); }
  });
});
