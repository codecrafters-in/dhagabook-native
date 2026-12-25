import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let cash: string, bank: string;
const T = () => `/teams/${o.teamId}`;
type R = { status: number; body: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
const call = (method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown, t: { token: string } = o): Promise<R> =>
  api.app.inject({ method, url: `${T()}${path}`, headers: { authorization: `Bearer ${t.token}` }, payload: (body ?? undefined) as object | undefined }).then((r) => ({ status: r.statusCode, body: r.body ? JSON.parse(r.body) : undefined }));

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("r3d");
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 1000 });
  await call("POST", "/accounts", { name: "Bank", kind: "bank", book: "gst", openingAmount: 0 });
  const list = (await call("GET", "/accounts")).body as { id: string; name: string }[];
  cash = list.find((a) => a.name === "Cash")!.id; bank = list.find((a) => a.name === "Bank")!.id;
});
afterAll(async () => { await api.app.close(); });

const bal = async (id: string) => ((await call("GET", "/accounts/balances")).body as { id: string; balance: number }[]).find((a) => a.id === id)!.balance;

describe("expenses and transfers can be fixed", () => {
  it("edits an expense and lists, edits and reverses a transfer", async () => {
    await call("POST", "/expenses", { accountId: cash, category: "Rent", amount: 100, date: "2026-02-01", note: "" });
    const e = (await call("GET", "/expenses-report")).body.items[0];
    expect(e.accountId).toBe(cash);
    expect((await call("PUT", `/expenses/${e.id}`, { accountId: bank, category: "Rent", amount: 250, date: "2026-02-02", note: "fixed", mode: "upi" })).status).toBe(200);
    expect((await call("GET", "/expenses-report")).body.items[0]).toMatchObject({ amount: 250, accountId: bank, mode: "upi" });
    await call("POST", "/account-transfers", { fromAccountId: cash, toAccountId: bank, amount: 300, date: "2026-02-03", note: "" });
    const t = (await call("GET", "/account-transfers")).body[0];
    expect(t).toMatchObject({ amount: 300, fromName: "Cash" });
    expect(await bal(cash)).toBe(700);
    await call("PUT", `/account-transfers/${t.id}`, { fromAccountId: cash, toAccountId: bank, amount: 200, date: "2026-02-03", note: "" });
    expect(await bal(cash)).toBe(800);
    await call("DELETE", `/account-transfers/${t.id}`);
    expect(await bal(cash)).toBe(1000);
    expect((await call("GET", "/account-transfers")).body).toEqual([]);
  });
});

describe("attachments and notes", () => {
  it("stores a small file and a note, caps the count and size, and respects permissions", async () => {
    const e = (await call("GET", "/expenses-report")).body.items[0];
    const png = Buffer.from("89504e470d0a1a0a", "hex").toString("base64");
    let k = 0;
    const add = (data = png, mime = "image/png") => call("POST", "/attachments", { kind: "expense", entityId: e.id, name: `bill${k++}.png`, mime, data });
    expect((await add()).status).toBe(201);
    expect((await add(png, "text/html")).status).toBe(400);
    expect((await add(Buffer.alloc(2 * 1024 * 1024 + 10, 1).toString("base64"))).status).toBe(400);
    const list = (await call("GET", `/attachments?kind=expense&entityId=${e.id}`)).body;
    expect(list.files).toHaveLength(1);
    const f = (await call("GET", `/attachments/${list.files[0].id}/file`)).body;
    expect(f).toMatchObject({ name: "bill0.png", mime: "image/png", data: png });
    expect((await call("GET", "/attachments/counts?kind=expense")).body[e.id]).toBe(1);
    expect((await call("POST", "/record-notes", { kind: "expense", entityId: e.id, body: "ask accountant" })).status).toBe(201);
    expect((await call("GET", `/attachments?kind=expense&entityId=${e.id}`)).body.notes[0].body).toBe("ask accountant");
    for (let i = 0; i < 4; i++) await add();
    expect((await add()).status).toBe(400);
    const staff = await api.joinTeam(o, "r3dstaff", "staff");
    expect((await call("POST", "/attachments", { kind: "expense", entityId: e.id, name: "x.png", mime: "image/png", data: png }, staff)).status).toBe(403);
    expect((await call("DELETE", `/attachments/${list.files[0].id}`)).status).toBe(204);
  });
});

