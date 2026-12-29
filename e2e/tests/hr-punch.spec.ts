import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const ym = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()).slice(0, 7); // the calendar opens on this month
const day = (over: object) => ({ employee: { id: "e1", name: "Ravi Patel" }, date: "2026-12-10", status: "not_in", since: null, events: [], inAt: null, outAt: null, breakMin: 0, workedMin: 0, shiftMin: 0, fixedBreakMin: 0, breakTaken: false, month: { daysPresent: 4, workedMin: 1920, rows: [{ date: "2026-12-09", mark: "P", inAt: "09:00", outAt: "18:00", breakMin: 60, workedMin: 480 }] }, ...over });

test("an employee login sees only their punch screen: in, break, out", async ({ page }) => {
  await boot(page);
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "employee", ch: false, chManager: false }] }));
  let state = day({});
  const sent: string[] = [];
  await page.route("**/teams/t1/me/attendance?*", (r) => r.fulfill({ json: state }));
  await page.route("**/teams/t1/me/attendance/punch", (r) => {
    const k = JSON.parse(r.request().postData() ?? "{}").kind as string; sent.push(k);
    state = day(k === "in" ? { status: "working", inAt: "09:01", events: [{ kind: "in", t: "09:01" }] } : k === "break_start" ? { status: "on_break", inAt: "09:01", events: [{ kind: "in", t: "09:01" }, { kind: "break_start", t: "13:00" }] } : k === "break_end" ? { status: "working", inAt: "09:01", breakMin: 30, breakTaken: true, events: [] } : { status: "out", inAt: "09:01", outAt: "18:00", breakMin: 30, workedMin: 509, events: [] });
    return r.fulfill({ json: state });
  });
  await page.goto("/app");
  await expect(page).toHaveURL(/my-attendance/);                       // everything else is out of reach
  await expect(page.getByRole("link", { name: "Bills" })).toHaveCount(0);
  await expect(page.getByText("Not punched in")).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Punch in" }).click();
  await expect(page.getByText("Working", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Break out" }).click();
  await expect(page.getByText("On a break", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Break in" }).click();
  await expect(page.getByText("Your break is done.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Break out" })).toHaveCount(0); // one break a day
  await page.getByRole("button", { name: "Punch out" }).click();
  await expect(page.getByText("Done for today", { exact: true })).toBeVisible();
  expect(sent).toEqual(["in", "break_start", "break_end", "out"]);
  await expect(page.getByTestId("my-days")).toContainText("4");
  await clean(page);
});

test("owner opens an employee, sees punches and gives a login", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/employees/e1/attendance-log?*", (r) => r.fulfill({ json: { employee: { id: "e1", name: "Ravi Patel", loginEmail: null, hasPin: false, advance: 0 }, month: ym, daysPresent: 3, workedMin: 1500, rows: [{ date: `${ym}-09`, mark: "P", inAt: "09:00", outAt: "18:00", breakMin: 60, workedMin: 480 }] } }));
  await page.route("**/teams/t1/employees/e1/advances", (r) => r.fulfill({ json: [] }));
  await page.route("**/teams/t1/attachments?*", (r) => r.fulfill({ json: { files: [], notes: [] } }));
  let put = "";
  await page.route("**/teams/t1/employees/e1/login", (r) => { put = r.request().postData() ?? ""; return r.fulfill({ status: 204, body: "" }); });
  await page.goto("/app/employees/e1");
  await expect(page.getByRole("heading", { name: "Ravi Patel" })).toBeVisible();
  await expect(page.getByTestId("emp-days")).toContainText("3");
  await expect(page.getByRole("button", { name: /9 Present .*8h 00m/ })).toBeVisible();   // calendar is the default view
  await clean(page);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await expect(page.getByText("8h 00m").first()).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Calendar", exact: true }).click();
  await page.route("**/teams/t1/employees/e1/punch-photos?*", (r) => r.fulfill({ json: [{ kind: "in", t: "09:00", photoId: "ph1" }] }));
  await page.route("**/teams/t1/attendance/punch/ph1/photo", (r) => r.fulfill({ body: PNG, contentType: "image/png", headers: { "access-control-allow-origin": "*" } }));
  await page.getByRole("button", { name: /9 Present/ }).click();
  await expect(page.getByRole("dialog", { name: /Selfies/ }).getByRole("img", { name: "Punched in at 09:00" })).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close" }).last().click();
  await page.getByRole("button", { name: "Give a login" }).first().click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("Login email").fill("ravi@example.com");
  await dlg.getByLabel(/Password/).fill("ravi-password-1");
  await dlg.getByRole("button", { name: "Save login" }).click();
  await expect.poll(() => put).toContain("ravi@example.com");
});

