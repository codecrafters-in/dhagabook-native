import type { Page, TestInfo } from "@playwright/test";

/** Saves a screenshot for the test report when SHOTS_DIR is set (used when a sprint report is made; nothing is kept otherwise). */
export async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.SHOTS_DIR;
  if (!dir) return;
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
  await page.screenshot({ path: `${dir}/${slug(info.title)}__${info.project.name}__${slug(name)}.png`, fullPage: true });
}
