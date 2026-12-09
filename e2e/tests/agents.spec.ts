import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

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
  for (const h of ["Agent", "City", "Commission", "Customers", "Sales this month", "Commission due"]) await expect(page.getByRole("columnheader", { name: h, exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "2% on payment received, 1 rule" })).toBeVisible();
  await clean(page);

  await page.getByRole("button", { name: "Open Rakesh Bhai" }).click();
  const dlg = page.getByRole("dialog", { name: "Rakesh Bhai, commission" });
  await expect(dlg.getByTestId("agent-due")).toContainText("₹3,000");
  await expect(dlg.getByRole("cell", { name: "Sarees", exact: true })).toBeVisible();

  let rule = "";
  await page.route("**/teams/t1/commission/agents/a1/rules", (r) => { rule = r.request().postData() ?? ""; return r.fulfill({ json: { id: "r2" } }); });
  // Customers are listed straight away (no typing needed), and each shows its name and city.
  await expect(dlg.getByRole("button", { name: /Fashion Hub/ })).toBeVisible();
  await expect(dlg.getByRole("button", { name: /Raj Textiles/ })).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Add rule" })).toBeDisabled();
  await dlg.getByRole("button", { name: "Category", exact: true }).click();
  await dlg.getByRole("button", { name: "Kurtas" }).click();
  await dlg.getByLabel("Commission %").fill("7.5");
  await dlg.getByRole("button", { name: "Add rule" }).click();
  await expect.poll(() => rule).toContain('"scope":"category","targetId":"c2","rate":7.5');
  await dlg.getByRole("button", { name: "Customer", exact: true }).click();
  await dlg.getByRole("button", { name: /Fashion Hub/ }).click();
  await dlg.getByLabel("Commission %").fill("3");
  await dlg.getByRole("button", { name: "Add rule" }).click();
  await expect.poll(() => rule).toContain('"scope":"customer","targetId":"p1","rate":3');

  await dlg.getByRole("tab", { name: "Statement" }).click();
  await expect(dlg.getByTestId("stmt-totals")).toContainText("₹3,500");
  await expect(dlg.getByRole("cell", { name: "Fashion Hub" })).toBeVisible();
  await clean(page);

  let payout = "";
  await page.route("**/teams/t1/commission/agents/a1/payouts", (r) => { payout = r.request().postData() ?? ""; return r.fulfill({ status: 201, json: { id: "p2" } }); });
  await dlg.getByRole("button", { name: "Record payout" }).click();
  const pd = page.getByRole("dialog", { name: "Record payout" });
  await pd.getByLabel("Amount").fill("1500");
  await pd.getByLabel("Mode").selectOption("bank");
  await pd.getByRole("button", { name: "Save payout" }).click();
  await expect.poll(() => payout).toContain('"amount":1500');
  await expect.poll(() => payout).toContain('"mode":"bank"');
});

test("empty state", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/commission/agents", (r) => r.fulfill({ json: { rows: [], agents: 0, customers: 0, salesMonth: 0, earned: 0, paid: 0, due: 0 } }));
  await page.goto("/app/agents");
  await expect(page.getByText("No agents found.")).toBeVisible();
  await clean(page);
});