test("a new employee whose job is Manager gets manager access and a login in the same step", async ({ page }) => {
  await boot(page);
  let sent: { role?: string; login?: { email: string; role: string } } = {};
  await page.route("**/teams/t1/employees", (r) => { if (r.request().method() !== "POST") return r.fallback(); sent = JSON.parse(r.request().postData() ?? "{}"); return r.fulfill({ status: 201, json: { id: "e9" } }); });
  await page.goto("/app/employees/new");
  await page.getByLabel("Name", { exact: true }).fill("Mira Shah");
  await expect(page.getByLabel("Login email")).toHaveCount(0);        // nothing to fill in for someone without app access
  await page.getByLabel("Role", { exact: true }).fill("Manager");
  await expect(page.getByText("Everything except changing the team.")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect(page.getByText("Enter their login email, or choose No app access.")).toBeVisible();
  await page.getByLabel("Login email").fill("mira@example.com");
  await page.getByLabel(/Password/).fill("mira-password-1");
  await clean(page);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect.poll(() => sent.login).toMatchObject({ email: "mira@example.com", role: "manager" });
});

test("the owner makes a role, and it is suggested when adding an employee", async ({ page }) => {
  await boot(page);
  const roles: { id: string; name: string; access: object; people: number }[] = [];
  await page.route("**/teams/t1/roles", (r) => { if (r.request().method() === "POST") { roles.push({ id: "11111111-1111-4111-8111-111111111111", people: 0, ...JSON.parse(r.request().postData() ?? "{}") }); return r.fulfill({ status: 201, json: { id: roles[0]!.id } }); } return r.fulfill({ json: roles }); });
  await page.goto("/app/settings/roles");
  await page.getByRole("button", { name: "Add role" }).first().click();
  await page.getByLabel("Role name").fill("Cashier");
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("Choose at least one part this role can open.")).toBeVisible();
  await page.getByRole("button", { name: /^Payments and expenses/ }).click();
  await page.getByRole("option", { name: "Add only" }).click();
  await expect(page.getByText("Opens for viewing: Payments and expenses needs it").first()).toBeVisible(); // a payment needs the party
  await clean(page);
  await page.getByRole("button", { name: "Save role" }).click();
  await expect(page.getByText("Payments and expenses: Add only")).toBeVisible();
  expect(roles[0]!.access).toEqual({ payments: "create", parties: "view", masters: "view" });
  await clean(page);

  let sent: { login?: { role: string } } = {};
  await page.route("**/teams/t1/employees", (r) => { if (r.request().method() !== "POST") return r.fallback(); sent = JSON.parse(r.request().postData() ?? "{}"); return r.fulfill({ status: 201, json: { id: "e9" } }); });
  await page.goto("/app/employees/new");
  await expect(page.locator("#job-titles option[value=Cashier]")).toHaveCount(1);
  await page.getByLabel("Name", { exact: true }).fill("Chetan");
  await page.getByLabel("Role", { exact: true }).fill("Cashier");
  await page.getByLabel("Login email").fill("chetan@example.com");
  await page.getByLabel(/Password/).fill("chetan-password-1");
  await clean(page);
  await page.getByRole("button", { name: "Save", exact: true }).first().click();
  await expect.poll(() => sent.login?.role).toBe(roles[0]!.id);
});

test("someone with a role of your own sees only the parts it opens", async ({ page }, info) => {
  await boot(page);
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "custom", roleName: "Cashier", access: { payments: "create", parties: "view", masters: "view" }, ch: false, chManager: false }] }));
  await page.goto("/app/employees");
  await expect(page.getByRole("button", { name: "Add employee" })).toHaveCount(0);
  if (info.project.name === "desktop") {
    const menu = page.getByRole("navigation").first();
    await expect(menu.getByRole("button", { name: "Parties" })).toBeVisible();
    for (const closed of ["Sales", "Purchase", "Stock", "Staff"]) await expect(menu.getByRole("button", { name: closed })).toHaveCount(0);
  }
});

test("a manager can add a role, and sees why one that is in use cannot be changed", async ({ page }) => {
  await boot(page);
  await page.route("**/teams", (r) => r.fulfill({ json: [{ id: "t1", name: "Asha Textiles", role: "manager", ch: false, chManager: false }] }));
  await page.route("**/teams/t1/roles", (r) => r.fulfill({ json: [{ id: "r1", name: "Cashier", people: 2, access: { payments: "create" } }, { id: "r2", name: "Helper", people: 0, access: { stock: "view" } }] }));
  await page.goto("/app/settings/roles");
  await expect(page.getByText("Only the owner can change it")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit Cashier" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Edit Helper" })).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Add role" }).first().click();
  await expect(page.getByLabel("Role name")).toBeVisible();
});
