import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

const me = { punchPlaces: [{ name: "Shop", radiusM: 500 }], employee: { id: "e1", name: "Ravi Patel" }, date: "2026-12-10", status: "not_in", since: null, events: [], inAt: null, outAt: null, breakMin: 0, workedMin: 0, shiftMin: 0, fixedBreakMin: 0, breakTaken: false, month: { daysPresent: 0, workedMin: 0, rows: [] } };

test("punching in sends where the person is, and says why it was refused", async ({ page, context }) => {
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: 21.18, longitude: 72.83, accuracy: 12 });
  await boot(page);
  await page.route("**/teams/t1/me/attendance?*", (r) => r.fulfill({ json: me }));
  let sent: { kind?: string; at?: object } = {};
  await page.route("**/teams/t1/me/attendance/punch", (r) => { sent = r.request().postDataJSON(); return r.fulfill({ status: 400, json: { message: "You are 1.1 km from Shop. You can punch in only within 500 m of Shop." } }); });
  await page.goto("/app/my-attendance");
  await expect(page.getByText("You can punch in within 500 m of Shop.")).toBeVisible();
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByText("You are 1.1 km from Shop.")).toBeVisible();
  expect(sent).toEqual({ kind: "in", at: { lat: 21.18, lng: 72.83, accuracyM: 12, mocked: false } });
  await clean(page);
});

test("with location refused, someone who must be at a place cannot punch in", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/me/attendance?*", (r) => r.fulfill({ json: me }));
  let asked = 0;
  await page.route("**/teams/t1/me/attendance/punch", (r) => { asked++; return r.fulfill({ json: me }); });
  await page.goto("/app/my-attendance");
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByText(/Location is not allowed|Could not find where you are/)).toBeVisible();
  expect(asked).toBe(0);
});

test("the owner adds a work location from a Google Maps link", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/roles", (r) => r.fulfill({ json: [] }));
  let sent: object | null = null;
  await page.route("**/teams/t1/work-places", (r) => { if (r.request().method() === "POST") { sent = r.request().postDataJSON(); return r.fulfill({ json: { id: "w1" } }); } return r.fulfill({ json: sent ? [{ id: "w1", ...sent, people: 0 }] : [] }); });
  await page.route("**/teams/t1/work-places/find", (r) => r.fulfill({ json: r.request().postDataJSON().link.endsWith("/named") ? { point: null, name: "Asha Textiles" } : { point: { lat: 21.17, lng: 72.83 }, name: "Asha Textiles, Surat" } }));
  await page.goto("/app/settings/work-places");
  await expect(page.getByText("No work locations yet.")).toBeVisible();
  await page.getByRole("button", { name: "Add work location" }).first().click();
  const box = page.getByRole("dialog", { name: "Add work location" });
  await box.getByLabel("Name").fill("Shop");
  await box.getByLabel("Location").fill("Surat");
  await box.getByRole("button", { name: "Save" }).click();
  await expect(box.getByText("There is no location in that text.")).toBeVisible();
  await box.getByLabel("Location").fill("https://maps.app.goo.gl/named");
  await expect(box.getByText('That link has only the name "Asha Textiles".')).toBeVisible();
  await box.getByLabel("Location").fill("https://maps.app.goo.gl/AbC"); // the short link from Share
  await expect(box.getByLabel("Location")).toHaveValue("21.17, 72.83");
  await box.getByLabel("Salesman").check();
  await clean(page);
  await box.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("cell", { name: "Employee, Salesman" })).toBeVisible();
  expect(sent).toEqual({ name: "Shop", lat: 21.17, lng: 72.83, radiusM: 500, roles: ["employee", "salesperson"] });
  await clean(page);
});
