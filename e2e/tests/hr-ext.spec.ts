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

  await page.route(/teams\/t1\/payroll(\?|$)/, (r) => r.fulfill({ json: { month: "2026-12", rows: [{ id: "x1", employeeId: "e1", name: "Ravi Patel", basic: 14000, daysPaid: 26, earned: 14000, advance: 3000, netPay: 11000, paidOn: null }], total: 14000, basic: 14000, advance: 3000, toPay: 11000 } }));
  await page.goto("/app/payroll");
  await expect(page.getByTestId("pay-topay")).toContainText("₹11,000");
  await page.getByRole("button", { name: "View" }).click();
  await expect(page.getByRole("dialog", { name: /Salary slip/ })).toBeVisible();
  await clean(page);
});

test("payroll opens on last month while it is unpaid, and stays there after paying", async ({ page }) => {
  await boot(page);
  const asked: string[] = []; let paid = false, body: unknown;
  const row = () => ({ id: "x1", employeeId: "e1", name: "Ravi Patel", basic: 14000, daysPaid: 30, daysInMonth: 30, absentDays: 0, earned: 14000, advance: 0, netPay: 14000, paidOn: paid ? "2026-12-01" : null, accountName: paid ? "Cash" : null, leftOn: null, leftReason: "" });
  await page.route("**/teams/t1/accounts/balances*", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash", kind: "cash", book: "gst", balance: 50000 }] }));
  await page.route(/teams\/t1\/payroll(\?|$)/, (r) => {
    const q = new URL(r.request().url()).searchParams.get("month") ?? ""; asked.push(q);
    const month = q || "2026-11", due = [...(paid ? [] : [{ month: "2026-11", people: 1, toPay: 14000 }]), { month: "2026-10", people: 2, toPay: 9000 }];
    return r.fulfill({ json: { month, rows: [row()], total: 14000, basic: 14000, advance: 0, toPay: paid ? 0 : 14000, due } });
  });
  await page.route("**/teams/t1/payroll/pay", (r) => { body = r.request().postDataJSON(); paid = true; return r.fulfill({ json: {} }); });
  await page.goto("/app/payroll");
  await expect(page.getByText("Salary for November 2026", { exact: true })).toBeVisible();
  expect(asked[0]).toBe("");
  await expect(page.getByText("Salary for October 2026 is still to be paid: 2 people, ₹9,000.")).toBeVisible();
  await clean(page);
  await page.getByRole("button", { name: "Pay salary" }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: "Pay ₹14,000" }).click();
  await expect(page.getByText(/^Paid 0?1/).first()).toBeVisible();
  expect(body).toMatchObject({ month: "2026-11", employeeIds: ["e1"] });
  await expect(page.getByText("Salary for November 2026", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Open October 2026" }).click();
  await expect(page.getByText("Salary for October 2026", { exact: true })).toBeVisible();
});

test("salary from a bank shows where to send it, and the slip goes out on WhatsApp", async ({ page, context }) => {
  await boot(page);
  const row = { id: "x1", employeeId: "e1", name: "Ravi Patel", phone: "9876543210", basic: 15000, daysPaid: 29, daysInMonth: 30, absentDays: 1, earned: 14500, advance: 0, netPay: 14500, paidOn: null, accountName: null, leftOn: null, leftReason: "", bankName: "SBI", bankAccountName: "", bankAccountNo: "00123456789", bankIfsc: "SBIN0001234", upiId: "" };
  await page.route("**/teams/t1/accounts/balances*", (r) => r.fulfill({ json: [{ id: "a1", name: "Cash", kind: "cash", book: "gst", balance: 50000 }, { id: "a2", name: "HDFC", kind: "bank", book: "gst", balance: 90000 }] }));
  await page.route(/teams\/t1\/payroll(\?|$)/, (r) => r.fulfill({ json: { month: "2026-11", rows: [row, { ...row, id: "x2", employeeId: "e2", name: "Sunita Devi", phone: "", bankName: "", bankAccountNo: "", bankIfsc: "" }], total: 29000, basic: 30000, advance: 0, toPay: 29000 } }));
  await page.route("**/payroll/slip/e1?month=2026-11", (r) => r.fulfill({ contentType: "application/pdf", body: "%PDF-1.4 test" }));
  await context.route("https://wa.me/**", (r) => r.fulfill({ contentType: "text/html", body: "ok" }));
  await page.goto("/app/payroll");
  await page.getByRole("button", { name: "Pay all 2" }).first().click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("00123456789", { exact: false })).toHaveCount(0);
  await dialog.getByLabel("Pay from").click();
  await page.getByRole("option", { name: /HDFC/ }).click();
  await expect(dialog.getByText("SBI, A/c 00123456789, SBIN0001234")).toBeVisible();
  await expect(dialog.getByRole("link", { name: "Add bank details" })).toHaveAttribute("href", "/app/employees/e2/edit");
  await clean(page);
  const [csv] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "Bank list (CSV)" }).click()]);
  expect(csv.suggestedFilename()).toBe("salary-bank-2026-11.csv");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "View" }).first().click();
  await expect(dialog.getByText("SBI, A/c XXXX6789")).toBeVisible();
  const [chat] = await Promise.all([context.waitForEvent("page"), dialog.getByRole("button", { name: "Send on WhatsApp" }).click()]);
  await expect.poll(() => decodeURIComponent(chat.url())).toContain("wa.me/919876543210?text=*Salary slip, November 2026*");
  const [pdf] = await Promise.all([page.waitForEvent("download"), dialog.getByRole("button", { name: "PDF", exact: true }).click()]);
  expect(pdf.suggestedFilename()).toBe("salary-2026-11-Ravi-Patel.pdf");
  await clean(page);
});
