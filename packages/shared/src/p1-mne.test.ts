import { describe, expect, it } from "vitest";
import { CompanySchema } from "./index";

describe("company contact and bank checks", () => {
  const ok = (o: object) => CompanySchema.safeParse({ legalName: "X", ...o }).success;
  it("refuses nonsense phone, email, pincode and account number", () => {
    expect(ok({ phone: "abc" })).toBe(false);
    expect(ok({ email: "notanemail" })).toBe(false);
    expect(ok({ pincode: "12" })).toBe(false);
    expect(ok({ bankAccount: "abc" })).toBe(false);
  });
  it("accepts real ones and empty", () => {
    expect(ok({ phone: "+91 98250 10009", email: "a@b.in", pincode: "395003", bankAccount: "123456789012" })).toBe(true);
    expect(ok({})).toBe(true);
  });
});

import { DOC_TEMPLATE } from "./index";
describe("document WhatsApp templates", () => {
  it("a quotation is never sent with the order-confirmed template", () => {
    expect(DOC_TEMPLATE.quotation).not.toContain("sale");
    expect(DOC_TEMPLATE.quotation).toEqual(["quotation_ready"]);
  });
});
