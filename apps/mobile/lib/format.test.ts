import { expect, it } from "vitest";
import { inr } from "./format";
it("groups digits the Indian way", () => expect(inr(1234567)).toBe("12,34,567"));
