import { expect, test } from "@playwright/test";

// Manual live check (not run in CI):  npx playwright test -c live/playwright.live.config.ts
// Runs in a page on the real web origin, so the browser's CORS rules apply to every call, then walks the money flow on the real API and database.
const API = process.env.LIVE_API ?? "https://dhagabook-api.vercel.app";
const WEB = process.env.LIVE_WEB ?? "https://dhagabook-web.vercel.app";

test("live: sign up, stock, party, split invoice, receipt, ledger, isolation", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(`${WEB}/login`);
  const out = await page.evaluate(async (api) => {
    const call = async (method: string, path: string, token?: string, body?: unknown, headers: Record<string, string> = {}) => {
      const r = await fetch(api + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
      const t = await r.text(); let j: any; try { j = t ? JSON.parse(t) : undefined; } catch { j = t; } // eslint-disable-line @typescript-eslint/no-explicit-any
      return { status: r.status, body: j };
    };
    const mk = async (tag: string) => {
      const email = `live-${tag}-${Date.now()}@example.com`;
      const su = await call("POST", "/auth/signup", undefined, { email, password: "correct-horse-battery", name: tag });
      if (su.status !== 201) throw new Error(`signup ${su.status} ${JSON.stringify(su.body)}`);
      const mail = await call("GET", `/dev/mailbox?email=${encodeURIComponent(email)}`);
      const code = /\b(\d{6})\b/.exec(JSON.stringify(mail.body))![1]!;
      await call("POST", "/auth/verify-email", undefined, { email, code });
      const t = await call("POST", "/teams", su.body.accessToken, { name: `${tag} team` });
      return { token: t.body.accessToken as string, tid: t.body.team.id as string };
    };
    const A = await mk("a"); const B = await mk("b");
    const g = (p: string, t = A) => call("GET", `/teams/${t.tid}${p}`, t.token);
    const p = (p: string, b: unknown, h?: Record<string, string>, t = A) => call("POST", `/teams/${t.tid}${p}`, t.token, b, h);
    const sizes = Object.fromEntries((await g("/masters/sizes")).body.map((x: any) => [x.name, x.id])); // eslint-disable-line @typescript-eslint/no-explicit-any
    const godown = (await g("/masters/godowns")).body[0].id;
    const prod = await p("/products", { designNo: "L-1", name: "Live kurta", sizeIds: [sizes.S] });
    const v = prod.body.variants[0].id;
    await p("/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100 }] });
    const party = (await p("/parties", { name: "Live customer", kinds: ["customer"], phone: "9" + String(Date.now()).slice(-9) })).body.id;
    const inv = await p("/sales/invoices", { partyId: party, godownId: godown, chPercent: 40, lines: [{ variantId: v, qty: 10, rate: 1000, taxPct: 5 }] }, { "idempotency-key": `live-${Date.now()}-abcdefgh` });
    await p("/accounts", { name: "Cash", kind: "cash", book: "gst" });
    const acc = (await g("/accounts")).body[0].id;
    const rec = await p("/payments", { partyId: party, accountId: acc, amount: 3000 }, { "idempotency-key": `live-pay-${Date.now()}-abcdefgh` });
    const ledger = await g(`/parties/${party}/ledger?book=gst`);
    const stock = (await g(`/stock/levels?godownId=${godown}`)).body.items[0].qty;
    const leak = await call("GET", `/teams/${A.tid}/parties/${party}`, B.token);
    const leak2 = await call("GET", `/teams/${B.tid}/parties/${party}`, B.token);
    return { invStatus: inv.status, invTotal: inv.body.total, hasPair: !!inv.body.pairId, recStatus: rec.status, allocations: rec.body.allocations?.length, closing: ledger.body.closing, stock, leakStatus: leak.status, leak2Status: leak2.status };
  }, API);
  expect(out).toMatchObject({ invStatus: 201, invTotal: 6300, hasPair: true, recStatus: 201, allocations: 1, closing: 3300, stock: 90, leakStatus: 404, leak2Status: 404 });
});
