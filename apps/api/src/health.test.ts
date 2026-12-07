import { expect, it } from "vitest";
import { loadConfig } from "./config";

it("config refuses a short or missing JWT secret", () => {
  expect(() => loadConfig({ DATABASE_URL: "postgres://x" })).toThrow(/JWT_SECRET/);
  expect(() => loadConfig({ DATABASE_URL: "postgres://x", JWT_SECRET: "short" })).toThrow(/32/);
  expect(loadConfig({ DATABASE_URL: "postgres://x", JWT_SECRET: "x".repeat(32) }).accessTtlSeconds).toBe(900);
});
