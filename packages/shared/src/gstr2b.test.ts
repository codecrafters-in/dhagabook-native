import { describe, expect, it } from "vitest";
import { matchGstr2b, parseGstr2b, type Gstr2bBill } from "./gstr2b";

const bill = (id: string, no: string, gstin: string, tax: number): Gstr2bBill => ({ id, number: `B-${id}`, vendorBillNo: no, party: "V", gstin, date: "2026-04-05", taxable: 1000, cgst: tax / 2, sgst: tax / 2, igst: 0 });

describe("GSTR-2B", () => {
  it("reads the portal JSON and a CSV", () => {
    const j = JSON.stringify({ data: { docdata: { b2b: [{ ctin: "24AAAAA0000A1Z5", inv: [{ inum: "INV-001", dt: "05-04-2026", itms: [{ itm_det: { txval: 1000, camt: 25, samt: 25, iamt: 0 } }] }] }] } } });
    expect(parseGstr2b(j)).toEqual([{ gstin: "24AAAAA0000A1Z5", invoiceNo: "INV-001", date: "2026-04-05", taxable: 1000, cgst: 25, sgst: 25, igst: 0 }]);
    expect(parseGstr2b("gstin,invoice,date,taxable,cgst,sgst,igst\n24AAAAA0000A1Z5,INV-2,05/04/2026,500,0,0,90")?.[0]).toMatchObject({ invoiceNo: "INV-2", igst: 90, date: "2026-04-05" });
    expect(parseGstr2b("hello")).toBeNull();
  });
  it("sorts bills into matched, mismatch, missing in books and missing on the portal", () => {
    const rows = [
      { gstin: "24AAAAA0000A1Z5", invoiceNo: "inv 001", date: "", taxable: 1000, cgst: 25, sgst: 25, igst: 0 },
      { gstin: "24AAAAA0000A1Z5", invoiceNo: "INV-002", date: "", taxable: 1000, cgst: 45, sgst: 45, igst: 0 },
      { gstin: "24AAAAA0000A1Z5", invoiceNo: "INV-003", date: "", taxable: 1000, cgst: 10, sgst: 10, igst: 0 },
    ];
    const r = matchGstr2b(rows, [bill("1", "INV-001", "24AAAAA0000A1Z5", 50), bill("2", "INV-002", "24AAAAA0000A1Z5", 50), bill("4", "INV-004", "24AAAAA0000A1Z5", 30)]);
    expect(r.matched).toHaveLength(1); expect(r.mismatch).toHaveLength(1); expect(r.mismatch[0]!.diff).toBe(40);
    expect(r.missingInBooks.map((x) => x.invoiceNo)).toEqual(["INV-003"]);
    expect(r.missingOnPortal.map((b) => b.id)).toEqual(["4"]);
    expect(r.claimable).toBe(50); expect(r.atRisk).toBe(30);
  });
});
