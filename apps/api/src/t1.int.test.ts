import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const inject = (method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown): Promise<R> =>
  api.app.inject({ method, url, headers: { authorization: `Bearer ${o.token}` }, payload: (body ?? undefined) as object | undefined }).then((r) => ({ status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined }));
const T = () => `/teams/${o.teamId}`;
const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown) => inject(method, `${T()}${path}`, body);

const PNG = `data:image/png;base64,${Buffer.from("89504e470d0a1a0a", "hex").toString("base64")}`;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("t1");
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 1000 });
});
afterAll(async () => { await api.app.close(); });

describe("profile photo and language", () => {
  it("saves a photo and a language on the account, removes the photo, and refuses bad values", async () => {
    expect((await inject("PATCH", "/auth/me", { avatar: PNG, language: "gu" })).status).toBe(200);
    const me = (await inject("GET", "/auth/me")).body;
    expect(me).toMatchObject({ avatar: PNG, language: "gu" });
    // Changing the language alone keeps the photo and the name.
    expect((await inject("PATCH", "/auth/me", { language: "hi" })).status).toBe(200);
    expect((await inject("GET", "/auth/me")).body).toMatchObject({ avatar: PNG, language: "hi" });
    expect((await inject("PATCH", "/auth/me", { avatar: null })).body).toMatchObject({ avatar: null });
    expect((await inject("PATCH", "/auth/me", { language: "ar" })).status).toBe(400);
    expect((await inject("PATCH", "/auth/me", { avatar: "data:text/html;base64,PGgxPg==" })).status).toBe(400);
    expect((await inject("PATCH", "/auth/me", { avatar: `data:image/png;base64,${"A".repeat(290_000)}` })).status).toBe(400);
  });
});

describe("full backup", () => {
  it("returns one JSON document with the team tables and without secret columns", async () => {
    const b = (await call("GET", "/backup")).body;
    expect(b).toMatchObject({ format: "dhagabook-backup", version: 1, teamId: o.teamId });
    expect(Object.keys(b.tables)).toEqual(expect.arrayContaining(["accounts"]));
    expect(b.tables.accounts.map((a: { name: string }) => a.name)).toContain("Cash");
    for (const rows of Object.values(b.tables) as Record<string, unknown>[][]) {
      for (const row of rows) for (const k of Object.keys(row)) expect(k).not.toMatch(/token|secret|password|hash/i);
    }
  });
});

describe("cash flow", () => {
  it("groups cash movements into operating, investing and financing and ties the closing to the balances", async () => {
    await call("POST", "/expenses", { accountId: (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id, category: "Salaries", amount: 100, date: "2026-02-01", note: "" });
    await call("POST", "/expenses", { accountId: (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id, category: "Machinery", amount: 200, date: "2026-02-02", note: "" });
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // the balance is compared only for a report up to today
    const cf = (await call("GET", `/reports/cash-flow?from=2026-01-01&to=${today}&book=gst`)).body;
    expect(cf).toMatchObject({ opening: 1000, operatingTotal: -100, investingTotal: -200, financingTotal: 0, net: -300, closing: 700, ledgerBalance: 700 });
    expect(cf.operating.find((l: { label: string }) => l.label.startsWith("Salaries"))?.amount).toBe(-100);
    expect(cf.investing[0].amount).toBe(-200);
  });
});
