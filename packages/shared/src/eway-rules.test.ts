import { describe, expect, it } from "vitest";
import { CreateTeamSchema } from "./teams";
import { EInvoiceDoneSchema, EWayExtendSchema, EWayPartBSchema, EWayUpdateSchema, ewayMaxDays, normVehicleNo, vehicleNoProblem } from "./ext-modules";
import { gstinCheckChar } from "./gstin";
import { paperOf } from "./settings";

describe("vehicle number", () => {
  it("accepts Indian formats, ignoring spaces, dashes and case", () => {
    for (const v of ["GJ05AB1234", "gj 05 ab 1234", "MH-12-CD-4321", "DL1C1234", "KA01A1234", "UP80AB1234", "22BH1234AB", ""]) expect(vehicleNoProblem(v)).toBeNull();
    expect(normVehicleNo("gj 05-ab 1234")).toBe("GJ05AB1234");
  });
  it("refuses things that are not vehicle numbers", () => {
    for (const v of ["MH12AB1", "ABC", "1234", "GJ-5-ZZZZZ-12", "X"]) expect(vehicleNoProblem(v)).toMatch(/GJ05AB1234/);
    expect(EWayUpdateSchema.safeParse({ vehicleNo: "bad" }).success).toBe(false);
    expect(EWayUpdateSchema.safeParse({ vehicleNo: "GJ05AB1234", distanceKm: 10 }).success).toBe(true);
    expect(EWayPartBSchema.safeParse({ vehicleNo: "", reason: 1 }).success).toBe(false);
  });
});

describe("validity rule", () => {
  it("is 1 day per 200 km (20 km if over dimensional), at least 1 day, 30 days when the distance is not known", () => {
    expect(ewayMaxDays(1)).toBe(1); expect(ewayMaxDays(200)).toBe(1); expect(ewayMaxDays(201)).toBe(2); expect(ewayMaxDays(600)).toBe(3);
    expect(ewayMaxDays(100, "O")).toBe(5); expect(ewayMaxDays(0)).toBe(30);
  });
  it("extend and e-invoice inputs are checked", () => {
    expect(EWayExtendSchema.safeParse({ validTill: "2026-12-20", remainingKm: 200, fromPlace: "Vapi", reason: 1 }).success).toBe(true);
    expect(EWayExtendSchema.safeParse({ validTill: "2026-12-20", remainingKm: 0, fromPlace: "Vapi", reason: 1 }).success).toBe(false);
    expect(EWayExtendSchema.safeParse({ validTill: "2026-12-20", remainingKm: 10, fromPlace: "", reason: 1 }).success).toBe(false);
    expect(EInvoiceDoneSchema.safeParse({ irn: "a".repeat(64), ackNo: "112233", ackDate: "2026-12-01" }).success).toBe(true);
    expect(EInvoiceDoneSchema.safeParse({ irn: "a".repeat(63), ackNo: "112233", ackDate: "2026-12-01" }).success).toBe(false);
    expect(EInvoiceDoneSchema.safeParse({ irn: "g".repeat(64), ackNo: "112233", ackDate: "2026-12-01" }).success).toBe(false);
    expect(EInvoiceDoneSchema.safeParse({ irn: "a".repeat(64), ackNo: "11x", ackDate: "2026-12-01" }).success).toBe(false);
    expect(EInvoiceDoneSchema.safeParse({ irn: "a".repeat(64), ackNo: "1", ackDate: "2099-01-01" }).success).toBe(false);
  });
});

describe("setup step", () => {
  const first = "27AABCU9603R1Z", gstin = first + gstinCheckChar(first);
  it("needs a name, checks a given GSTIN and keeps the state consistent with it", () => {
    expect(CreateTeamSchema.safeParse({ name: "Aura" }).success).toBe(true);
    expect(CreateTeamSchema.safeParse({ name: "A" }).success).toBe(false);
    expect(CreateTeamSchema.safeParse({ name: "Aura", gstin }).success).toBe(true);
    expect(CreateTeamSchema.safeParse({ name: "Aura", gstin: first + (gstinCheckChar(first) === "A" ? "B" : "A") }).success).toBe(false);
    expect(CreateTeamSchema.safeParse({ name: "Aura", gstin, state: "Maharashtra" }).success).toBe(true);
    expect(CreateTeamSchema.safeParse({ name: "Aura", gstin, state: "Gujarat" }).success).toBe(false);
    expect(CreateTeamSchema.safeParse({ name: "Aura", state: "Nowhere" }).success).toBe(false);
  });
});

describe("paper size", () => {
  it("maps what was saved to what is printed, old text included", () => {
    expect(paperOf("A4")).toBe("A4"); expect(paperOf("A5 landscape")).toBe("A5"); expect(paperOf("3 inch")).toBe("3 inch"); expect(paperOf("Thermal 3 inch")).toBe("3 inch");
    expect(paperOf("")).toBe("A4"); expect(paperOf(undefined)).toBe("A4"); expect(paperOf("Legal")).toBe("A4");
  });
});
