import { z } from "zod";

/** Where an employee's salary is sent: a bank account, a UPI ID, or both. */
export const EmployeeBankSchema = z.object({
  bankName: z.string().trim().max(80).default(""), bankAccountName: z.string().trim().max(120).default(""),
  bankAccountNo: z.string().trim().regex(/^(\d{6,30})?$/, "Account number is digits only").default(""),
  bankIfsc: z.string().trim().toUpperCase().regex(/^([A-Z]{4}0[A-Z0-9]{6})?$/, "IFSC looks like SBIN0001234").default(""),
  upiId: z.string().trim().max(80).regex(/^([\w.-]+@[\w.-]+)?$/, "UPI ID looks like name@bank").default(""),
});
export type EmployeeBank = z.infer<typeof EmployeeBankSchema>;
export const BLANK_BANK: EmployeeBank = { bankName: "", bankAccountName: "", bankAccountNo: "", bankIfsc: "", upiId: "" };
export const bankOf = (r?: Partial<EmployeeBank> | null): EmployeeBank => ({ bankName: r?.bankName ?? "", bankAccountName: r?.bankAccountName ?? "", bankAccountNo: r?.bankAccountNo ?? "", bankIfsc: r?.bankIfsc ?? "", upiId: r?.upiId ?? "" });

/** Check the bank fields of a form: what is wrong in plain words, or the values to save. */
export function checkBank(f: EmployeeBank): { error: string } | { bank: EmployeeBank } {
  const p = EmployeeBankSchema.safeParse({ ...f, bankAccountNo: f.bankAccountNo.replace(/[\s-]/g, ""), bankIfsc: f.bankIfsc.replace(/\s/g, "") });
  if (!p.success) return { error: `${p.error.issues[0]!.message}.` };
  if (!!p.data.bankAccountNo !== !!p.data.bankIfsc) return { error: p.data.bankIfsc ? "Enter the account number too." : "Enter the IFSC of the bank too." };
  return { bank: p.data };
}

/** The bank details on one line, or "" when there are none. `hide` keeps only the last four digits, for a slip that is sent around. */
export function bankLine(r: Partial<EmployeeBank>, hide = false): string {
  const no = r.bankAccountNo ?? "";
  if (no) return [r.bankName, `A/c ${hide ? `XXXX${no.slice(-4)}` : no}`, hide ? "" : r.bankIfsc].filter(Boolean).join(", ");
  return r.upiId ? `UPI ${r.upiId}` : "";
}

export interface SlipRow extends Partial<EmployeeBank> { name: string; basic: number; daysPaid: number; daysInMonth: number; absentDays: number; earned: number; advance: number; netPay: number; paidOn: string | null; accountName: string | null }
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
export const slipMonth = (m: string): string => `${MONTHS[+m.slice(5, 7) - 1] ?? ""} ${m.slice(0, 4)}`;
/** The lines of a salary slip, the same on the PDF and in the message. */
export function slipLines(r: SlipRow, money: (n: number) => string): [string, string][] {
  const to = bankLine(r, true);
  return [["Basic salary", money(r.basic)], ["Days paid", `${r.daysPaid} of ${r.daysInMonth}`], ...(r.absentDays > 0 ? [["Absent days (not paid)", String(r.absentDays)] as [string, string]] : []),
    ["Earned", money(r.earned)], ["Advance cut", money(r.advance)], ["Net pay", money(r.netPay)], ["Status", r.paidOn ? `Paid on ${dmy(r.paidOn)}` : "Not paid yet"], ...(to ? [["Bank", to] as [string, string]] : [])];
}
/** The slip as a WhatsApp message to the employee. */
export function slipText(r: SlipRow, month: string, company: string): string {
  const money = (n: number) => `₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n)}`;
  return [`*Salary slip, ${slipMonth(month)}*`, company, "", `Name: ${r.name}`, ...slipLines(r, money).map(([k, v]) => (k === "Net pay" ? `*${k}: ${v}*` : `${k}: ${v}`))].join("\n");
}
