import { describe, expect, it } from "vitest";
import { parseTokens } from "./api";

describe("parseTokens", () => {
  it("reads a saved pair", () => expect(parseTokens('{"accessToken":"a","refreshToken":"r"}')).toEqual({ accessToken: "a", refreshToken: "r" }));
  it("treats empty, broken or partial data as signed out", () => {
    expect(parseTokens(null)).toBeNull();
    expect(parseTokens("{oops")).toBeNull();
    expect(parseTokens('{"accessToken":"a"}')).toBeNull();
  });
});
