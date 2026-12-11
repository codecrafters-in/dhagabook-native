import { z } from "zod";
import { EmailSchema } from "./auth";

export const ROLES = ["owner", "manager", "salesperson", "accountant", "staff", "employee"] as const;
export type Role = (typeof ROLES)[number];
export const RoleSchema = z.enum(ROLES);

/** Switching the CH book needs the owner's code once one is set. `newCode` sets it the first time or changes it. */
export const BooksSwitchSchema = z.object({ chEnabled: z.boolean().optional(), code: z.string().max(40).optional(), newCode: z.string().min(4, "Use at least 4 characters").max(40).optional() });
export interface BooksState { chEnabled: boolean; hasCode: boolean; error?: string }
export const CreateTeamSchema = z.object({ name: z.string().trim().min(2).max(100) });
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
export interface PendingInvite { id: string; email: string; role: Exclude<Role, "owner">; expiresAt: string }
