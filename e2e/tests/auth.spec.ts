import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

// S1-AT-06. Runs against the production build with the API mocked, so it needs no database.
const tokenPair = { accessToken: "a", refreshToken: "r", expiresIn: 900 };

test.beforeEach(async ({ page }) => {
  let hasTeam = false;
  await page.route("**/auth/signup", (r) => r.fulfill({ json: tokenPair }));
  await page.route("**/auth/login", (r) => r.fulfill({ status: 401, json: { message: "Wrong email or password" } }));
  await page.route("**/auth/me", (r) => r.fulfill({ json: { userId: "u", email: "asha@example.com", emailVerified: false, teamId: hasTeam ? "t1" : null } }));
  await page.route("**/teams/t1/members", (r) => r.fulfill({ json: [{ userId: "u", name: "Asha", email: "asha@example.com", role: "owner" }] }));
  await page.route("**/auth/sessions", (r) => r.fulfill({ json: [{ id: "s1", device: "Chrome", createdAt: new Date().toISOString(), current: true }] }));
  await page.route("**/teams", (r) => {
    if (r.request().method() === "POST") { hasTeam = true; return r.fulfill({ json: { ...tokenPair, team: { id: "t1", name: "Asha Textiles", role: "owner" } } }); }
    return r.fulfill({ json: hasTeam ? [{ id: "t1", name: "Asha Textiles", role: "owner" }] : [] });
  });
});

test("sign up, create a team, land in the app", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page.getByRole("heading", { name: "Create your team" })).toBeVisible();
  await page.getByLabel("Team name").fill("Asha Textiles");
  await page.getByRole("button", { name: "Create team" }).click();
  await expect(page.getByRole("heading", { name: "Home" })).toBeVisible();
  await expect(page.locator(".side, .topbar").getByText("Asha Textiles").first()).toBeVisible();
});

test("team page lists members and sends an invite; security page lists devices", async ({ page }) => {
  await page.route("**/teams/t1/invites", (r) => r.fulfill({ status: 201, json: { id: "i1" } }));
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Team name").fill("Asha Textiles");
  await page.getByRole("button", { name: "Create team" }).click();
  await page.goto("/app/team");
  await expect(page.locator("table").getByText("asha@example.com")).toBeVisible();
  await page.getByLabel("Email").fill("ravi@example.com");
  await page.getByRole("button", { name: "Send invite" }).click();
  await expect(page.getByRole("status")).toContainText("ravi@example.com");
  await page.goto("/app/security");
  await expect(page.getByText("This device")).toBeVisible();
});

test("profile, notifications, subscription, WhatsApp and online store show honest empty states", async ({ page }) => {
  await page.goto("/signup");
  await page.getByLabel("Your name").fill("Asha");
  await page.getByLabel("Email").fill("asha@example.com");
  await page.getByLabel("Password").fill("a-long-password-1");
  await page.getByRole("button", { name: "Create account" }).click();
  await page.getByLabel("Team name").fill("Asha Textiles");
  await page.getByRole("button", { name: "Create team" }).click();
  for (const [path, h] of [["profile", "My profile"], ["notifications", "Notifications"], ["subscription", "Plan and billing"], ["whatsapp", "WhatsApp"], ["online-store", "Online store"]] as const) {
    await page.goto(`/app/${path}`);
    await expect(page.getByRole("heading", { name: h, exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations.filter((v) => v.impact === "serious" || v.impact === "critical")).toEqual([]);
  }
});

test("email-code sign in asks for the code after the email", async ({ page }) => {
  await page.route("**/auth/otp/request", (r) => r.fulfill({ status: 204 }));
  await page.goto("/login");
  await page.getByRole("button", { name: "Sign in with WhatsApp code" }).click();
  await expect(page.getByText("WhatsApp codes are not available yet")).toBeVisible();
  await page.getByLabel("Phone or email").fill("asha@example.com");
  await page.getByRole("button", { name: "Send code" }).click();
  await expect(page.getByRole("group", { name: "6-digit code" })).toBeVisible();
  await page.getByLabel("6-digit code, digit 1").pressSequentially("123456");
  await expect(page.getByLabel("6-digit code, digit 1")).toHaveValue("1");
});

test("wrong password shows an error, not a crash", async ({ page }) => {
  await page.goto("/login");
  await page.getByLabel("Phone or email").fill("asha@example.com");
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
