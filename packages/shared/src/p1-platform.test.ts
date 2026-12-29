import { describe, expect, it } from "vitest";
import { readyAccess, roleChoices, TeamRoleSchema, withNeeds, neededBy, accessForJob, accessOf, employeeLogin, CompanySchema, isMetaSample, ROLE_MATRIX, ROLE_MATRIX_ROLES, ROLE_PERMISSIONS, AUTO_INFO, AUTO_SAMPLE, can, MODULES, templateVarCount } from "./index";

describe("role matrix", () => {
  it("is built from the real permission table, so it cannot drift", () => {
    expect(ROLE_MATRIX_ROLES).toEqual(["owner", "manager", "accountant", "salesperson", "staff", "employee"]);
    const row = (area: string) => ROLE_MATRIX.find((r) => r.area === area)!.access;
    expect(row("GST and reports")).toEqual(["Full", "Full", "View", "View", "No access", "No access"]);
    expect(row("Products")[3]).toBe("Add and edit"); // salesperson may add and edit products
    expect(row("Company settings")[2]).toBe("View");  // accountant can view settings
    expect(row("Parties and ledger")[4]).toBe("View"); // godown keeper can view parties
    for (const m of ROLE_MATRIX) expect(m.access).toHaveLength(6);
  });
  it("agrees with can() for every role and module", () => {
    for (const r of ROLE_MATRIX_ROLES) for (const m of MODULES) {
      const a = accessOf(r, [m]);
      expect(a === "No access").toBe(!can(r, m, "view"));
      expect(ROLE_PERMISSIONS[r][m] === undefined).toBe(a === "No access");
    }
  });
});

describe("company GSTIN", () => {
  const base = { legalName: "X" };
  it("needs a real GSTIN with the right check character and state", () => {
    expect(CompanySchema.safeParse({ ...base, gstin: "24ABCDE1234F1Z6" }).success).toBe(true);
    expect(CompanySchema.safeParse({ ...base, gstin: "24ABCDE1234F1Z5" }).success).toBe(false);
    expect(CompanySchema.safeParse({ ...base, gstin: "24ABCDE1234F1Z6", state: "Gujarat" }).success).toBe(true);
    expect(CompanySchema.safeParse({ ...base, gstin: "24ABCDE1234F1Z6", state: "Delhi" }).success).toBe(false);
    expect(CompanySchema.safeParse({ ...base, gstin: "" }).success).toBe(true);
  });
});

describe("WhatsApp helpers", () => {
  it("recognises Meta sample templates", () => {
    for (const n of ["hello_world", "jaspers_market_order_confirmation_v1", "pos_order_ready", "event_ticket_confirmation", "product_showcase_3_cards", "job_sharing"]) expect(isMetaSample(n), n).toBe(true);
    for (const n of ["invoice", "payment_reminder", "sale", "invoice_ready"]) expect(isMetaSample(n), n).toBe(false);
  });
  it("sample values fill every blank an automatic message has", () => {
    for (const [e, info] of Object.entries(AUTO_INFO)) expect(AUTO_SAMPLE[e as keyof typeof AUTO_SAMPLE]).toHaveLength(info.vars.length);
    expect(templateVarCount("Hi {{1}}, {{2}}")).toBe(2);
  });
});

describe("an employee's app access", () => {
  it("follows the job title, and says nothing for other jobs", () => {
    expect(["Manager", "shop manager", "Sales man", "Accountant", "Godown Keeper", "Tailor", "Assistant to manager", "Owner", ""].map((j) => accessForJob(j))).toEqual(["manager", "manager", "salesperson", "accountant", "staff", "", "", "", ""]);
  });
  it("needs an email and a password only when there is access", () => {
    expect(employeeLogin("", "", "")).toEqual({});
    expect(employeeLogin("manager", "x", "long-password-1")).toHaveProperty("error");
    expect(employeeLogin("manager", "a@b.co", "short")).toHaveProperty("error");
    expect(employeeLogin("manager", " a@b.co ", "long-password-1")).toEqual({ login: { email: "a@b.co", password: "long-password-1", role: "manager" } });
  });
});

describe("roles a company makes itself", () => {
  it("open what they name and nothing else, never the team", () => {
    const a = withNeeds({ sales: "edit" });
    expect(a).toEqual({ sales: "edit", stock: "view", products: "view", parties: "view", masters: "view" });
    expect([can(a, "sales", "edit"), can(a, "sales", "delete"), can(a, "stock", "view"), can(a, "stock", "edit"), can(a, "purchase", "view"), can(a, "team", "view")]).toEqual([true, false, true, false, false, false]);
    expect(can({ team: "full" } as never, "team", "edit")).toBe(false);
    expect([can("custom", "sales", "view"), can({}, "sales", "view"), can(null, "sales", "view")]).toEqual([false, false, false]);
    expect(neededBy({ sales: "view" }).stock).toBe("Sales and bills");
    expect(withNeeds({ stock: "full", sales: "view" }).stock).toBe("full");
  });
  it("can start from a ready-made role and then allows the same", () => {
    for (const r of ["manager", "salesperson", "accountant", "staff"]) for (const m of MODULES) if (m !== "team") for (const a of ["view", "create", "edit", "delete"] as const) expect(`${r} ${m} ${a} ${can(readyAccess(r), m, a)}`).toBe(`${r} ${m} ${a} ${can(r, m, a)}`);
    expect(roleChoices([{ id: "r1", name: "Cashier", access: { payments: "create" }, people: 0 }]).at(-1)).toEqual({ value: "r1", label: "Cashier", info: "Payments and expenses: Add only" });
  });
  it("need a free name and at least one part", () => {
    const ok = (name: string, access: object) => TeamRoleSchema.safeParse({ name, access }).success;
    expect([ok("Cashier", { payments: "create" }), ok("Manager", { sales: "view" }), ok("godown-keeper", { sales: "view" }), ok("કેશિયર", { sales: "view" }), ok("Cashier", {}), ok("Boss", { team: "full" }), ok("X", { sales: "all" })]).toEqual([true, false, false, true, false, false, false]);
  });
  it("are suggested from the job title before the ready-made ones", () => {
    const own = [{ id: "r1", name: "Shop Manager" }, { id: "r2", name: "Tailor" }];
    expect(["shop manager", "Tailor ", "Manager", "Cook"].map((j) => accessForJob(j, own))).toEqual(["r1", "r2", "manager", ""]);
  });
});
