import { expect, test, type Locator, type Page } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

/** The app's own dropdown: a button named by its label ("Mode", or "Mode: Cash" with what is chosen) opens a list of options. */
const choose = async (scope: Page | Locator, label: string, option: string | RegExp) => {
  await scope.getByRole("button", { name: new RegExp(`^${label}(:|$)`) }).click();
  await scope.getByRole("listbox", { name: label, exact: true }).getByRole("option", { name: option, exact: true }).click();
};

const agent = { id: "a1", name: "Rakesh Bhai", city: "Surat", phone: "9000000001", commissionRate: 2, commissionBasis: "payment", customers: 4, salesMonth: 250000, earned: 6000, reversed: 1000, paid: 2000, due: 3000, rules: 1 };
const detail = { agent, rules: [{ id: "r1", scope: "category", targetId: "c1", targetName: "Sarees", rate: 5 }] };
const stmt = { from: "2026-12-01", to: "2026-12-08", opening: 500, earned: 6000, reversed: 1000, paid: 2000, due: 3500, rows: [
  { id: "e1", date: "2026-12-02", kind: "earned", ref: "RC-0001", party: "Fashion Hub", base: 100000, rate: 5, amount: 5000 },
  { id: "p1", date: "2026-12-05", kind: "paid", ref: "Bank UTR1", party: "", base: 0, rate: 0, amount: -2000 }] };

