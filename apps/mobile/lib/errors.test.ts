import { describe, expect, it } from "vitest";
import { ApiError } from "./api";
import { friendlyError, loginError } from "./errors";

describe("friendlyError", () => {
  it("maps network failures", () => expect(friendlyError(new TypeError("Network request failed"))).toMatch(/No internet/));
  it("maps rate limiting", () => expect(friendlyError(new ApiError(429, "x"))).toMatch(/Too many/));
  it("keeps a clear API message for 409", () => expect(friendlyError(new ApiError(409, "Invoice FT-1 is open. Cancel it first."))).toBe("Invoice FT-1 is open. Cancel it first."));
  it("hides server errors", () => expect(friendlyError(new ApiError(500, "boom"))).toMatch(/server/));
  it("falls back", () => expect(friendlyError(null)).toMatch(/Something went wrong/));
});
describe("loginError", () => {
  it("is kind about a wrong password", () => expect(loginError(new ApiError(401, "Request failed (401)"))).toMatch(/Forgot password/));
  it("keeps the API wording when present", () => expect(loginError(new ApiError(401, "Invalid email or password"))).toBe("Invalid email or password"));
});
