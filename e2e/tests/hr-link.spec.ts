import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const clean = async (page: import("@playwright/test").Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test.use({ permissions: ["camera"], launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

test("staff open the shop link, give name + PIN, take a selfie and punch in", async ({ page }) => {
  let body: { employeeId?: string; pin?: string; kind?: string; photo?: string } = {};
  let status = "not_in";
  const day = () => ({ employee: { id: "e1", name: "Ravi Patel" }, date: "2026-12-10", status, since: null, events: status === "working" ? [{ kind: "in", t: "09:03" }] : [], inAt: status === "working" ? "09:03" : null, outAt: null, breakMin: 0, workedMin: 0, month: { daysPresent: 0, workedMin: 0, rows: [] } });
  await page.route("**/public/punch/k1", (r) => r.request().method() === "GET" ? r.fulfill({ json: { team: "Asha Textiles", employees: [{ id: "e1", name: "Ravi Patel" }] } }) : (body = JSON.parse(r.request().postData() ?? "{}"), body.pin === "0000" ? r.fulfill({ status: 400, json: { message: "Wrong name or PIN" } }) : body.kind ? (status = "working", r.fulfill({ json: day() })) : r.fulfill({ json: day() })));
  await page.goto("/attendance/k1");
  await expect(page.getByRole("heading", { name: "Asha Textiles" })).toBeVisible();
  await clean(page);
  await page.getByLabel("Your name").selectOption("e1");
  await page.getByLabel("Your PIN").fill("0000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("main p[role=alert]")).toContainText("Wrong name or PIN");
  await page.getByLabel("Your PIN").fill("4821");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Not punched in")).toBeVisible();
  await expect(page.getByLabel("Camera preview")).toBeVisible();
  await page.waitForFunction(() => { const v = document.querySelector("video"); return !!v && v.videoWidth > 0; });
  await clean(page);
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByRole("status")).toContainText("Ravi Patel: punched in");
  expect(body.kind).toBe("in");
  expect(body.photo).toMatch(/^data:image\/jpeg;base64,/);
});

test("a dead link says so", async ({ page }) => {
  await page.route("**/public/punch/gone", (r) => r.fulfill({ status: 404, json: { message: "This attendance link is not active" } }));
  await page.goto("/attendance/gone");
  await expect(page.locator("main p[role=alert]")).toContainText("not active");
});
