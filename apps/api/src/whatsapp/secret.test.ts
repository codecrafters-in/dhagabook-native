import { describe, expect, it } from "vitest";
import { open, seal } from "./secret";

const S = "a-long-enough-server-secret-for-the-test-0123456789";
describe("sealed tokens", () => {
  it("round-trips, hides the token, differs each time, and fails with another secret or a changed byte", () => {
    const a = seal("EAAGm0PX4ZCpsBA-token", S), b = seal("EAAGm0PX4ZCpsBA-token", S);
    expect(a).not.toContain("EAAG"); expect(a).not.toBe(b);
    expect(open(a, S)).toBe("EAAGm0PX4ZCpsBA-token");
    expect(() => open(a, `${S}x`)).toThrow();
    const [iv, tag, enc] = a.split(".") as [string, string, string];
    const flipped = Buffer.from(enc, "base64"); flipped[0] = flipped[0]! ^ 1;
    expect(() => open([iv, tag, flipped.toString("base64")].join("."), S)).toThrow();
  });
});
