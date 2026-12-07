import { afterAll, beforeAll, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

/** S1-AT-05: the auth routes are throttled per client. */
let api: TestApi;
beforeAll(async () => { api = await bootApi({ rateLimit: { auth: 5, other: 1000, windowMs: 60_000 } }); });
afterAll(async () => { await api.app.close(); });

it("returns 429 after the auth limit is used up, while other routes stay open", async () => {
  const statuses: number[] = [];
  for (let i = 0; i < 8; i++) statuses.push((await api.call("POST", "/auth/login", { body: { email: "nobody@example.com", password: "whatever-long-password" } })).status);
  expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
  expect(statuses.slice(5).every((s) => s === 429)).toBe(true);
  expect((await api.call("GET", "/health")).status).toBe(200);
});
