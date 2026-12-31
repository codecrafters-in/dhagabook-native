import { describe, expect, it } from "vitest";
import { isStale, OLD_MS } from "./stale";

describe("isStale", () => {
  it("keeps what was read just now", () => expect(isStale({ changes: 2, at: 1000 }, 2, 2000)).toBe(false));
  it("reads again after something was saved", () => expect(isStale({ changes: 2, at: 1000 }, 3, 1001)).toBe(true));
  it("reads again when it is old, or failed", () => {
    expect(isStale({ changes: 2, at: 1000 }, 2, 1001 + OLD_MS)).toBe(true);
    expect(isStale(null, 0, 0)).toBe(true);
  });
});
