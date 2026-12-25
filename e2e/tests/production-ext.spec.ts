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
  await clean(page);
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/masters/godowns", (r) => r.fulfill({ json: [{ id: "g1", name: "Main godown", sort: 0, archived: false }] }));
  await page.getByRole("button", { name: "Send for job work" }).click();
  await expect(page).toHaveURL(/\/app\/job-work\/new$/); // a page of its own, like New production
  await page.getByRole("combobox", { name: "Party" }).fill("sah");
  await page.getByRole("option", { name: /^Sahyog Dyeing/ }).click();
  await page.getByLabel("Quantity sent (m)").fill("300");
  await clean(page);
  await page.getByRole("button", { name: "Send for job work" }).click();
  await expect.poll(() => posted).toContain('"sentM":300');
  expect(JSON.parse(posted)).toMatchObject({ partyId: "p1", workType: "Dyeing" });
  await expect(page).toHaveURL(/\/app\/job-work\/j3$/);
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
  const boms = [{ id: "b1", name: "Cotton kurta batch", outputQty: 10, unit: "pcs", lines: [{ component: "Cotton", qty: 25, unit: "m", rate: 120, variantId: null }], note: "", active: true, cost: 3000, outputVariantId: "v9", makeBy: "own", operations: [] }];
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: boms }));
  await page.route("**/teams/t1/stock/variants?*", (r) => r.fulfill({ json: [{ variantId: "v9", label: "Kurta M Blue" }] }));
  await page.route("**/teams/t1/production-plans", (r) => { if (r.request().method() === "POST") { posted = r.request().postData() ?? ""; return r.fulfill({ json: { id: "pp2" } }); } return r.fulfill({ json: [{ id: "pp1", number: "PP-0001", item: "Cotton kurta", bomId: "b1", bom: "Cotton kurta batch", qty: 100, startDate: null, dueDate: null, status: "planned", note: "", godownId: null, outputVariantId: "v9", stockPosted: false }] }); });
  await page.route("**/teams/t1/production-plans/suggestions", (r) => r.fulfill({ json: [] }));
  await page.goto("/app/production-plan");
  await page.getByRole("cell", { name: "Cotton kurta", exact: true }).click();
  await expect(page).toHaveURL(/\/app\/production-plan\/pp1$/);
  await page.goto("/app/production-plan");
  await page.getByRole("button", { name: "New production" }).click();
  await expect(page.getByRole("heading", { name: "New production" })).toBeVisible();
  await page.getByRole("combobox", { name: "Product to make" }).fill("kurta");
  await page.getByRole("option", { name: "Kurta M Blue" }).click();
  await expect(page.getByRole("combobox", { name: "Product to make" })).toHaveValue("Kurta M Blue");
  await expect(page.getByText("Filled in from the bill of materials Cotton kurta batch.")).toBeVisible();
  await expect(page.getByLabel("How many")).toHaveValue("10");
  await page.getByRole("button", { name: "Create", exact: true }).first().click();
  await expect.poll(() => posted).toContain('"bomId":"b1"');
  expect(posted).toContain('"outputVariantId":"v9"');
  expect(JSON.parse(posted)).toMatchObject({ item: "Kurta M Blue", qty: 10, lines: [{ component: "Cotton", qty: 25 }] });
});

test("job work: sending a material suggests what it became and who did it last time", async ({ page }) => {
  await boot(page);
  const old = { id: "j1", number: "JW-0001", partyId: "p1", party: "Sahyog Dyeing", workType: "Dyeing", sentM: 600, receivedM: 590, dueDate: null, note: "", status: "received", godownId: null, materialVariantId: "v1", materialLabel: "Grey cloth", outputVariantId: "v2", outputLabel: "Dyed cloth", issuedQty: 600, wastageM: 0, jobCharge: 0 };
  await page.route("**/teams/t1/job-works", (r) => r.fulfill({ json: [old] }));
  await page.route("**/teams/t1/stock/variants?*", (r) => r.fulfill({ json: [{ variantId: "v1", label: "Grey cloth" }] }));
  await page.goto("/app/job-work");
  await page.getByRole("tab", { name: "All" }).click();
  await page.getByRole("button", { name: "Send for job work" }).click();
  await page.getByRole("combobox", { name: "Material sent" }).fill("grey");
  await page.getByRole("option", { name: "Grey cloth" }).click();
  await expect(page.getByRole("combobox", { name: "Material sent" })).toHaveValue("Grey cloth");
  await expect(page.getByRole("combobox", { name: /^Finished item/ })).toHaveValue("Dyed cloth");
  await expect(page.getByRole("combobox", { name: "Party" })).toHaveValue("Sahyog Dyeing");
});

test("job work: choosing the finished item fills the material, quantity, work and party from its bill of materials", async ({ page }) => {
  await boot(page);
  let posted = "";
  await page.route("**/teams/t1/boms", (r) => r.fulfill({ json: [{ id: "b1", name: "Dyed cloth", outputQty: 100, unit: "m", lines: [{ component: "Grey cloth", qty: 102, unit: "m", rate: 40, variantId: "v1" }], note: "", active: true, cost: 4080, outputVariantId: "v2", makeBy: "jobwork", jobPartyId: "p1", jobParty: "Sahyog Dyeing", workType: "Block print", operations: [] }] }));
  await page.route("**/teams/t1/stock/variants?*", (r) => r.fulfill({ json: r.request().url().includes("v1") ? [{ variantId: "v1", label: "Grey cloth", qty: 500 }] : [{ variantId: "v2", label: "Dyed cloth", unit: "m" }] }));
  await page.route("**/teams/t1/job-works", (r) => { posted = r.request().postData() ?? ""; return r.fulfill({ status: 201, json: { id: "j3" } }); });
  await page.goto("/app/job-work/new");
  await page.getByRole("combobox", { name: /^Finished item/ }).fill("dyed");
  await page.getByRole("option", { name: "Dyed cloth" }).click();
  await expect(page.getByLabel("How many to get back (m)")).toHaveValue("100");
  await expect(page.getByRole("combobox", { name: "Party" })).toHaveValue("Sahyog Dyeing");
  await expect(page.getByLabel("Work", { exact: true })).toHaveValue("Block print");
  await page.getByLabel("How many to get back (m)").fill("200");
  await expect(page.getByText("Taken out of stock now: 204 m Grey cloth.")).toBeVisible();
  await page.getByRole("button", { name: "Send for job work" }).click();
  await expect.poll(() => posted).not.toBe("");
  expect(JSON.parse(posted)).toMatchObject({ partyId: "p1", workType: "Block print", sentM: 204, materialVariantId: "v1", outputVariantId: "v2" });
});
