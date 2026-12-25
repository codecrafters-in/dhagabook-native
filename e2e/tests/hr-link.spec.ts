import { expect, test } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const clean = async (page: import("@playwright/test").Page) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  const axe = await new AxeBuilder({ page }).include("main").analyze();
  expect(axe.violations.filter((v) => v.impact === "critical" || v.impact === "serious")).toEqual([]);
};

test.use({ permissions: ["camera"], launchOptions: { args: ["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream"] } });

const notIn = { employee: { id: "e1", name: "Ravi Patel" }, date: "2026-12-10", since: null, outAt: null, breakMin: 0, workedMin: 0, shiftMin: 0, fixedBreakMin: 0, breakTaken: false, month: { daysPresent: 0, workedMin: 0, rows: [] } };

test("staff open the shop link, give phone + PIN, take a selfie and punch in", async ({ page }) => {
  let body: { employeeId?: string; pin?: string; kind?: string; photo?: string } = {}, asked: { phone?: string } = {};
  let status = "not_in";
  const day = () => ({ ...notIn, status, events: status === "working" ? [{ kind: "in", t: "09:03" }] : [], inAt: status === "working" ? "09:03" : null });
  await page.route("**/public/punch/k1", (r) => r.request().method() === "GET" ? r.fulfill({ json: { team: "Asha Textiles" } }) : (body = JSON.parse(r.request().postData() ?? "{}"), body.pin === "0000" ? r.fulfill({ status: 400, json: { message: "Wrong name or PIN" } }) : body.kind ? (status = "working", r.fulfill({ json: day() })) : r.fulfill({ json: day() })));
  await page.route("**/public/punch/k1/find", (r) => { asked = r.request().postDataJSON(); return r.fulfill({ json: { id: "e1", name: "Ravi Patel" } }); });
  await page.goto("/attendance/k1");
  await expect(page.getByRole("heading", { name: "Asha Textiles" })).toBeVisible();
  await clean(page);
  await page.getByLabel("Your phone number").fill("9700000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Hello Ravi Patel. Enter your PIN.")).toBeVisible();
  expect(asked.phone).toBe("9700000000");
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
  expect(body).toMatchObject({ employeeId: "e1", pin: "4821", kind: "in" });
  expect(body.photo).toMatch(/^data:image\/jpeg;base64,/);
});

test("the staff list is never shown: an unknown phone is refused, and a PIN is always needed", async ({ page }) => {
  let checked = false;
  await page.route("**/public/punch/k1", (r) => r.request().method() === "GET" ? r.fulfill({ json: { team: "Asha Textiles" } }) : (checked = true, r.fulfill({ json: { ...notIn, status: "not_in", events: [], inAt: null } })));
  await page.route("**/public/punch/k1/find", (r) => r.request().postDataJSON().phone === "9700000000" ? r.fulfill({ json: { id: "e1", name: "Ravi Patel" } }) : r.fulfill({ status: 404, json: { message: "No employee has this phone number" } }));
  await page.goto("/attendance/k1");
  await page.getByLabel("Your phone number").fill("9111111111");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.locator("main p[role=alert]")).toContainText("No employee has this phone number");
  await expect(page.getByText("Ravi Patel")).toHaveCount(0);
  await expect(page.getByLabel("Your PIN")).toHaveCount(0);
  await page.getByLabel("Your phone number").fill("9700000000");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByLabel("Your PIN")).toBeVisible();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  expect(checked).toBe(false);
});

test("a dead link says so", async ({ page }) => {
  await page.route("**/public/punch/gone", (r) => r.fulfill({ status: 404, json: { message: "This attendance link is not active" } }));
  await page.goto("/attendance/gone");
  await expect(page.locator("main p[role=alert]")).toContainText("not active");
});
