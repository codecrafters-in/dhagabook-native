import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

test("job work list, filter tabs and create", async ({ page }) => {
  await boot(page);
  const rows = [
    { id: "j1", number: "JW-0054", partyId: "p1", party: "Sahyog Dyeing", workType: "Dyeing", sentM: 600, receivedM: 0, dueDate: "2026-12-12", note: "", status: "with_party" },
    { id: "j2", number: "JW-0052", partyId: "p1", party: "Sahyog Dyeing", workType: "Dyeing", sentM: 500, receivedM: 490, dueDate: "2026-12-02", note: "", status: "received" }];
  let posted = "";
  await page.route("**/teams/t1/job-works", (r) => { if (r.request().method() === "POST") { posted = r.request().postData() ?? ""; return r.fulfill({ json: { id: "j3" } }); } return r.fulfill({ json: rows }); });
  await page.goto("/app/job-work");
  await expect(page.getByRole("cell", { name: "JW-0054" })).toBeVisible();
  await expect(page.getByRole("cell", { name: "JW-0052" })).toHaveCount(0);
  await page.getByRole("tab", { name: "All" }).click();
  await expect(page.getByRole("cell", { name: "JW-0052" })).toBeVisible();
  await page.getByRole("button", { name: "Send for job work" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Party").selectOption("p1");
  await d.getByLabel("Sent (m)").fill("300");
  await d.getByRole("button", { name: "Send for job work" }).click();
  await expect.poll(() => posted).toContain('"sentM":300');
  await clean(page);
});

test("BOM shows cost and production plan lists status", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: [{ id: "b1", name: "Cotton kurta", outputQty: 10, unit: "pcs", lines: [{ component: "Cotton", qty: 25, unit: "m", rate: 120 }], note: "", active: true, cost: 3000 }] }));
  await page.route("**/teams/t1/production-plans", (r) => r.fulfill({ json: [{ id: "pp1", number: "PP-0001", item: "Cotton kurta", bomId: "b1", bom: "Cotton kurta", qty: 100, startDate: null, dueDate: "2026-12-20", status: "in_progress", note: "" }] }));
  await page.goto("/app/bom");
  await expect(page.getByRole("cell", { name: "₹3,000" })).toBeVisible();
  await clean(page);
  await page.goto("/app/production-plan");
  await expect(page.getByRole("cell", { name: "PP-0001" })).toBeVisible();
  await expect(page.getByText("In progress").last()).toBeVisible();
  await clean(page);
});

test("production plan: click a row to open it; choosing the product picks its bill of materials", async ({ page }) => {
  await boot(page);
  let posted = "";
  const boms = [{ id: "b1", name: "Cotton kurta batch", outputQty: 10, unit: "pcs", lines: [], note: "", active: true, cost: 3000, outputVariantId: "v9" }];
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: boms }));
  await page.route("**/teams/t1/stock/variants?*", (r) => r.fulfill({ json: [{ variantId: "v9", label: "Kurta M Blue" }] }));
  await page.route("**/teams/t1/production-plans", (r) => { if (r.request().method() === "POST") { posted = r.request().postData() ?? ""; return r.fulfill({ json: { id: "pp2" } }); } return r.fulfill({ json: [{ id: "pp1", number: "PP-0001", item: "Cotton kurta", bomId: "b1", bom: "Cotton kurta batch", qty: 100, startDate: null, dueDate: null, status: "planned", note: "", godownId: null, outputVariantId: "v9", stockPosted: false }] }); });
  await page.goto("/app/production-plan");
  await page.getByRole("cell", { name: "Cotton kurta", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Edit PP-0001" })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "New plan" }).first().click();
  const d = page.getByRole("dialog", { name: "New production plan" });
  await d.getByLabel("Product to make (search)").fill("kurta");
  await d.getByLabel("Product to make", { exact: true }).selectOption("v9");
  await expect(d.getByLabel("Item name")).toHaveValue("Kurta M Blue");
  await expect(d.getByLabel("Bill of materials")).toHaveValue("b1");
  await expect(d.getByLabel("Quantity")).toHaveValue("10");
  await d.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => posted).toContain('"bomId":"b1"');
  expect(posted).toContain('"outputVariantId":"v9"');
});

test("job work: sending a material suggests what it became and who did it last time", async ({ page }) => {
  await boot(page);
  const old = { id: "j1", number: "JW-0001", partyId: "p1", party: "Sahyog Dyeing", workType: "Dyeing", sentM: 600, receivedM: 590, dueDate: null, note: "", status: "received", godownId: null, materialVariantId: "v1", materialLabel: "Grey cloth", outputVariantId: "v2", outputLabel: "Dyed cloth", issuedQty: 600, wastageM: 0, jobCharge: 0 };
  await page.route("**/teams/t1/job-works", (r) => r.fulfill({ json: [old] }));
  await page.route("**/teams/t1/stock/variants?*", (r) => r.fulfill({ json: [{ variantId: "v1", label: "Grey cloth" }] }));
  await page.goto("/app/job-work");
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("button", { name: "Send for job work" }).click();
  const d = page.getByRole("dialog");
  await d.getByLabel("Material sent (search)").fill("grey");
  await d.getByLabel("Material sent", { exact: true }).selectOption("v1");
  await expect(d.getByLabel("Party")).toHaveValue("p1");
  await expect(d.getByLabel("Finished item", { exact: true })).toHaveValue("v2");
});