test("agents list, rules, statement and payout", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/commission/agents", (r) => r.fulfill({ json: { rows: [agent], agents: 1, customers: 4, salesMonth: 250000, earned: 5000, paid: 2000, due: 3000 } }));
  await page.route("**/teams/t1/commission/agents/a1", (r) => r.fulfill({ json: detail }));
  await page.route("**/teams/t1/commission/agents/a1/statement?*", (r) => r.fulfill({ json: stmt }));
  await page.route("**/teams/t1/categories", (r) => r.fulfill({ json: [{ id: "c1", name: "Sarees", archived: false }, { id: "c2", name: "Kurtas", archived: false }] }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [{ id: "p1", name: "Fashion Hub", kinds: ["customer"], city: "Surat" }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Fashion Hub", kinds: ["customer"], city: "Surat", phone: "9000000002" }, { id: "p2", name: "Raj Textiles", kinds: ["customer"], city: "Rajkot", phone: "" }], nextCursor: null } }));
  await page.goto("/app/agents");
  await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible();
  await expect(page.getByTestId("kpi-due")).toContainText("₹3,000");
  await expect(page.getByTestId("kpi-earned")).toContainText("₹5,000");
  for (const h of ["Agent", "City", "Commission", "Customers", "Sales this month (before GST)", "Net earned", "Paid", "Commission due"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: /^(Net earned )?₹5,000$/ })).toBeVisible(); // earned less reversed; on a phone each cell carries its heading
  await expect(page.getByRole("cell", { name: /^(Commission )?2% on payment received, 1 rule$/ })).toBeVisible();
  await clean(page);

  // The whole row opens the agent's page (not just the Open button).
  await page.getByRole("cell", { name: "Surat" }).click();
  await expect(page).toHaveURL(/\/app\/agents\/a1$/);
  await expect(page.getByRole("heading", { name: "Rakesh Bhai" })).toBeVisible();
  await expect(page.getByTestId("agent-due")).toContainText("₹3,000");
  await expect(page.getByRole("cell", { name: /^(Name )?Sarees$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add rule" })).toHaveCount(0);
  await page.getByRole("tab", { name: "Statement" }).click();
  await expect(page.getByTestId("stmt-totals")).toContainText("₹3,500");
  await expect(page.getByRole("cell", { name: "Fashion Hub" })).toBeVisible();
  await clean(page);

  let payout = "";
  await page.route("**/teams/t1/commission/agents/a1/payouts", (r) => { payout = r.request().postData() ?? ""; return r.fulfill({ status: 201, json: { id: "p2" } }); });
  await page.getByRole("button", { name: "Record payout" }).click();
  const pd = page.getByRole("dialog", { name: "Record payout" });
  await pd.getByLabel("Amount").fill("1500");
  await choose(pd, "Mode", "Bank transfer");
  await pd.getByRole("button", { name: "Save payout" }).click();
  await expect.poll(() => payout).toContain('"amount":1500');
  await expect.poll(() => payout).toContain('"mode":"bank"');
});

const full = (extra: object = {}) => ({ id: "a1", name: "Rakesh Bhai", kinds: ["agent"], phone: "9000000001", city: "Surat", gstin: "", archived: false, email: "", stateCode: "24", address: "", pincode: "", pricelistId: null, agentId: null, notes: "", openings: [], receivable: 0, payable: 0, pan: "", contactPerson: "", deliveryAddress: "", creditLimit: 0, creditDays: 30, bankAccountName: "", bankAccountNo: "", bankIfsc: "", extra: [], pricelistName: "", owes: 0, owe: 0, lastPayment: null, commissionRate: 2, commissionBasis: "payment", ...extra });

test("agent form: rules are set while creating and edited on the same form", async ({ page }, info) => {
  await boot(page);
  const calls: string[] = [];
  await page.route("**/teams/t1/categories", (r) => r.fulfill({ json: [{ id: "c1", name: "Sarees", archived: false }, { id: "c2", name: "Kurtas", archived: false }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Fashion Hub", kinds: ["customer"], city: "Surat", phone: "9000000002" }], nextCursor: null } }));
  await page.route("**/teams/t1/parties", (r) => r.fulfill({ status: 201, json: { id: "a1" } }));
  await page.route("**/teams/t1/commission/agents/a1/rules", (r) => { calls.push("set " + r.request().postData()); return r.fulfill({ json: { id: "r9" } }); });
  await page.route("**/teams/t1/commission/rules/r1", (r) => { calls.push("del"); return r.fulfill({ json: {} }); });
  await page.route("**/teams/t1/commission/agents/a1", (r) => r.fulfill({ json: detail }));
  await page.route("**/teams/t1/commission/agents/a1/statement?*", (r) => r.fulfill({ json: stmt }));
  await page.route("**/teams/t1/parties/a1", (r) => r.fulfill({ json: full() }));
  await page.route("**/teams/t1/parties/a1/ledger*", (r) => r.fulfill({ json: { rows: [], closing: 0 } }));
  await page.goto("/app/parties/new?kind=agent");
  await expect(page.getByRole("heading", { name: "Commission rules" })).toBeVisible();
  await page.getByLabel("Business name").fill("Rakesh Bhai");
  await page.getByRole("button", { name: "Category", exact: true }).click();
  await page.getByRole("button", { name: "Kurtas" }).click();
  await page.getByLabel("Commission %").fill("6");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("cell", { name: /^(Name )?Kurtas$/ })).toBeVisible();
  await page.getByRole("button", { name: "Save party" }).click();
  await expect.poll(() => calls.join("|")).toContain('"scope":"category","targetId":"c2","rate":6');
  await expect(page).toHaveURL(/\/app\/agents\/a1$/);

  calls.length = 0;
  if (info.project.name === "phone") { await page.getByRole("button", { name: "More actions" }).click(); await page.getByRole("menuitem", { name: "Edit", exact: true }).click(); }
  else await page.getByRole("link", { name: "Edit" }).click();
  await expect(page.getByRole("cell", { name: /^(Name )?Sarees$/ })).toBeVisible();
  await page.getByRole("button", { name: "Remove rule for Sarees" }).click();
  await page.getByRole("button", { name: "Save party" }).click();
  await expect.poll(() => calls.join("|")).toContain("del");
  await clean(page);
});

test("empty state", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/commission/agents", (r) => r.fulfill({ json: { rows: [], agents: 0, customers: 0, salesMonth: 0, earned: 0, paid: 0, due: 0 } }));
  await page.goto("/app/agents");
  await expect(page.getByText("No agents yet. Add one to start tracking commission.")).toBeVisible();
  await clean(page);
});

test("an agent can be deleted from the list; one with documents is offered Archive instead", async ({ page }) => {
  await boot(page);
  const calls: string[] = [];
  await page.route("**/teams/t1/commission/agents", (r) => r.fulfill({ json: { rows: [agent], agents: 1, customers: 4, salesMonth: 0, earned: 0, paid: 0, due: 0 } }));
  await page.route("**/teams/t1/parties/a1", (r) => {
    const m = r.request().method(); calls.push(m);
    if (m === "DELETE") return r.fulfill({ status: 409, json: { message: "This party has documents" } });
    return r.fulfill({ json: {} });
  });
  await page.goto("/app/agents");
  await page.getByRole("button", { name: "Delete Rakesh Bhai" }).click();
  await page.getByRole("dialog", { name: "Delete Rakesh Bhai?" }).getByRole("button", { name: "Delete" }).click();
  const dlg = page.getByRole("dialog", { name: "Archive Rakesh Bhai?" });
  await expect(dlg).toContainText("cannot be deleted");
  await dlg.getByRole("button", { name: "Archive" }).click();
  await expect.poll(() => calls).toEqual(["DELETE", "PATCH"]);
});
