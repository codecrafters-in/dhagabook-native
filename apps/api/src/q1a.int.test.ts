import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { templateVarProblems, fillDocTemplateVars } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
let godown: string, v: string, productId: string, cash: string;
let ph = 7_300_000_000;
const T = () => `/teams/${o.teamId}`;
const call = (m: string, path: string, body?: unknown) => api.call<any>(m, `${T()}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const party = async (name: string, extra: object = {}) => (await call("POST", "/parties", { name: `${name} ${++ph}`, phone: String(ph), kinds: ["customer"], ...extra })).body.id as string;

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("q1a");
  const sizes = (await call("GET", "/masters/sizes")).body;
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const pr = (await call("POST", "/products", { designNo: "Q1A-1", name: "Cloth", sizeIds: [sizes[0].id] })).body;
  productId = pr.id; v = pr.variants[0].id;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 500 }] });
  await call("POST", "/accounts", { name: "Cash", kind: "cash", book: "gst", openingAmount: 0 });
  await call("POST", "/accounts", { name: "HDFC", kind: "bank", book: "gst", openingAmount: 0 });
  cash = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Cash").id;
});
afterAll(async () => { await api.app.close(); });

describe("q1a money and records", () => {
  it("commission uses the percentage stored on the bill (link-006)", async () => {
    const a = await party("Agent", { kinds: ["agent"], commissionRate: 4 }), c = await party("Cust", { agentId: a });
    await call("POST", "/sales/invoices", { partyId: c, godownId: godown, agentId: a, agentCommissionPct: 7, lines: [{ variantId: v, qty: 10, rate: 100, taxPct: 0 }] });
    await call("POST", "/payments", { partyId: c, accountId: cash, amount: 1000 });
    expect((await call("GET", `/commission/agents/${a}`)).body.agent.earned).toBe(70);
  });

  it("customer note edit, delivery address as ship-to, one 'to receive' figure (sales-043, link-016, sales-015)", async () => {
    const c = await party("Ship", { deliveryAddress: "Godown 9, Transport Nagar", address: "12 Main Rd", opening: { amount: 500, type: "receivable" } });
    const inv = (await call("POST", "/sales/invoices", { partyId: c, godownId: godown, lines: [{ variantId: v, qty: 2, rate: 100, taxPct: 0 }] })).body;
    const r = await call("PUT", `/sales/docs/${inv.id}/dispatch`, { lrNo: "", vehicleNo: "", note: "Pack in plastic" });
    expect(r.body.note).toBe("Pack in plastic");
    expect((await call("GET", `/sales/docs/${inv.id}`)).body.partyDelivery).toBe("Godown 9, Transport Nagar");
    const sum = (await call("GET", "/sales/summary?kind=invoice")).body;
    expect(sum.owed).toBeGreaterThanOrEqual(sum.unpaid + 500); // old bills are inside the one figure
  });

  it("default bank prints on the invoice paper (platform-017), movements list the document (stock-010)", async () => {
    const hdfc = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "HDFC");
    const up = await call("PATCH", `/accounts/${hdfc.id}`, { bankName: "HDFC Bank", accountNo: "123456789012", ifsc: "HDFC0001234", isDefaultBank: true });
    expect(up.status).toBe(200);
    const pp = (await call("GET", "/print-profile")).body.company;
    expect(pp).toMatchObject({ bankName: "HDFC Bank", bankAccount: "123456789012", bankIfsc: "HDFC0001234" });
    const mv = (await call("GET", `/stock/product-moves/${productId}`)).body;
    expect(mv.length).toBeGreaterThan(0);
    expect(mv.some((m: { docNo: string | null; docHref: string | null }) => m.docNo && m.docHref)).toBe(true);
    expect(mv[0]).toHaveProperty("balance");
  });

  it("job charge carries GST and TDS into the payable, and ITC-04 lists the goods (prod-007)", async () => {
    const vendor = await party("Dyer", { kinds: ["vendor"] });
    const j = (await call("POST", "/job-works", { partyId: vendor, workType: "Dyeing", sentM: 100 })).body;
    const r = await call("POST", `/job-works/${j.id}/receive`, { receivedM: 60, jobCharge: 1000, gstPct: 5, tdsPct: 1 });
    expect(r.status).toBeLessThan(300);
    expect((await call("GET", `/parties/${vendor}`)).body.payable).toBe(1040); // 1000 + 50 GST - 10 TDS
    const rows = (await call("GET", "/job-works/itc04?from=2000-01-01&to=2100-01-01")).body;
    expect(rows.find((x: { id: string }) => x.id === j.id)).toMatchObject({ sent: 100, received: 60, balance: 40, charge: 1000, gst: 50, tds: 10 });
  });
});

describe("template variable check (mne-015)", () => {
  it("catches a date where an amount belongs and fills by meaning", () => {
    const body = "Hi {{1}}, your order {{2}} is confirmed. Total amount: {{3}} on {{4}}.";
    expect(templateVarProblems(body, ["Jaimin", "FT/Q/1", "12 Dec 2026", "1,512"])).toHaveLength(1);
    expect(templateVarProblems(body, ["Jaimin", "FT/Q/1", "1,512", "12 Dec 2026"])).toHaveLength(0);
    expect(fillDocTemplateVars(body, [], { name: "A", number: "N1", total: "1,512", date: "12 Dec", company: "Co" })).toEqual(["A", "N1", "1,512", "12 Dec"]);
  });
});
