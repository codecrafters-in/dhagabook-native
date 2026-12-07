import { expect, it } from "vitest";
import { loadConfig } from "./config";

it("config refuses a short or missing JWT secret", () => {
  expect(() => loadConfig({ DATABASE_URL: "postgres://x" })).toThrow(/JWT_SECRET/);
  expect(() => loadConfig({ DATABASE_URL: "postgres://x", JWT_SECRET: "short" })).toThrow(/32/);
  expect(loadConfig({ DATABASE_URL: "postgres://x", JWT_SECRET: "x".repeat(32) }).accessTtlSeconds).toBe(900);
});

import { allowedOrigins } from "./app";
it("CORS allows only the configured web origins", () => {
  expect(allowedOrigins({ WEB_ORIGINS: "https://a.example, https://b.example" })).toEqual(["https://a.example", "https://b.example"]);
  expect(allowedOrigins({})).toEqual(["http://localhost:3000"]);
});
