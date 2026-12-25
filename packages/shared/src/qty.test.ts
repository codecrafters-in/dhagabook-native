import { describe, expect, it } from "vitest";
import { AdjustSchema, AlertSchema, CountSchema, TransferSchema } from "./stock";
import { SalesLineSchema, CreditNoteSchema } from "./sales";
import { PoReceiveSchema, PurchaseOrderSchema } from "./purchase-orders";
import { fmtQty, roundQty } from "./qty";

const id = "11111111-1111-4111-8111-111111111111";
describe("decimal quantities", () => {
  it("keeps metres with decimals in every quantity schema", () => {
    expect(SalesLineSchema.parse({ variantId: id, qty: 12.5, rate: 100 }).qty).toBe(12.5);
    expect(AdjustSchema.parse({ godownId: id, lines: [{ variantId: id, qty: -30.5 }] }).lines[0]!.qty).toBe(-30.5);
    expect(CountSchema.parse({ godownId: id, lines: [{ variantId: id, counted: 85.5 }] }).lines[0]!.counted).toBe(85.5);
    expect(TransferSchema.parse({ fromGodownId: id, toGodownId: "22222222-2222-4222-8222-222222222222", lines: [{ variantId: id, qty: 0.4 }] }).lines[0]!.qty).toBe(0.4);
    expect(PoReceiveSchema.parse({ godownId: id, lines: [{ variantId: id, qty: 11.5 }] }).lines[0]!.qty).toBe(11.5);
    expect(PurchaseOrderSchema.parse({ partyId: id, lines: [{ variantId: id, qty: 10.5, rate: 1 }] }).lines[0]!.qty).toBe(10.5);
    expect(CreditNoteSchema.parse({ reason: "short", lines: [{ variantId: id, qty: 2.5 }] }).lines[0]!.qty).toBe(2.5);
    expect(AlertSchema.parse({ below: 50.5 }).below).toBe(50.5);
  });
  it("rounds to 3 places, refuses zero and negatives where they make no sense", () => {
    expect(SalesLineSchema.parse({ variantId: id, qty: 0.1 + 0.2, rate: 1 }).qty).toBe(0.3);
    expect(SalesLineSchema.safeParse({ variantId: id, qty: 0, rate: 1 }).success).toBe(false);
    expect(SalesLineSchema.safeParse({ variantId: id, qty: -1, rate: 1 }).success).toBe(false);
  });
  it("shows up to 3 decimals and trims zeros", () => {
    expect(fmtQty(12.5)).toBe("12.5");
    expect(fmtQty(90)).toBe("90");
    expect(fmtQty(0.4)).toBe("0.4");
    expect(fmtQty(12.3456)).toBe("12.346");
    expect(fmtQty(100)).toBe("100");
    expect(roundQty(1.0005)).toBe(1.001);
  });
});
