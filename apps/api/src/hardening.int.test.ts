process.env.QUERY_BUDGET = "1";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { budget } from "./db/db.service";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const T = () => `/teams/${o.teamId}`;
const get = <R = any>(path: string, t: { token: string } = o) => api.call<R>("GET", `${T()}${path}`, { token: t.token }); // eslint-disable-line @typescript-eslint/no-explicit-any
const post = <R = any>(path: string, body: unknown) => api.call<R>("POST", `${T()}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
let godown: string, vS: string, partyId: string, cash: string;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("hard");
  const sizes = Object.fromEntries((await get<{ id: string; name: string }[]>("/masters/sizes")).body.map((x) => [x.name, x.id]));
  godown = (await get<{ id: string }[]>("/masters/godowns")).body[0]!.id;
  vS = (await post("/products", { designNo: "K-1", name: "Kurta", sizeIds: [sizes["36 inch"]] })).body.variants[0].id;
  await post("/stock/adjust", { godownId: godown, lines: [{ variantId: vS, qty: 500 }] });
  partyId = (await post("/parties", { name: "Raj", kinds: ["customer"], phone: "9100000001" })).body.id;
  await post("/accounts", { name: "Cash", kind: "cash", book: "gst" });
  cash = (await get<{ id: string }[]>("/accounts")).body[0]!.id;
  await post("/sales/invoices", { partyId, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 100, taxPct: 5 }] });
  await post("/payments", { partyId, accountId: cash, amount: 50 });
});
afterAll(async () => { await api.app.close(); });

describe("security headers and CORS (S8-AT-05)", () => {
  it("every response carries the hardening headers and is not cached", async () => {
    const r = await api.app.inject({ method: "GET", url: "/health" });
    expect(r.headers).toMatchObject({ "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer", "cache-control": "no-store" });
    expect(String(r.headers["content-security-policy"])).toContain("default-src 'none'");
    expect(String(r.headers["strict-transport-security"])).toContain("max-age=");
  });
  it("a preflight from the web origin may send Idempotency-Key; another origin gets nothing", async () => {
    const ok = await api.app.inject({ method: "OPTIONS", url: "/teams/x/sales/invoices", headers: { origin: "http://localhost:3000", "access-control-request-method": "POST", "access-control-request-headers": "authorization,content-type,idempotency-key" } });
    expect(ok.statusCode).toBeLessThan(300);
    expect(String(ok.headers["access-control-allow-headers"]).toLowerCase()).toContain("idempotency-key");
    const bad = await api.app.inject({ method: "OPTIONS", url: "/teams/x/sales/invoices", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
    expect(bad.headers["access-control-allow-origin"]).toBeUndefined();
  });
  it("SQL in search boxes and ids is treated as text and never executes", async () => {
    for (const q of ["'; DROP TABLE parties; --", "%' OR 1=1 --", "\\"]) {
      expect((await get(`/parties?q=${encodeURIComponent(q)}`)).status).toBe(200);
      expect((await get(`/products?q=${encodeURIComponent(q)}`)).status).toBe(200);
      expect((await get(`/sales/docs?q=${encodeURIComponent(q)}`)).status).toBe(200);
      expect((await get(`/stock/levels?q=${encodeURIComponent(q)}`)).status).toBe(200);
    }
    expect((await get("/parties/1'%20OR%20'1'='1")).status).toBe(400);
    expect((await get("/parties?limit=100")).body.items.length).toBeGreaterThan(0);
  });
  it("an oversized JSON body is refused", async () => {
    const r = await api.app.inject({ method: "POST", url: `${T()}/parties`, headers: { authorization: `Bearer ${o.token}`, "content-type": "application/json" }, payload: JSON.stringify({ name: "x".repeat(5_000_000), kinds: ["customer"] }) });
    expect(r.statusCode).toBe(413);
  });
});

describe("query budget: no N+1 (S8-AT-02, S8-BC2)", () => {
  const endpoints = (): [string, number][] => [
    ["/products?limit=50", 4], ["/parties?limit=50", 3], ["/parties/search?q=Raj", 3], ["/sales/docs?limit=30", 3], ["/payments?limit=30", 3],
    ["/stock/levels?limit=50", 3], ["/stock/summary", 3], ["/bundles", 3], [`/parties/${partyId}/ledger?book=gst`, 5], [`/parties/${partyId}/open-bills?book=gst`, 4],
    ["/reports/ageing?type=receivable&book=gst", 4], ["/accounts/balances", 3], ["/reports/day-book", 3],
  ];
  it("each endpoint stays inside its query budget", async () => {
    for (const [path, max] of endpoints()) {
      const r = await get(path);
      expect(r.status, path).toBe(200);
      expect(budget.last, `${path} used ${budget.last} queries`).toBeLessThanOrEqual(max);
    }
  });
  it("the number of queries does not grow with the number of rows", async () => {
    const before = new Map<string, number>();
    for (const [path] of endpoints()) { await get(path); before.set(path, budget.last); }
    for (let i = 0; i < 25; i++) {
      const p = (await post("/parties", { name: `Bulk ${i}`, kinds: ["customer"], phone: `92000000${String(i).padStart(2, "0")}` })).body.id;
      await post("/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 10, taxPct: 0 }] });
    }
    for (const [path] of endpoints()) { await get(path); expect(budget.last, path).toBe(before.get(path)); }
  });
});

describe("audit trail (S8.4)", () => {
  it("cancels and credit notes are recorded with who and why; a clerk cannot read the log", async () => {
    const inv = (await post("/sales/invoices", { partyId, godownId: godown, lines: [{ variantId: vS, qty: 1, rate: 100, taxPct: 0 }] })).body;
    await post(`/sales/docs/${inv.id}/cancel`, { reason: "wrong customer" });
    const rows = (await get<{ action: string; detail: string; who: string }[]>("/audit")).body;
    expect(rows[0]).toMatchObject({ action: "cancel", detail: "wrong customer", who: o.email.toLowerCase() });
    const clerk = await api.joinTeam(o, "auditclerk", "staff");
    expect((await get("/audit", clerk)).status).toBe(403);
  });
});
