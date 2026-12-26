import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

test("leads and follow-ups", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/leads", (r) => r.fulfill({ json: [{ id: "L1", name: "Fashion Hub", phone: "9876500000", source: "Cash sale", interest: "Poplin 2,000 m", stage: "new", ownerName: "Ravi", note: "", createdAt: "2026-12-01" }] }));
  await page.goto("/app/leads");
  await expect(page).toHaveURL(/\/app\/followups\?tab=enquiries$/); // leads live in Follow-ups, under Enquiries
  await expect(page.getByRole("tab", { name: "Enquiries" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("cell", { name: /Fashion Hub/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "New", exact: true })).toBeVisible();
  await clean(page);

  const soon = new Date(`${new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" })}T23:59:00+05:30`); // late today in India, whatever clock the computer runs on
  let patch = "";
  const promise = new Date(soon.getTime() + 2 * 86400_000);
  await page.route("**/teams/t1/followups", (r) => r.fulfill({ json: [{ id: "f2", partyName: "Mehta Fabrics", leadId: null, dueAt: promise.toISOString(), about: "Promised to pay, ₹30,000 overdue", ownerName: "", kind: "reminder", done: false }, { id: "f1", partyName: "Mehta Fabrics", leadId: null, dueAt: soon.toISOString(), about: "Cheque of ₹42,000 due tomorrow", ownerName: "You", kind: "call", done: false }] }));
  await page.route("**/teams/t1/followups/f1", (r) => { patch = r.request().postData() ?? ""; return r.fulfill({ json: { id: "f1" } }); });
  await page.route("**/teams/t1/reports/ageing*", (r) => r.request().url().includes("book=ch") ? r.fulfill({ status: 403, json: { message: "No access to this book" } }) : r.fulfill({ json: [{ partyId: "p1", name: "Mehta Fabrics", notDue: 0, d1_30: 0, d31_60: 30000, d61_90: 0, d90: 0, total: 30000 }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", city: "Surat", gstin: "", archived: false }], nextCursor: null } }));
  await page.goto("/app/followups");
  await expect(page.getByRole("heading", { name: "Follow-ups" })).toBeVisible();
  await expect(page.getByText("2. Second reminder")).toBeVisible();
  await expect(page.getByText(/^Promised \d/)).toBeVisible();
  await expect(page.getByText("₹30,000").first()).toBeVisible();
  await clean(page);
  await page.getByRole("tab", { name: "Tasks" }).click();
  await expect(page.getByRole("tab", { name: "Today 1" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("cell", { name: "Mehta Fabrics" })).toBeVisible();
  await expect(page.getByText("Cheque of ₹42,000 due tomorrow")).toBeVisible();
  await page.getByRole("button", { name: "Call done" }).click();
  await expect.poll(() => patch).toContain('"done":true');
  await clean(page);
});

test("follow-up party picker floats above the dialog, shows details, and works with the keyboard", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/leads", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/followups", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/reports/ageing*", (r) => r.fulfill({ json: [] }));
  const items = Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, name: `Test Customer ${i + 1}`, kinds: ["customer"], phone: `98765 4000${i}`, city: "Surat", gstin: "", archived: false }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items, nextCursor: null } }));
  await page.goto("/app/followups");
  await page.getByRole("tab", { name: "Tasks" }).click();
  await page.getByRole("button", { name: "Add follow-up" }).click();
  const box = page.getByRole("combobox", { name: "Party" });
  await box.click();
  const list = page.getByRole("listbox", { name: "Party" });
  await expect(list.getByRole("option").first()).toContainText("Surat");
  await expect(list.getByRole("option").first()).toContainText("Customer");
  const lb = await list.boundingBox();
  expect(lb && lb.height > 100 && lb.height <= 330).toBeTruthy();
  await box.press("ArrowDown"); await box.press("Enter");
  await expect(box).toHaveValue("Test Customer 2");
  await expect(list).toBeHidden();
});
