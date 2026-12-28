import { z } from "zod";
import { EmailSchema, PasswordSchema } from "./auth";
import { GSTIN_MESSAGES, GST_STATES, gstinProblem } from "./gstin";

export const ROLES = ["owner", "manager", "salesperson", "accountant", "staff", "employee"] as const;
export type Role = (typeof ROLES)[number];
export const RoleSchema = z.enum(ROLES);

/** Switching the CH book needs the owner's code once one is set. `newCode` sets it the first time or changes it. */
export const BooksSwitchSchema = z.object({ chEnabled: z.boolean().optional(), code: z.string().max(40).optional(), newCode: z.string().min(4, "Use at least 4 characters").max(40).optional() });
export interface BooksState { chEnabled: boolean; hasCode: boolean; /** The cash book is switched off for everyone for now: nothing may offer it. */ locked?: boolean; error?: string }
/**
 * Creating a business: its name, and (from the one-step setup after signup) GSTIN, state, city and phone. A GSTIN, when given, must be valid; the state code
 * comes from its first two digits, so the state cannot disagree with it. All of these are optional so a team can also be made with just a name.
 */
export const CreateTeamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  gstin: z.string().trim().toUpperCase().max(15).default("").superRefine((g, ctx) => { const p = g ? gstinProblem(g) : null; if (p) ctx.addIssue({ code: "custom", message: GSTIN_MESSAGES[p] }); }),
  state: z.string().trim().max(80).default("").refine((v) => !v || Object.values(GST_STATES).includes(v), "Choose a state from the list"),
  city: z.string().trim().max(80).default(""),
  phone: z.string().trim().max(30).default(""),
}).refine((v) => !v.gstin || !v.state || GST_STATES[v.gstin.slice(0, 2)] === v.state, { message: "The state does not match the GSTIN", path: ["state"] });
export type CreateTeam = z.infer<typeof CreateTeamSchema>;
export const InviteSchema = z.object({ email: EmailSchema, role: RoleSchema.exclude(["owner", "employee"]).default("staff") });
export const AcceptInviteSchema = z.object({ token: z.string().min(20).max(200) });

/** ch / chManager: the CH (cash book) rights of this member in this team. Owners have both. */
export interface TeamSummary { id: string; name: string; role: Role; ch: boolean; chManager: boolean }
export interface MemberInfo { userId: string; name: string; email: string; role: Role; chAccess: boolean; chManager: boolean }

/** Names shown to people (the stored value stays lower case). */
export const ROLE_LABEL: Record<Role, string> = { owner: "Owner", manager: "Manager", accountant: "Accountant", salesperson: "Salesman", staff: "Godown keeper", employee: "Employee" };
/** What each role can do, in a sentence, shown next to the role picker. */
export const ROLE_INFO: Record<Role, string> = {
  owner: "Everything, including team and settings.",
  manager: "Everything except changing the team.",
  salesperson: "Sales, customers, products, follow-ups. Can see stock and reports. Cannot delete or see purchase.",
  accountant: "Payments, purchase, reports and GST. Can view sales and stock.",
  staff: "Stock, goods in and out. Can view products and customers.",
  employee: "Only their own attendance: punch in, break, punch out.",
};
/** What an employee's own login can be given. "employee" is the punch screen only; the owner's role is never given away. */
export const ACCESS_ROLES = ["employee", "salesperson", "accountant", "staff", "manager"] as const satisfies readonly Role[];
export type AccessRole = (typeof ACCESS_ROLES)[number];
/** The app access that fits a job title ("Sales man" -> salesperson). "" when the title says nothing about it: then nothing is suggested. */
export function accessForJob(job: string): AccessRole | "" {
  const j = job.toLowerCase().replace(/[^a-z]/g, "");
  if (/^(general|shop|store|office|branch|factory|production)?manager$/.test(j)) return "manager";
  if (/^sales(man|men|person|woman|girl|boy|executive|staff)?$/.test(j)) return "salesperson";
  if (/^(accountant|accounts?|accountsexecutive|munim)$/.test(j)) return "accountant";
  if (/^(godown|store|warehouse|stock)(keeper|incharge|man|staff)$/.test(j)) return "staff";
  return "";
}
/** The login typed on the employee form: none when no access is chosen, else checked in plain words. */
export function employeeLogin(access: AccessRole | "", email: string, password: string): { error: string } | { login?: { email: string; password: string; role: AccessRole } } {
  if (!access) return {};
  if (!EmailSchema.safeParse(email.trim()).success) return { error: "Enter their login email, or choose No app access." };
  if (!PasswordSchema.safeParse(password).success) return { error: "The password needs 10 or more characters." };
  return { login: { email: email.trim(), password, role: access } };
}
export interface PendingInvite { id: string; email: string; role: Exclude<Role, "owner">; expiresAt: string }
