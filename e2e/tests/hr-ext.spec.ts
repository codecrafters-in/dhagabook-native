import { expect, test } from "@playwright/test";
import { boot, clean } from "./ext-helpers";

const emp = (id: string, name: string, today: string) => ({ id, name, role: "Salesman", place: "Shop", phone: "+91 97000 00000", joinedOn: "2022-07-01", basic: 14000, advance: 0, active: true, today });

test("employees, attendance, leave and payroll", async ({ page }) => {
  await boot(page);
  await page.route("**/teams/t1/employees", (r) => r.fulfill({ json: { rows: [emp("e1", "Ravi Patel", "present"), emp("e2", "Sunita Devi", "leave")], total: 2, presentToday: 1, onLeaveToday: 1 } }));
  await page.goto("/app/employees");
  await expect(page.getByTestId("emp-total")).toContainText("2");
  await expect(page.getByText("On leave").last()).toBeVisible();
  await clean(page);

  let put = "", leave = "";
  const approved: string[] = [];
  await page.route("**/teams/t1/attendance?*", (r) => r.fulfill({ json: { month: "2026-12", days: 31, employees: [{ id: "e1", name: "Ravi Patel", marks: { "1": "P" }, total: 1 }] } }));
  await page.route("**/teams/t1/attendance", (r) => { put = r.request().postData() ?? ""; return r.fulfill({ status: 204, body: "" }); });
  await page.route("**/teams/t1/attendance/today", (r) => r.fulfill({ json: [{ id: "e1", name: "Ravi Patel", mark: "P", status: "working", inAt: "09:05", outAt: null, breakMin: 0, workedMin: 120, hasLogin: true }] }));
  await page.route("**/teams/t1/punch-link", (r) => r.fulfill({ json: { key: "abc123" } }));
  await page.goto("/app/attendance");
  await page.getByRole("button", { name: /Ravi Patel, 1 .*Present/ }).click();
  await page.getByRole("dialog", { name: /Ravi Patel, 01/ }).getByRole("button", { name: "Half day" }).click();
  await expect.poll(() => put).toContain('"mark":"H"');
  // Leave is a real, approved leave request, so payroll knows whether the day is paid.
  await page.route("**/teams/t1/leave-requests", (r) => { leave = r.request().postData() ?? ""; return r.fulfill({ status: 201, json: { id: "l9" } }); });
  await page.route("**/teams/t1/leave-requests/l9/decision", (r) => { approved.push(r.request().postData() ?? ""); return r.fulfill({ json: { id: "l9" } }); });
  await page.getByRole("button", { name: /Ravi Patel, 1 .*Present/ }).click();
  await page.getByRole("dialog", { name: /Ravi Patel, 01/ }).getByRole("button", { name: "Leave" }).click();
  await page.getByRole("dialog", { name: /Leave for Ravi Patel/ }).getByRole("button", { name: "Give leave" }).click();
  await expect.poll(() => approved.join()).toContain("approved");
  expect(leave).toContain('"employeeId":"e1"');
  expect(leave).toContain('"type":"casual"');
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await clean(page);

  await page.route("**/teams/t1/leave-requests", (r) => r.fulfill({ json: [{ id: "l1", employeeId: "e2", name: "Sunita Devi", type: "casual", fromDate: `${new Date().getFullYear()}-11-25`, toDate: `${new Date().getFullYear()}-11-27`, days: 3, reason: "Family function", status: "pending" }] }));
  let decided = "";
  await page.route("**/teams/t1/leave-requests/l1/decision", (r) => { decided = r.request().postData() ?? ""; return r.fulfill({ json: { id: "l1" } }); });
  await page.goto("/app/leave");
  await page.getByRole("button", { name: "Approve" }).click();
  await expect.poll(() => decided).toContain("approved");
  await clean(page);

  await page.route("**/teams/t1/payroll?*", (r) => r.fulfill({ json: { month: "2026-12", rows: [{ id: "x1", employeeId: "e1", name: "Ravi Patel", basic: 14000, daysPaid: 26, earned: 14000, advance: 3000, netPay: 11000, paidOn: null }], total: 14000, basic: 14000, advance: 3000, toPay: 11000 } }));
  await page.goto("/app/payroll");
  await expect(page.getByTestId("pay-topay")).toContainText("₹11,000");
  await page.getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("dialog", { name: /Salary slip/ })).toBeVisible();
  await clean(page);
});
