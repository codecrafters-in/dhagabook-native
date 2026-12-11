import type { PunchPhoto, AttendanceGrid, EmployeeLog, MyDay, TodayRow, BomRow, EInvoiceList, EmployeeList, EWayBillDetail, EWayBillList, EWayPartA, FollowupRow, Gstr1, Gstr3b, HsnSummary, JobWorkRow, LeadRow, LeaveRow, PayrollView, PlanRow, PlanSuggestion } from "@dhagabook/shared";
import { api } from "./api";

/** Client for the GST, production, HR and CRM modules. Every call is for the active team. */
const t = (tid: string, p: string) => `/teams/${tid}${p}`;
const get = <R>(tid: string, p: string) => api<R>(t(tid, p), { auth: true });
const send = <R>(tid: string, p: string, body: unknown, method = "POST") => api<R>(t(tid, p), { auth: true, method, body: body ?? {} });

export const gst = {
  gstr1: (tid: string, month: string) => get<Gstr1>(tid, `/reports/gstr1?month=${month}`),
  gstr1Json: (tid: string, month: string) => get<unknown>(tid, `/reports/gstr1/json?month=${month}`),
  gstr3b: (tid: string, month: string) => get<Gstr3b>(tid, `/reports/gstr3b?month=${month}`),
  gstr3bJson: (tid: string, month: string) => get<unknown>(tid, `/reports/gstr3b/json?month=${month}`),
  hsn: (tid: string, month: string) => get<HsnSummary>(tid, `/reports/hsn-summary?month=${month}`),
  einvoices: (tid: string, month: string) => get<EInvoiceList>(tid, `/e-invoices?month=${month}`),
  requestEinvoices: (tid: string, docIds: string[]) => send<{ queued: number; gspConnected: boolean }>(tid, "/e-invoices", { docIds }),
  eways: (tid: string) => get<EWayBillList>(tid, "/e-way-bills"),
  ewayOne: (tid: string, id: string) => get<EWayBillDetail>(tid, `/e-way-bills/${id}`),
  createEway: (tid: string, docId: string) => send<{ id: string; existed: boolean }>(tid, "/e-way-bills", { docId }),
  editEway: (tid: string, id: string, b: object) => send(tid, `/e-way-bills/${id}`, b, "PATCH"),
  deleteEway: (tid: string, id: string) => api<void>(t(tid, `/e-way-bills/${id}`), { auth: true, method: "DELETE" }),
  cancelEway: (tid: string, id: string, b: { reason: number; remarks: string }) => send(tid, `/e-way-bills/${id}/cancel`, b),
  resetEway: (tid: string, id: string) => send(tid, `/e-way-bills/${id}/reset`, {}),
  saveEwayNumber: (tid: string, id: string, b: object) => send(tid, `/e-way-bills/${id}/number`, b),
  ewayPartA: (tid: string, ids: string[]) => get<EWayPartA>(tid, ids.length === 1 ? `/e-way-bills/${ids[0]}/part-a` : `/e-way-bills/part-a?ids=${ids.join(",")}`),
};
export const production = {
  jobWorks: (tid: string) => get<JobWorkRow[]>(tid, "/job-works"),
  addJobWork: (tid: string, b: object) => send(tid, "/job-works", b),
  setJobWork: (tid: string, id: string, b: object) => send(tid, `/job-works/${id}`, b, "PATCH"),
  receiveJobWork: (tid: string, id: string, b: object) => send(tid, `/job-works/${id}/receive`, b),
  cancelJobWork: (tid: string, id: string, reason: string) => send(tid, `/job-works/${id}/cancel`, { reason }),
  deleteJobWork: (tid: string, id: string, reason: string) => api<void>(t(tid, `/job-works/${id}?reason=${encodeURIComponent(reason)}`), { auth: true, method: "DELETE" }),
  deleteBom: (tid: string, id: string, reason: string) => api<void>(t(tid, `/boms/${id}?reason=${encodeURIComponent(reason)}`), { auth: true, method: "DELETE" }),
  cancelPlan: (tid: string, id: string, reason: string) => send(tid, `/production-plans/${id}/cancel`, { reason }),
  deletePlan: (tid: string, id: string, reason: string) => api<void>(t(tid, `/production-plans/${id}?reason=${encodeURIComponent(reason)}`), { auth: true, method: "DELETE" }),
  boms: (tid: string) => get<BomRow[]>(tid, "/boms"),
  addBom: (tid: string, b: object) => send(tid, "/boms", b),
  setBom: (tid: string, id: string, b: object) => send(tid, `/boms/${id}`, b, "PATCH"),
  plans: (tid: string) => get<PlanRow[]>(tid, "/production-plans"),
  suggestions: (tid: string) => get<PlanSuggestion[]>(tid, "/production-suggestions"),
  addPlan: (tid: string, b: object) => send(tid, "/production-plans", b),
  setPlan: (tid: string, id: string, b: object) => send(tid, `/production-plans/${id}`, b, "PATCH"),
};
export const hr = {
  employees: (tid: string) => get<EmployeeList>(tid, "/employees"),
  addEmployee: (tid: string, b: object) => send(tid, "/employees", b),
  setEmployee: (tid: string, id: string, b: object) => send(tid, `/employees/${id}`, b, "PATCH"),
  deleteEmployee: (tid: string, id: string) => api(t(tid, `/employees/${id}`), { auth: true, method: "DELETE" }),
  setLogin: (tid: string, id: string, b: { email: string; password: string }) => send(tid, `/employees/${id}/login`, b, "PUT"),
  removeLogin: (tid: string, id: string) => api(t(tid, `/employees/${id}/login`), { auth: true, method: "DELETE" }),
  setPin: (tid: string, id: string, pin: string) => send(tid, `/employees/${id}/pin`, { pin }, "PUT"),
  link: (tid: string) => get<{ key: string | null }>(tid, "/punch-link"),
  newLink: (tid: string) => send<{ key: string }>(tid, "/punch-link", {}),
  stopLink: (tid: string) => api(t(tid, "/punch-link"), { auth: true, method: "DELETE" }),
  photos: (tid: string, id: string, day: string) => get<PunchPhoto[]>(tid, `/employees/${id}/punch-photos?day=${day}`),
  employeeLog: (tid: string, id: string, month: string) => get<EmployeeLog>(tid, `/employees/${id}/attendance-log?month=${month}`),
  board: (tid: string) => get<TodayRow[]>(tid, "/attendance/today"),
  myDay: (tid: string, month?: string) => get<MyDay>(tid, `/me/attendance${month ? `?month=${month}` : ""}`),
  myLeaves: (tid: string) => get<LeaveRow[]>(tid, "/me/leave-requests"),
  applyLeave: (tid: string, b: object) => send<{ id: string }>(tid, "/me/leave-requests", b),
  punch: (tid: string, kind: string) => send<MyDay>(tid, "/me/attendance/punch", { kind }),
  attendance: (tid: string, month: string) => get<AttendanceGrid>(tid, `/attendance?month=${month}`),
  mark: (tid: string, b: { employeeId: string; date: string; mark: string | null }) => send(tid, "/attendance", b, "PUT"),
  markToday: (tid: string) => send<{ marked: number }>(tid, "/attendance/mark-today", {}),
  leaves: (tid: string) => get<LeaveRow[]>(tid, "/leave-requests"),
  addLeave: (tid: string, b: object) => send(tid, "/leave-requests", b),
  setLeave: (tid: string, id: string, b: object) => send(tid, `/leave-requests/${id}`, b, "PATCH"),
  decide: (tid: string, id: string, status: "approved" | "rejected" | "cancelled" | "pending") => send(tid, `/leave-requests/${id}/decision`, { status }),
  payroll: (tid: string, month: string) => get<PayrollView>(tid, `/payroll?month=${month}`),
  payPayroll: (tid: string, b: { month: string; accountId: string; date?: string; employeeIds?: string[] }) => send<PayrollView>(tid, "/payroll/pay", b),
  unpayPayroll: (tid: string, month: string, employeeId: string) => send<PayrollView>(tid, "/payroll/unpay", { month, employeeId }),
};
export const crm = {
  leads: (tid: string) => get<LeadRow[]>(tid, "/leads"),
  addLead: (tid: string, b: object) => send(tid, "/leads", b),
  setLead: (tid: string, id: string, b: object) => send(tid, `/leads/${id}`, b, "PATCH"),
  deleteLead: (tid: string, id: string) => api(t(tid, `/leads/${id}`), { auth: true, method: "DELETE" }),
  deleteFollowup: (tid: string, id: string) => api(t(tid, `/followups/${id}`), { auth: true, method: "DELETE" }),
  followups: (tid: string) => get<FollowupRow[]>(tid, "/followups"),
  addFollowup: (tid: string, b: object) => send(tid, "/followups", b),
  setFollowup: (tid: string, id: string, b: object) => send(tid, `/followups/${id}`, b, "PATCH"),
};
