import { describe, expect, it } from "vitest";
import { CreateTeamSchema, SignUpSchema, gstinCheckChar } from "@dhagabook/shared";
import { HOME_STATES, accountProblem, blankBusiness, businessBody, businessProblem, withGstin } from "./setup-logic";

const acc = { name: "Asha", email: " Asha@Shop.com ", password: "ten-letters" };
const biz = { ...blankBusiness, name: "Asha Stores", phone: "98250 12345", state: "Gujarat", city: "Surat" };
const G = "24ABCDE1234F1Z", good = G + gstinCheckChar(G);

describe("create account", () => {
  it("asks for the first thing missing", () => {
    expect(accountProblem({ ...acc, name: " " })).toMatch(/name/);
    expect(accountProblem({ ...acc, email: "asha@shop" })).toMatch(/email/);
    expect(accountProblem({ ...acc, password: "123456789" })).toMatch(/10/);
  });
  it("lets through what the server takes", () => {
    expect(accountProblem(acc)).toBe("");
    expect(SignUpSchema.safeParse({ ...acc, email: acc.email.trim().toLowerCase() }).success).toBe(true);
  });
});

describe("set up your business", () => {
  it("works without a GST number", () => {
    expect(businessProblem(biz)).toBe("");
    expect(CreateTeamSchema.safeParse(businessBody(biz)).success).toBe(true);
  });
  it("fills the state from the GST number and cleans it", () => {
    const f = withGstin({ ...biz, state: "" }, ` ${good.toLowerCase()} `);
    expect(f).toMatchObject({ gstin: good, state: "Gujarat" });
    expect(businessProblem(f)).toBe("");
    expect(CreateTeamSchema.safeParse(businessBody(f)).success).toBe(true);
  });
  it("keeps the chosen state when the GST number is cleared", () => expect(withGstin(biz, "").state).toBe("Gujarat"));
  it("says what is wrong", () => {
    expect(businessProblem({ ...biz, name: "A" })).toMatch(/business name/);
    expect(businessProblem({ ...biz, phone: "12345" })).toMatch(/phone/);
    expect(businessProblem({ ...biz, gstin: "24ABC" })).toMatch(/Leave it empty/);
    expect(businessProblem({ ...biz, state: "" })).toMatch(/state/);
    expect(businessProblem({ ...biz, gstin: good, state: "Maharashtra" })).toMatch(/does not match/);
    expect(businessProblem({ ...biz, city: "" })).toMatch(/city/);
  });
  it("only lists real states, each once", () => {
    const names = HOME_STATES.map((s) => s.value);
    expect(names).toContain("Gujarat");
    expect(new Set(names).size).toBe(names.length);
  });
});
