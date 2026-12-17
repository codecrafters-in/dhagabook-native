import { expect, test, type Page } from "@playwright/test";

const item = { variantId: "v1", sku: "D1", label: "Cotton", designNo: "D-1", name: "Cotton", colour: "Indigo", size: "58 inch", hex: "#334", rate: 1000, taxPct: 5, stock: 500, unit: "m", thumbUrl: null, colourImage: false };
const doc = { id: "d1", kind: "invoice", book: "gst", number: "INV-0451", status: "confirmed", partyId: "p1", partyName: "Mehta Fabrics", date: "2026-12-07", total: 10500, paid: 0, outstanding: 10500, pairId: null };
const acc = (id: string, kind: string) => ({ id, name: kind === "cash" ? "Cash in hand" : "State Bank", kind, book: "gst", openingAmount: 0, openingDate: "2026-04-01", archived: false });

async function confirmDialog(page: Page, accounts: object[], posted: Record<string, unknown>[]) {
  await page.addInitScript(() => localStorage.setItem("dhagabook.tokens", JSON.stringify({ accessToken: "a", refreshToken: "r", accessExpiresIn: 900 })));
  await page.route("**/teams/t1/**", (r) => r.fulfill({ json: [] }));
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "owner", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Main" }] }));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: { legalName: "Asha", gstin: "24ABCDE1234F1Z6", state: "Gujarat", fyStartMonth: 4 } }));
  const party = { id: "p1", name: "Mehta Fabrics", kinds: ["customer"], city: "Surat", phone: "" };
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [party], nextCursor: null } }));
  await page.route("**/teams/t1/parties/search*", (r) => r.fulfill({ json: [party] }));
  await page.route("**/teams/t1/sales/party-context*", (r) => r.fulfill({ json: { id: "p1", name: "Mehta Fabrics", gstin: "", stateCode: "24", creditDays: 30, creditLimit: 0, agentId: null, agentName: null, agentCommissionPct: 0, outstanding: 0, refundable: 0, phone: "" } }));
  await page.route("**/teams/t1/sales/items*", (r) => r.fulfill({ json: [item] }));
  await page.route("**/teams/t1/sales/invoices", (r) => r.fulfill({ status: 201, json: doc }));
  await page.route("**/teams/t1/accounts", (r) => r.fulfill({ json: accounts }));
  await page.route("**/teams/t1/payments", (r) => { posted.push(r.request().postDataJSON()); return r.fulfill({ status: 201, json: {} }); });
  await page.goto("/app/invoices/new");
  await page.getByLabel("Customer", { exact: true }).click();
  await page.getByRole("option", { name: "Mehta Fabrics Surat" }).click();
  await page.getByLabel("Add item").click();
  await page.getByRole("option", { name: /Cotton/ }).click();
  await page.keyboard.press("Escape");
  await page.getByLabel("Quantity of Cotton Indigo").fill("10");
  await page.getByLabel("Quantity of Cotton Indigo").blur(); // the phone hides the Confirm bar while a field is being typed in
  await page.getByRole("button", { name: "Confirm invoice" }).first().click();
  return page.getByRole("dialog");
}

test("one invoice paid 40% cash and 60% UPI: two payments on the same bill, each into its own account", async ({ page }) => {
  const posted: Record<string, unknown>[] = [];
  const dlg = await confirmDialog(page, [acc("bk", "bank"), acc("ca", "cash")], posted);
  await dlg.getByLabel("Percent of payment 1").fill("40");
  await expect(dlg.getByLabel("Amount of payment 1")).toHaveValue("4200");
  await expect(dlg.getByText("₹6,300 still due")).toBeVisible();
  await dlg.getByRole("button", { name: "Add another payment" }).click();
  await expect(dlg.getByLabel("Mode of payment 2")).toHaveValue("upi");
  await expect(dlg.getByLabel("Amount of payment 2")).toHaveValue("6300");
  await expect(dlg.getByLabel("Percent of payment 2")).toHaveValue("60");
  await expect(dlg.getByText("Paid in full")).toBeVisible();
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/split-${test.info().project.name}.png` });
  await dlg.getByLabel("Amount of payment 2").fill("7000");
  await expect(dlg.getByRole("button", { name: "Confirm", exact: true })).toBeDisabled();
  await dlg.getByLabel("Percent of payment 2").fill("60");
  await dlg.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect.poll(() => posted.length).toBe(2);
  expect(posted[0]).toMatchObject({ kind: "receipt", mode: "cash", accountId: "ca", amount: 4200, book: "gst", againstId: "d1" });
  expect(posted[1]).toMatchObject({ kind: "receipt", mode: "upi", accountId: "bk", amount: 6300, book: "gst", againstId: "d1" });
});

test("UPI money never lands in the cash account: without a bank account the user is told", async ({ page }) => {
  const posted: Record<string, unknown>[] = [];
  const dlg = await confirmDialog(page, [acc("ca", "cash")], posted);
  await dlg.getByLabel("Percent of payment 1").fill("50");
  await dlg.getByRole("button", { name: "Add another payment" }).click();
  await dlg.getByRole("button", { name: "Confirm", exact: true }).click();
  await expect(page).toHaveURL(/error=.*add%20a%20bank%20account/);
  expect(posted).toHaveLength(1);
});
