import { describe, expect, it } from "vitest";
import type { ProductDetail } from "@dhagabook/shared";
import { ApiError } from "./api";
import { codeOf, saveNew } from "./new-product";

const taken = (codes: string[]) => { const seen: string[] = []; return { seen, post: async (b: Record<string, unknown>) => { const c = String(b.designNo); seen.push(c); if (codes.includes(c)) throw new ApiError(409, "taken"); return { designNo: c } as ProductDetail; } }; };

describe("a new product's code", () => {
  it("is made from the name", () => { expect(codeOf(" Tea 250 g ")).toBe("TEA-250-G"); expect(codeOf("चाय")).toBe("ITEM"); });
  it("gets a number when it is taken", async () => { const t = taken(["TEA", "TEA-2"]); expect((await saveNew("t", { designNo: "TEA" }, false, t.post)).designNo).toBe("TEA-3"); });
  it("is never changed when the person typed it", async () => { const t = taken(["TEA"]); await expect(saveNew("t", { designNo: "TEA" }, true, t.post)).rejects.toThrow("taken"); expect(t.seen).toEqual(["TEA"]); });
  it("passes on other errors", async () => { await expect(saveNew("t", { designNo: "A" }, false, async () => { throw new ApiError(400, "bad"); })).rejects.toThrow("bad"); });
});
