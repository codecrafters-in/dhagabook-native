import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
beforeAll(async () => { api = await bootApi(); });
afterAll(async () => { await api.app.close(); });

const g = (b14: string) => b14 + gstinCheckChar(b14);
const thisMonth = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 7);

describe("data-029: sign-in lockout is per email and network, not per account", () => {
  it("five wrong passwords lock that email from this network, and another account still signs in", async () => {
    const a = await api.newUser("s1alock"), b = await api.newUser("s1aother");
    for (let i = 0; i < 5; i++) expect((await api.call("POST", "/auth/login", { body: { email: a.email, password: "wrong-password-here" } })).status).toBe(401);
    const blocked = await api.call("POST", "/auth/login", { body: { email: a.email, password: a.password } });
    expect(blocked.status).toBe(429);
    expect((await api.call("POST", "/auth/login", { body: { email: b.email, password: b.password } })).status).toBe(200);
  });
});

describe("gst-033: ITC reversal (rule 42, 43, 17(5)) appears in 4B and reduces 4C", () => {
  it("a reversal entered for the month is shown in 4B, added to cash tax, and removed when deleted", async () => {
    const o = await api.newOwner("s1agst");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body });
    const month = thisMonth();
    const before = (await call("GET", `/reports/gstr3b?month=${month}`)).body;
    const cashBefore = before.payable.igst;
    const added = await call("POST", "/gst/itc-reversals", { revDate: `${month}-05`, rule: "42", reason: "Exempt sales", igst: 100, cgst: 0, sgst: 0 });
    expect(added.status).toBe(201);
    const after = (await call("GET", `/reports/gstr3b?month=${month}`)).body;
    expect(after.s4.reversed[0].igst).toBe(100);
    expect(after.reversals).toHaveLength(1);
    expect(after.payable.igst).toBe(cashBefore + 100);
    expect(after.s4.net.igst).toBe(before.s4.net.igst - 100);
    expect((await call("DELETE", `/gst/itc-reversals/${after.reversals[0].id}`)).status).toBe(204);
    expect((await call("GET", `/reports/gstr3b?month=${month}`)).body.s4.reversed[0].igst).toBe(0);
  });
});

describe("gst-018 and gst-016: cess per line, TCS and free-text charges on an invoice", () => {
  it("an invoice with a cess line, a TCS rate and a freight charge totals every part to the paisa", async () => {
    const o = await api.newOwner("s1ainv");
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body });
    await call("PUT", "/company", { legalName: "Surat Textiles", gstin: g("24AABCU9603R1Z"), address: "1 Ring Road", city: "Surat", state: "Gujarat", pincode: "395003" });
    const godown = (await call("GET", "/masters/godowns")).body[0].id as string;
    const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
    const v = (await call("POST", "/products", { designNo: "S1A-1", name: "Cloth", hsn: "5208", sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
    await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 1000 }] });
    const party = (await call("POST", "/parties", { name: "Cess buyer", kinds: ["customer"], phone: "9500000777" })).body.id as string;
    const r = await call<SalesDoc>("POST", "/sales/invoices", {
      partyId: party, godownId: godown,
      lines: [{ variantId: v, qty: 2, rate: 100, taxPct: 5, cessPct: 10 }],
      charges: [{ label: "Freight", sac: "9965", amount: 100, taxPct: 18 }],
      tcsPct: 1,
    });
    expect(r.status).toBe(201);
    // Taxable 200 + charge 100 = 300. GST 10 + 18 = 28. Cess 10% of the line = 20. TCS 1% of 348 = 3.48. Total 351.48, rounded to 351.
    expect(r.body.subtotal).toBe(300);
    expect(r.body.tax).toBe(28);
    expect(r.body.cess).toBe(20);
    expect(r.body.tcs).toBe(3.48);
    expect(r.body.total).toBe(351);
    expect(r.body.charges).toEqual([expect.objectContaining({ label: "Freight", sac: "9965", amount: 100, taxPct: 18 })]);
    expect(r.body.lines[0]).toEqual(expect.objectContaining({ cessPct: 10, cess: 20 }));
  });
});
