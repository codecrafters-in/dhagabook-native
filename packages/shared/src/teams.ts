import type { PlanState } from "./plan";
import { z } from "zod";
import { EmailSchema, PasswordSchema } from "./auth";
import type { RoleAccess } from "./permissions";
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
export const AcceptInviteSchema = z.object({ token: z.string().min(20).max(200) });

/** ch / chManager: the CH (cash book) rights of this member in this team. Owners have both. */
export interface TeamSummary { id: string; name: string; /** "custom" for a role the company made: `access` then says what it opens and `roleName` is its name. */ role: Role | "custom"; roleName?: string | null; access?: RoleAccess | null; /** This login belongs to an employee of the active team, who can punch in and out. */ punches?: boolean; ch: boolean; chManager: boolean; /** Sent only when there is something to say: the free or paid time is ending or has ended. */ plan?: PlanState }
export interface MemberInfo { userId: string; name: string; email: string; role: string; roleName?: string | null; chAccess: boolean; chManager: boolean }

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
/** A role that can be chosen for someone: a ready-made one, or the id of one the company made. */
export const RoleChoiceSchema = z.union([z.enum(ACCESS_ROLES), z.uuid()]);
/** The same for an invite, which cannot be for the punch screen only. */
export const InviteRoleSchema = z.union([z.enum(["manager", "salesperson", "accountant", "staff"]), z.uuid()]);
export const InviteSchema = z.object({ email: EmailSchema, role: InviteRoleSchema.default("staff") });
/** The name of a role as people see it. */
export const roleTitle = (role: string, own?: string | null): string => own ?? ROLE_LABEL[role as Role] ?? role;

/**
 * The app access that fits a job title: a role the company made with that name, else a ready-made one ("Sales man" -> salesperson).
 * "" when the title says nothing about it: then nothing is suggested.
 */
export function accessForJob(job: string, own: readonly { id: string; name: string }[] = []): string {
  const mine = own.find((r) => r.name.trim().toLowerCase() === job.trim().toLowerCase());
  if (mine) return mine.id;
  const j = job.toLowerCase().replace(/[^a-z]/g, "");
  if (/^(general|shop|store|office|branch|factory|production)?manager$/.test(j)) return "manager";
  if (/^sales(man|men|person|woman|girl|boy|executive|staff)?$/.test(j)) return "salesperson";
  if (/^(accountant|accounts?|accountsexecutive|munim)$/.test(j)) return "accountant";
  if (/^(godown|store|warehouse|stock)(keeper|incharge|man|staff)$/.test(j)) return "staff";
  return "";
}
/** The login typed on the employee form: none when no access is chosen, else checked in plain words. */
export function employeeLogin(access: string, email: string, password: string): { error: string } | { login?: { email: string; password: string; role: string } } {
  if (!access) return {};
  if (!EmailSchema.safeParse(email.trim()).success) return { error: "Enter their login email, or choose No app access." };
  if (!PasswordSchema.safeParse(password).success) return { error: "The password needs 10 or more characters." };
  return { login: { email: email.trim(), password, role: access } };
}
export interface PendingInvite { id: string; email: string; role: string; expiresAt: string }
