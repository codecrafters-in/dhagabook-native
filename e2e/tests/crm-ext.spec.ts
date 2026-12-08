import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

test("leads and follow-ups", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/leads", (r) => r.fulfill({ json: [{ id: "L1", name: "Fashion Hub", phone: "9876500000", source: "Walk-in", interest: "Poplin 2,000 m", stage: "new", ownerName: "Ravi", note: "", createdAt: "2026-12-01" }] }));
  await page.goto("/app/leads");
  await expect(page.getByTestId("lead-new")).toContainText("1");
  await expect(page.getByRole("cell", { name: /Fashion Hub/ })).toBeVisible();
  await clean(page);

  const soon = new Date(); soon.setHours(23, 0, 0, 0);
  let patch = "";
  await page.route("**/teams/t1/followups", (r) => r.fulfill({ json: [{ id: "f1", partyName: "Mehta Fabrics", leadId: null, dueAt: soon.toISOString(), about: "Cheque of ₹42,000 due tomorrow", ownerName: "You", kind: "call", done: false }] }));
  await page.route("**/teams/t1/followups/f1", (r) => { patch = r.request().postData() ?? ""; return r.fulfill({ json: { id: "f1" } }); });
  await page.route("**/teams/t1/reports/ageing*", (r) => r.fulfill({ json: [{ partyId: "p1", name: "Mehta Fabrics", notDue: 0, d1_30: 0, d31_60: 30000, d61_90: 0, d90: 0, total: 30000 }] }));
  await page.route("**/teams/t1/parties?*", (r) => r.fulfill({ json: { items: [{ id: "p1", name: "Mehta Fabrics", kinds: ["customer"], phone: "98765 43210", city: "Surat", gstin: "", archived: false }], nextCursor: null } }));
  await page.goto("/app/followups");
  await expect(page.getByRole("heading", { name: "Follow-ups" })).toBeVisible();
  await expect(page.getByText("Level 2, Second reminder")).toBeVisible();
  await expect(page.getByText("Needs action")).toBeVisible();
  await expect(page.getByText("₹30,000").first()).toBeVisible();
  await page.getByRole("tab", { name: "Today" }).click();
  await expect(page.getByRole("cell", { name: "Mehta Fabrics" })).toBeVisible();
  await page.getByRole("button", { name: "Call done" }).click();
  await expect.poll(() => patch).toContain('"done":true');
  await clean(page);
});
