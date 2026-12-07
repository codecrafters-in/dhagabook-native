import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test("home page renders with brand styling", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Dhagabook" })).toBeVisible();
  const colour = await page.getByRole("heading", { name: "Dhagabook" }).evaluate((el) => getComputedStyle(el).color);
  expect(colour).toBe("rgb(11, 107, 82)"); // --color-primary from packages/ui
});

test("no accessibility violations on the home page", async ({ page }) => {
  await page.goto("/");
  const results = await new AxeBuilder({ page }).analyze();
  expect(results.violations).toEqual([]);
});

test("no layout overflow sideways", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
  expect(overflow).toBe(false);
});
