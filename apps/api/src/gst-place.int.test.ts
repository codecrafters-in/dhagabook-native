import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { gstinCheckChar, type Gstr1, type Gstr3b, type DayEntries, type NumberingSeries } from "@dhagabook/shared";
import { bootApi, type TestApi } from "./testing/api";

let api: TestApi;
let o: Awaited<ReturnType<TestApi["newOwner"]>>;
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = <R = any>(method: string, path: string, body?: unknown) => api.call<R>(method, `/teams/${o.teamId}${path}`, { token: o.token, body });
const gstin = (b14: string) => b14 + gstinCheckChar(b14);
const SURAT = gstin("24AABCU9603R1Z"), PUNE = gstin("27AABCU9603R1Z");
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ok = (r: { status: number; body: any }, what: string) => { if (r.status >= 300) throw new Error(`${what} ${r.status} ${JSON.stringify(r.body)}`); return r.body.id as string; };
let godown: string, v: string, ph = 9400000010;
const party = async (name: string, extra: object, kinds = ["customer"]) => ok(await call("POST", "/parties", { name, kinds, phone: String(ph++), ...extra }), `party ${name}`);
const invoice = async (partyId: string, lines: object[], extra: object = {}) => ok(await call("POST", "/sales/invoices", { partyId, godownId: godown, lines, ...extra }), "invoice");
const doc = async (id: string) => (await call("GET", `/sales/docs/${id}`)).body;
const month = new Date().toISOString().slice(0, 7);

beforeAll(async () => {
  api = await bootApi();
  o = await api.newOwner("gstplace");
  expect((await call("PUT", "/company", { legalName: "Surat Textiles", gstin: SURAT, address: "1 Ring Road", city: "Surat", state: "Gujarat", pincode: "395003" })).status).toBe(200);
  const sizes = (await call("GET", "/masters/sizes")).body as { id: string }[];
  godown = (await call("GET", "/masters/godowns")).body[0].id;
  v = (await call("POST", "/products", { designNo: "GP-1", name: "Cloth GP-1", hsn: "5208", sizeIds: [sizes[0]!.id] })).body.variants[0].id as string;
  await call("POST", "/stock/adjust", { godownId: godown, lines: [{ variantId: v, qty: 100000 }] });
});
afterAll(async () => { await api.app.close(); });

describe("place of supply and tax head", () => {
  it("a customer with an other-state GSTIN and no saved state is charged IGST", async () => {
    const p = await party("Pune Buyer", { gstin: PUNE });
    const d = await doc(await invoice(p, [{ variantId: v, qty: 10, rate: 100, taxPct: 5 }]));
    expect(d).toMatchObject({ igst: 50, cgst: 0, sgst: 0, placeOfSupply: "27", taxWarning: null });
  });
  it("a credit note repeats the invoice's place and tax head (IGST), whatever the customer's state is now", async () => {
    const p = await party("Surat Buyer", { stateCode: "24" });
    const inv = await invoice(p, [{ variantId: v, qty: 10, rate: 100, taxPct: 5 }], { placeOfSupply: "27" });
    expect(await doc(inv)).toMatchObject({ igst: 50, cgst: 0 });
    const cn = ok(await call("POST", `/sales/docs/${inv}/credit-note`, { reason: "Returned", godownId: godown, lines: [{ variantId: v, qty: 4 }] }), "credit note");
    expect(await doc(cn)).toMatchObject({ placeOfSupply: "27", igst: 20, cgst: 0, sgst: 0, kind: "credit_note" });
  });
  it("same-state GSTIN billed IGST or other-state GSTIN billed CGST+SGST shows a warning", async () => {
    const p = await party("Pune Buyer 2", { gstin: gstin("27AAACL1234A1Z"), stateCode: "27" });
    const d = await doc(await invoice(p, [{ variantId: v, qty: 1, rate: 100, taxPct: 5 }], { placeOfSupply: "24" }));
    expect(d).toMatchObject({ cgst: 2.5, sgst: 2.5, igst: 0 });
    expect(d.taxWarning).toMatch(/another state/);
  });
});

