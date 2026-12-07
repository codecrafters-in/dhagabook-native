import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S2-AT-05 and the UI side of S2-TC-01/02/04/06. API mocked; the real rules are proven by the API integration tests.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };

async function boot(page: Page, role: string, ch: boolean) {
  await page.addInitScript((t) => localStorage.setItem("dhagabook.tokens", JSON.stringify(t)), tokenPair);
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: true, teamId: "t1" } }));
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role, ch, chManager: false }] }));
  const sizes = [{ id: "s1", name: "S", sort: 0, archived: false }, { id: "s2", name: "M", sort: 1, archived: false }];
  await page.route("**/teams/t1/masters/*", (r) => r.fulfill({ json: [] }));
  // Playwright tries the most recently added route first, so the specific one goes last.
  await page.route("**/teams/t1/masters/sizes*", (r) => (r.request().method() === "GET" ? r.fulfill({ json: sizes }) : r.fulfill({ status: 204 })));
  await page.route("**/teams/t1/company", (r) => r.fulfill({ json: { legalName: "Asha", gstin: "", address: "", city: "", state: "", pincode: "", phone: "", email: "", fyStartMonth: 4 } }));
  await page.route("**/teams/t1/ch/numbering", (r) => r.fulfill({ json: [{ id: "n1", docType: "order", book: "ch", pattern: "CHO/{####}", resetFy: false, preview: "CHO/0001" }] }));
}
const menu = (page: Page, name: string) => page.locator(".side, .tabbar").getByRole("link", { name });

test("owner sees Settings and CH, and can edit sizes", async ({ page }) => {
  await boot(page, "owner", true);
  await page.goto("/app/settings/sizes");
  await expect(page.getByRole("heading", { name: "Settings" })).toBeVisible();
  await expect(page.getByLabel("Name S", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Delete M" })).toBeVisible();
  await page.goto("/app/ch");
  await expect(page.getByText("CHO/0001")).toBeVisible();
});

test("a blocked delete shows the reason from the server", async ({ page }) => {
  await boot(page, "owner", true);
  await page.route("**/teams/t1/masters/sizes/s1", (r) => r.fulfill({ status: 409, json: { message: '"S" is used by products. Archive it instead so it can no longer be picked.' } }));
  await page.goto("/app/settings/sizes");
  await page.getByRole("button", { name: "Delete S" }).click();
  await expect(page.locator("p[role=alert]")).toContainText("Archive it instead");
});

test("staff has no Settings or CH menu and cannot open settings", async ({ page }) => {
  await boot(page, "staff", false);
  await page.goto("/app");
  await expect(page.getByRole("heading", { name: "Asha Textiles" })).toBeVisible();
  await expect(menu(page, "Settings")).toHaveCount(0);
  await expect(menu(page, "CH book")).toHaveCount(0);
  await page.goto("/app/settings/company");
  await expect(page.getByText("You do not have access to settings.")).toBeVisible();
});

test("without the CH right the CH page shows a 404", async ({ page }) => {
  await boot(page, "salesperson", false);
  await page.route("**/teams/t1/ch/numbering", (r) => r.fulfill({ status: 404, json: { message: "Not Found" } }));
  await page.goto("/app/ch");
  await expect(page.getByRole("heading", { name: "404" })).toBeVisible();
});

test("Arabic flips the layout to right-to-left without breaking it", async ({ page }, info) => {
  await boot(page, "owner", true);
  await page.goto("/app");
  await page.locator("label:has-text('Language') select:visible").first().selectOption("ar");
  await expect(page.locator("html")).toHaveAttribute("dir", "rtl");
  await expect(page.getByText("فريقك جاهز")).toBeVisible();
  if (info.project.name === "desktop") {
    const side = await page.locator(".side").boundingBox();
    expect(side!.x).toBeGreaterThan(600); // sidebar moved to the right edge
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await page.goto("/app/settings/sizes");
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
});

test("accessibility of settings screens", async ({ page }) => {
  await boot(page, "owner", true);
  for (const p of ["/app/settings/company", "/app/settings/sizes", "/app/team"]) {
    await page.goto(p);
    await page.waitForLoadState("networkidle");
    expect((await new AxeBuilder({ page }).analyze()).violations, p).toEqual([]);
  }
});
