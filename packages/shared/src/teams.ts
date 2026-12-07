import { z } from "zod";
import { EmailSchema } from "./auth";

export const ROLES = ["owner", "manager", "salesperson", "accountant", "staff"] as const;
export type Role = (typeof ROLES)[number];
export const RoleSchema = z.enum(ROLES);

export const CreateTeamSchema = z.object({ name: z.string().trim().min(2).max(100) });
export const InviteSchema = z.object({ email: EmailSchema, role: RoleSchema.exclude(["owner"]).default("staff") });
export const AcceptInviteSchema = z.object({ token: z.string().min(20).max(200) });

/** ch / chManager: the CH (cash book) rights of this member in this team. Owners have both. */
export interface TeamSummary { id: string; name: string; role: Role; ch: boolean; chManager: boolean }
export interface MemberInfo { userId: string; name: string; email: string; role: Role; chAccess: boolean; chManager: boolean }