describe("GSTR-1", () => {
  let big: string;
  it("an inter-state retail sale of Rs 4,72,000 is B2CL, invoice by invoice, and not in b2cs", async () => {
    const p = await party("Jaipur Retail", { stateCode: "08" });
    big = await invoice(p, [{ variantId: v, qty: 1000, rate: 400, taxPct: 18 }]);
    const small = await invoice(p, [{ variantId: v, qty: 10, rate: 100, taxPct: 18 }]);
    const g = (await call<Gstr1>("GET", `/reports/gstr1?month=${month}`)).body;
    const bigNo = (await doc(big)).number;
    expect(g.b2cl).toEqual([expect.objectContaining({ number: bigNo, taxable: 400000, igst: 72000, total: 472000 })]);
    expect(g.b2c.find((r) => r.place.startsWith("08") && r.rate === 18)).toMatchObject({ head: "inter", taxable: 1000, invoices: 1 });
    expect(small).toBeTruthy();
    const j = (await call("GET", `/reports/gstr1/json?month=${month}`)).body;
    expect(j.b2cl).toEqual([{ pos: "08", inv: [expect.objectContaining({ inum: bigNo, val: 472000, itms: [{ num: 1, itm_det: { rt: 18, txval: 400000, iamt: 72000, csamt: 0 } }] })] }]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(j.b2cs.find((r: any) => r.pos === "08")).toMatchObject({ txval: 1000, sply_ty: "INTER", iamt: 180, camt: 0 });
  });
  it("B2CS never mixes IGST with CGST+SGST in one row", async () => {
    const g = (await call<Gstr1>("GET", `/reports/gstr1?month=${month}`)).body;
    for (const r of g.b2c) expect(r.head === "inter" ? r.cgst + r.sgst : r.igst).toBe(0);
  });
  it("the HSN summary takes credit notes out", async () => {
    const g = (await call<Gstr1>("GET", `/reports/gstr1?month=${month}`)).body;
    const h = g.hsn.find((x) => x.hsn === "5208" && x.rate === 5)!;
    expect(h.qty).toBe(10 + 10 + 1 - 4);
  });
  it("documents issued: one row per series, from/to by number", async () => {
    const g = (await call<Gstr1>("GET", `/reports/gstr1?month=${month}`)).body;
    const inv = g.documents.filter((d) => d.type.startsWith("Invoices"));
    expect(inv).toHaveLength(1);
    expect(inv[0]).toMatchObject({ total: g.invoiceCount, cancelled: 0 });
    expect(inv[0]!.from < inv[0]!.to).toBe(true);
  });
});

describe("invoice numbers follow the invoice date", () => {
  it("1 Apr 2027 starts FY 27-28 at 0001 and does not touch this year's counter", async () => {
    const p = await party("Dated Buyer", { stateCode: "24" });
    const sid = (await call<NumberingSeries[]>("GET", "/numbering")).body.find((s) => s.docType === "invoice" && s.book === "gst")!.id;
    expect((await call("PATCH", `/numbering/${sid}`, { pattern: "FT/{FY}/{####}" })).status).toBe(200);
    const before = (await call<NumberingSeries[]>("GET", "/numbering")).body.find((s) => s.docType === "invoice" && s.book === "gst")!.next;
    const a = await doc(await invoice(p, [{ variantId: v, qty: 1, rate: 100, taxPct: 5 }], { date: "2027-04-01" }));
    const b = await doc(await invoice(p, [{ variantId: v, qty: 1, rate: 100, taxPct: 5 }], { date: "2027-04-02" }));
    const old = await doc(await invoice(p, [{ variantId: v, qty: 1, rate: 100, taxPct: 5 }], { date: "2026-03-31" }));
    expect(a.number).toBe("FT/27-28/0001");
    expect(b.number).toBe("FT/27-28/0002");
    expect(old.number).toBe("FT/25-26/0001");
    expect((await call<NumberingSeries[]>("GET", "/numbering")).body.find((s) => s.docType === "invoice" && s.book === "gst")!.next).toBe(before);
  });
});

describe("GSTR-3B input credit", () => {
  it("leaves out bills of suppliers with no GSTIN and lists them as not eligible", async () => {
    const reg = await party("Registered Mill", { gstin: gstin("29AABCU9603R1Z"), stateCode: "29" }, ["vendor"]);// 
    const unreg = await party("Unregistered Mill", { stateCode: "24" }, ["vendor"]);
    const bill = (partyId: string, n: string) => call("POST", "/purchase/bills", { partyId, godownId: godown, vendorBillNo: n, lines: [{ variantId: v, qty: 10, rate: 100, taxPct: 5 }] });
    expect((await bill(reg, "R-1")).status).toBe(201);
    expect((await bill(unreg, "U-1")).status).toBe(201);
    const b = (await call<Gstr3b>("GET", `/reports/gstr3b?month=${month}`)).body;
    expect(b.itc.igst + b.itc.cgst + b.itc.sgst).toBe(50);       // only the registered vendor's 5% on 1,000
    expect(b.itcBlocked).toMatchObject({ bills: 1, cgst: 25, sgst: 25 });
    expect(b.s4.ineligible[1]).toMatchObject({ cgst: 25, sgst: 25 });
  });
});

describe("day book", () => {
  it("lists money movements only: no invoices or bills, and the old second endpoint is gone", async () => {
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
    const d = (await call<DayEntries>("GET", `/reports/day-book?from=${today}&to=${today}`)).body;
    expect(d.rows.every((r) => ["receipt", "payment", "expense", "transfer"].includes(r.kind))).toBe(true);
    expect(d.totalIn).toBe(0);
    expect((await call("GET", `/reports/daybook?from=${today}&to=${today}`)).status).toBe(404);
  });
});
