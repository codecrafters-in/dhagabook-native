import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

// S1-AT-06. Runs against the production build with the API mocked, so it needs no database.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };
const users = [{ id: "u", kind: "member", name: "Asha", email: "asha@example.com", phone: "", role: "owner", godown: "All", lastSeen: null, status: "Active" }];
let created: unknown;
/** Sign up, then the one setup step: business name, state, city and phone. */
async function signUp(page: Page) {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Set up your business" })).toBeVisible();
  await page.getByLabel("Business name").fill("Asha Textiles");
  await page.getByLabel("State").selectOption("Gujarat");
  await page.getByLabel("City").fill("Surat");
  await page.getByLabel("Phone").fill("9876543210");
  await page.getByRole("button", { name: "Start" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
}

test.beforeEach(async ({ page }) => {
  let hasTeam = false;
  created = undefined;
  // The refresh token sits in a cookie set by the site; after a page load the app asks for a new access token.
  await page.route("**/api/auth/store", (r) => r.fulfill({ status: 204, body: "" }));
  await page.route("**/api/auth/refresh", (r) => r.fulfill({ json: { accessToken: "a", expiresIn: 900 } }));
  await page.route("**/auth/signup", (r) => r.fulfill({ json: tokenPair }));
  await page.route("**/auth/login", (r) => r.fulfill({ status: 401, json: { message: "Wrong email or password" } }));
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: false, teamId: hasTeam ? "t1" : null } }));
  await page.route("**/teams/t1/members", (r) => r.fulfill({ json: [{ userId: "u", name: "Asha", email: "asha@example.com", role: "owner" }] }));
  await page.route("**/auth/sessions", (r) => r.fulfill({ json: [{ id: "s1", device: "Chrome", createdAt: new Date().toISOString(), current: true }] }));
  await page.route("**/teams", (r) => {
    if (r.request().method() === "POST") { hasTeam = true; created = r.request().postDataJSON(); return r.fulfill({ json: { ...tokenPair, team: { id: "t1", name: "Asha Textiles", role: "owner" } } }); }
    return r.fulfill({ json: hasTeam ? [{ id: "t1", name: "Asha Textiles", role: "owner" }] : [] });
  });
});

test("sign up, create a team, land in the app", async ({ page }) => {
  await signUp(page);
  expect(created).toEqual({ name: "Asha Textiles", gstin: "", state: "Gujarat", city: "Surat", phone: "9876543210" });
  await expect(page.locator(".side, .topbar").getByText("Asha Textiles").first()).toBeVisible();
});

test("team page lists members and sends an invite; security page lists devices", async ({ page }) => {
  let sent: unknown;
  await page.route("**/teams/t1/users", (r) => { if (r.request().method() !== "POST") return r.fulfill({ json: users }); sent = r.request().postDataJSON(); return r.fulfill({ status: 201, json: { users, link: "https://app.example/invite?token=abc", mailed: true } }); });
  await signUp(page);
  await page.goto("/app/team"); // people are managed in Settings, Users
  await expect(page).toHaveURL(/\/app\/settings\/users$/);
  await expect(page.locator("table").getByText("asha@example.com")).toBeVisible();
  await page.getByRole("button", { name: "Add user" }).click();
  const dlg = page.getByRole("dialog", { name: "Add user" });
  await dlg.getByLabel("Name", { exact: true }).fill("Ravi");
  await dlg.getByLabel("Email").fill("ravi@example.com");
  await dlg.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("dialog", { name: "Invite ready" })).toContainText("sent to ravi@example.com");
  expect(sent).toEqual({ name: "Ravi", email: "ravi@example.com", phone: "", role: "salesperson", godownId: null });
  await page.goto("/app/security"); // the devices are on My account
  await expect(page).toHaveURL(/\/app\/profile$/);
  await expect(page.getByText("This device")).toBeVisible();
});

test("profile, notifications and WhatsApp show honest empty states; the old subscription and online store pages are gone", async ({ page }) => {
  await signUp(page);
  for (const [path, h] of [["profile", "My account"], ["notifications", "Notifications"], ["whatsapp", "Chats"]] as const) {
    await page.goto(`/app/${path}`);
    await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  }
  await page.goto("/app/subscription"); // no plans exist, so it opens Settings
  await expect(page).toHaveURL(/\/app\/settings\/company$/);
  await page.goto("/app/online-store"); // the page was removed; its old address goes Home
  await expect(page).toHaveURL(/\/app$/);
});

test("email-code sign in asks for the code after the email", async ({ page }) => {
  await page.route("**/auth/otp/request", (r) => r.fulfill({ status: 204 }));
  await page.goto("/login");
  await page.getByRole("button", { name: "Email me a code" }).click();
  await expect(page.getByText("We email you a 6-digit code.", { exact: true })).toBeVisible();
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("group", { name: "6-digit code" })).toBeVisible();
  await page.getByLabel("6-digit code, digit 1").pressSequentially("123456");
  await expect(page.getByLabel("6-digit code, digit 1")).toHaveValue("1");
});

test("wrong password shows an error, not a crash", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("nope");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.locator("p[role=alert]")).toHaveText("Wrong email or password");
});

test("signed-out visitors are sent to sign in", async ({ page }) => {
  await page.goto("/app");
  await expect(page).toHaveURL(/\/login$/);
});

for (const path of ["/login", "/signup", "/forgot", "/mailbox", "/invite", "/verify-email"]) {
  test(`no accessibility violations or sideways overflow on ${path}`, async ({ page }) => {
    await page.goto(path);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
  });
}