describe("salary advances", () => {
  it("gives an advance from an account, lists it and undoes it", async () => {
    const eid = (await call("POST", "/employees", { name: "Adv Staff", basic: 10000 })).body.id as string;
    expect((await call("POST", `/employees/${eid}/advances`, { amount: 500, accountId: cash, date: "2026-02-05", note: "festival" })).status).toBe(200);
    const list = (await call("GET", `/employees/${eid}/advances`)).body;
    expect(list).toMatchObject([{ amount: 500, note: "festival" }]);
    expect(await bal(cash)).toBe(500);
    expect((await call("GET", `/employees/${eid}/attendance-log?month=2026-02`)).body.employee.advance).toBe(500);
    expect((await call("DELETE", `/advances/${list[0].id}`)).status).toBe(200);
    expect(await bal(cash)).toBe(1000);
    expect((await call("GET", `/employees/${eid}/advances`)).body).toEqual([]);
  });
});

describe("trial balance", () => {
  it("returns ledger totals with stock at cost", async () => {
    const r = await call("GET", "/reports/trial-balance?book=gst");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ cash: expect.any(Number), bank: expect.any(Number), stock: 0, debtors: 0 });
  });
});

describe("GSTR-2B check", () => {
  it("accepts portal rows and returns the buckets", async () => {
    const r = await call("POST", "/reports/gstr2b-match", { from: "2026-04-01", to: "2026-04-30", book: "gst", rows: [{ gstin: "24AAAAA0000A1Z5", invoiceNo: "X-1", date: "2026-04-02", taxable: 100, cgst: 9, sgst: 9, igst: 0 }] });
    expect(r.status).toBe(200);
    expect(r.body.missingInBooks).toHaveLength(1);
    expect(r.body.matched).toEqual([]);
  });
});

describe("change password", () => {
  it("needs the current password and signs out the other devices", async () => {
    const u = await api.newUser("cpw");
    const other = await api.call<{ accessToken: string; refreshToken: string }>("POST", "/auth/login", { body: { email: u.email, password: "correct-horse-battery" } });
    expect((await api.call("POST", "/auth/change-password", { token: u.token, body: { oldPassword: "wrong-wrong-wrong", newPassword: "brand-new-password" } })).status).toBe(401);
    expect((await api.call("POST", "/auth/change-password", { token: u.token, body: { oldPassword: "correct-horse-battery", newPassword: "short" } })).status).toBe(400);
    expect((await api.call("POST", "/auth/change-password", { token: u.token, body: { oldPassword: "correct-horse-battery", newPassword: "brand-new-password" } })).status).toBe(204);
    expect((await api.call("POST", "/auth/refresh", { body: { refreshToken: other.body.refreshToken } })).status).toBe(401);
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: "brand-new-password" } })).status).toBe(200);
    expect((await api.call("POST", "/auth/login", { body: { email: u.email, password: "correct-horse-battery" } })).status).toBe(401);
  });
});

describe("ledger as on a date", () => {
  it("counts only what happened up to that date", async () => {
    const party = (await call("POST", "/parties", { name: "Ledger Co", kinds: ["customer"], phone: "9000000123" })).body.id as string;
    await call("POST", `/parties/${party}/openings`, { book: "gst", type: "receivable", amount: 700, billDate: "2026-03-01", ref: "OLD" });
    const at = async (d: string) => ((await call("GET", `/reports/ledger-group?group=debtors&book=gst${d ? `&asOf=${d}` : ""}`)).body.rows as { label: string; vals: number[] }[]).find((r) => r.label === "Ledger Co");
    expect((await at("2026-02-28"))).toBeUndefined();
    expect((await at("2026-03-31"))?.vals).toEqual([700, 0, 700]);
    expect((await at(""))?.vals[2]).toBe(700);
    expect((await call("GET", "/reports/ledger-group?group=debtors&asOf=bad")).status).toBe(404);
  });
});
