import { afterAll, beforeAll, expect, it } from "vitest";
import { PageQuerySchema } from "@dhagabook/shared";
import { createApp } from "./app";

let app: Awaited<ReturnType<typeof createApp>>;
beforeAll(async () => {
  app = await createApp();
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});
afterAll(() => app.close());

it("GET /health returns ok", async () => {
  const res = await app.inject({ method: "GET", url: "/health" });
  expect(res.statusCode).toBe(200);
  expect(res.json()).toEqual({ status: "ok" });
});
it("api can import the shared package", () => expect(PageQuerySchema.parse({}).limit).toBe(50));
