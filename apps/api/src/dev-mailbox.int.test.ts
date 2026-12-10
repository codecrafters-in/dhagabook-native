import { afterAll, beforeAll, expect, it } from "vitest";
import { DbMailer } from "./auth/mailer";
import { Db } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
beforeAll(async () => { api = await bootApi(); });
afterAll(async () => { delete process.env.DEV_MAILBOX; await api.app.close(); });

it("is hidden (404) unless DEV_MAILBOX is on", async () => {
  delete process.env.DEV_MAILBOX;
  expect((await api.call("GET", "/dev/mailbox?email=a@example.com")).status).toBe(404);
});

it("shows only the mail sent to the asked address when on", async () => {
  process.env.DEV_MAILBOX = "true";
  const mailer = new DbMailer(api.app.get(Db));
  const a = api.uniqueEmail("a"), b = api.uniqueEmail("b");
  await mailer.send({ to: a, subject: "Code", text: "Your code is 123456" });
  await mailer.send({ to: b, subject: "Code", text: "Your code is 654321" });
  const r = await api.call<{ body: string }[]>("GET", `/dev/mailbox?email=${encodeURIComponent(a.toUpperCase())}`);
  expect(r.status).toBe(200);
  expect(r.body.map((m) => m.body)).toEqual(["Your code is 123456"]);
});

it("stays off in production even when DEV_MAILBOX=true", async () => {
  process.env.DEV_MAILBOX = "true";
  const before = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    expect((await api.call("GET", "/dev/mailbox?email=a@example.com")).status).toBe(404);
    process.env.NODE_ENV = before;
    process.env.VERCEL = "1";
    expect((await api.call("GET", "/dev/mailbox?email=a@example.com")).status).toBe(404);
  } finally { process.env.NODE_ENV = before; delete process.env.VERCEL; }
});
