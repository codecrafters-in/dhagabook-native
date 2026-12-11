import { afterAll, beforeAll, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

/** /auth/me and /auth/refresh run on every page load: they must not share the strict sign-in limit (a few reloads used to log people out with 429). */
let api: TestApi;
beforeAll(async () => { api = await bootApi({ rateLimit: { auth: 5, other: 1000, windowMs: 60_000 } }); });
afterAll(async () => { await api.app.close(); });

it("page-load routes are not held to the strict sign-in limit", async () => {
  const u = await api.newUser("loadme");
  const statuses: number[] = [];
  for (let i = 0; i < 12; i++) statuses.push((await api.call("GET", "/auth/me", { token: u.token })).status);
  expect(statuses.every((s) => s === 200)).toBe(true);
});
