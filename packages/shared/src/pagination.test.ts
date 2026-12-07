import { describe, expect, it } from "vitest";
import { PageQuerySchema, pageOf, MAX_PAGE_SIZE } from "./index";

describe("pagination", () => {
  it("defaults the limit and rejects oversize pages", () => {
    expect(PageQuerySchema.parse({}).limit).toBe(50);
    expect(() => PageQuerySchema.parse({ limit: MAX_PAGE_SIZE + 1 })).toThrow();
  });
  it("returns a cursor only when a further page exists", () => {
    const rows = [1, 2, 3];
    expect(pageOf(rows, 2, String)).toEqual({ items: [1, 2], nextCursor: "2" });
    expect(pageOf(rows, 3, String)).toEqual({ items: [1, 2, 3], nextCursor: null });
  });
});
