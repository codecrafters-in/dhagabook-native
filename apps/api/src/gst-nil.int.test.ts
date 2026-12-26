import { afterAll, beforeAll, expect, it } from "vitest";
import { gstinCheckChar, type SalesDoc } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body }); // eslint-disable-line @typescript-eslint/no-explicit-any
const g = (b14: string) => b14 + gstinCheckChar(b14);
let godown: string, taxable: string, nil: string, exempt: string, nongst: string;

beforeAll(async () => {
  api = await bootApi(); o = await api.newOwner("gstnil");
  await call("PUT", "/company", { legalName: "Surat Textiles", gstin: g("24AABCU9603R1Z"), address: "1 Ring Road", city: "Surat", state: "Gujarat", pincode: "395003" });
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  const mk = async (designNo: string, taxKind: string) => (await call("POST", "/products", { designNo, name: designNo, hsn: "5201", taxKind, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  taxable = await mk("N-T", "taxable"); nil = await mk("N-N", "nil"); exempt = await mk("N-E", "exempt"); nongst = await mk("N-G", "non_gst");
  await call("POST", "/stock/adjust", { godownId: godown, lines: [taxable, nil, exempt, nongst].map((variantId) => ({ variantId, qty: 1000 })) });
});
afterAll(async () => { await api.app.close(); });

it("0% goods go to the nil table by kind, not to b2cs at rate 0, and feed 3B 3.1(c) and (e)", async () => {
  const p = (await call("POST", "/parties", { name: "Walk Buyer", kinds: ["customer"], phone: "9500000501" })).body.id as string;
  const d = await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: taxable, qty: 10, rate: 100, taxPct: 5 }, { variantId: nil, qty: 10, rate: 100, taxPct: 0 }, { variantId: exempt, qty: 5, rate: 100, taxPct: 0 }, { variantId: nongst, qty: 2, rate: 100, taxPct: 0 }] });
  expect(d.status).toBe(201);
  const month = d.body.date.slice(0, 7);
  const j = (await call("GET", `/reports/gstr1/json?month=${month}`)).body;
  expect(j.b2cs.every((r: { rt: number }) => r.rt > 0)).toBe(true);
  expect(j.nil.inv).toEqual([{ sply_ty: "INTRAB2C", expt_amt: 500, nil_amt: 1000, ngsup_amt: 200 }]);
  const b = (await call("GET", `/reports/gstr3b?month=${month}`)).body;
  expect(b.s31.c.taxable).toBe(1500);
  expect(b.s31.e.taxable).toBe(200);
  expect(b.s31.a.taxable).toBe(1000);
});

it("an export goes to the exp block, an SEZ sale is typed SEWP, and reverse-charge bills feed 3.1(d) and 4A(3)", async () => {
  const p = (await call("POST", "/parties", { name: "Exp Buyer", kinds: ["customer"], phone: "9500000502", gstin: g("27AABCU9603R1Z"), stateCode: "27" })).body.id as string;
  const q = (await call("POST", "/parties", { name: "Transport Supplier", kinds: ["vendor"], phone: "9500000503" })).body.id as string;
  const ex = await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, supplyType: "export_with_tax", lines: [{ variantId: taxable, qty: 1, rate: 1000, taxPct: 18 }] });
  const sez = await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, supplyType: "sez_with_tax", lines: [{ variantId: taxable, qty: 1, rate: 2000, taxPct: 18 }] });
  expect(ex.status).toBe(201); expect(sez.status).toBe(201);
  const bill = await call("POST", "/purchase/bills", { partyId: q, godownId: godown, vendorBillNo: "T-1", reverseCharge: true, lines: [{ variantId: taxable, qty: 1, rate: 1000, taxPct: 5 }] });
  expect(bill.status).toBe(201);
  const month = ex.body.date.slice(0, 7);
  const j = (await call("GET", `/reports/gstr1/json?month=${month}`)).body;
  expect(j.exp[0]).toMatchObject({ exp_typ: "WPAY" });
  expect(j.exp[0].inv).toHaveLength(1);
  expect(JSON.stringify(j.b2b)).toContain("SEWP");
  const b = (await call("GET", `/reports/gstr3b?month=${month}`)).body;
  expect(b.s31.d.taxable).toBe(1000);
  expect(b.s4.available[2].igst + b.s4.available[2].cgst + b.s4.available[2].sgst).toBe(50);
});

it("a product with a price slab is taxed at the higher rate once the net unit price passes the limit", async () => {
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  const vid = (await call("POST", "/products", { designNo: "SL-1", name: "Saree", hsn: "5208", slabLimit: 2500, slabPct: 18, sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: vid, qty: 10 }] });
  const p = (await call("POST", "/parties", { name: "Slab Buyer", kinds: ["customer"], phone: "9500000504" })).body.id as string;
  const cheap = (await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vid, qty: 1, rate: 2000, taxPct: 5 }] })).body;
  const dear = (await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vid, qty: 1, rate: 3000, taxPct: 5 }] })).body;
  const discounted = (await call<SalesDoc>("POST", "/sales/invoices", { partyId: p, godownId: godown, lines: [{ variantId: vid, qty: 1, rate: 3000, taxPct: 5, discPct: 20 }] })).body;
  expect(cheap.lines[0]!.taxPct).toBe(5);
  expect(dear.lines[0]!.taxPct).toBe(18);
  expect(discounted.lines[0]!.taxPct).toBe(5);   // 3000 less 20% = 2400, under the limit
});

it("a receipt not set against any invoice shows as an advance on GSTR-1", async () => {
  await call("POST", "/accounts", { name: "Till", kind: "cash", book: "gst", openingAmount: 0 });
  const cash = (await call("GET", "/accounts")).body.find((a: { name: string }) => a.name === "Till").id as string;
  const p = (await call("POST", "/parties", { name: "Advance Buyer", kinds: ["customer"], phone: "9500000505" })).body.id as string;
  const pay = await api.app.inject({ method: "POST", url: `/teams/${o.teamId}/payments`, headers: { authorization: `Bearer ${o.token}`, "idempotency-key": "adv-test-key-123456-abcdefgh" }, payload: { partyId: p, accountId: cash, amount: 777 } });
  expect(pay.statusCode).toBeLessThan(300);
  const month = new Date().toISOString().slice(0, 7);
  const g1 = (await call("GET", `/reports/gstr1?month=${month}`)).body;
  expect(g1.advances).toEqual([expect.objectContaining({ party: "Advance Buyer", amount: 777 })]);
});

it("a debit note to a customer raises the bill and goes to GSTR-1 as ntty D in cdnr", async () => {
  const buyer = (await call("POST", "/parties", { name: "Reg Buyer", kinds: ["customer"], phone: "9500000611", gstin: g("24AAACT1234A1Z"), stateCode: "24" })).body.id as string;
  const inv = (await call<SalesDoc>("POST", "/sales/invoices", { partyId: buyer, godownId: godown, lines: [{ variantId: taxable, qty: 1, rate: 1000, taxPct: 5 }] })).body;
  const dn = await call<SalesDoc>("POST", `/sales/docs/${inv.id}/value-note`, { type: "debit", amount: 200, reason: "Rate increase" });
  expect(JSON.stringify(dn.body)).not.toContain("message");
  expect(dn.body).toMatchObject({ kind: "invoice", total: 210 });
  const j = (await call("GET", `/reports/gstr1/json?month=${inv.date.slice(0, 7)}`)).body;
  expect(JSON.stringify(j.cdnr)).toContain('"ntty":"D"');
});
