import { z } from "zod";
import { ROLE_LABEL, type Role } from "./teams";

export const MODULES = ["settings", "masters", "team", "products", "parties", "stock", "sales", "purchase", "payments", "reports", "production", "hr", "crm"] as const;
export type Module = (typeof MODULES)[number];
export const ACTIONS = ["view", "create", "edit", "delete"] as const;
export type Action = (typeof ACTIONS)[number];

const ALL: readonly Action[] = ACTIONS;
const RW: readonly Action[] = ["view", "create", "edit"];
const V: readonly Action[] = ["view"];

/**
 * What each role may do per module. Single source of truth: the API enforces it, the web hides what is not allowed.
 * Masters = sizes, colours, categories, units, godowns, taxes, payment terms (everyone reads them for dropdowns).
 * Settings = company details and numbering. Team: only the owner edits roles and CH rights; managers may invite. CH rights are separate flags on the member, not part of this table.
 */
export const ROLE_PERMISSIONS: Record<Role, Partial<Record<Module, readonly Action[]>>> = {
  owner: Object.fromEntries(MODULES.map((m) => [m, ALL])),
  manager: Object.fromEntries(MODULES.map((m) => [m, m === "team" ? (["view", "create"] as const) : ALL])),
  salesperson: { masters: V, products: RW, parties: RW, stock: V, sales: RW, payments: ["view", "create"], reports: V, crm: RW },
  accountant: { settings: V, masters: V, products: V, parties: V, stock: V, sales: V, purchase: RW, payments: ALL, reports: V, production: V, hr: RW },
  staff: { masters: V, products: V, parties: V, stock: RW, production: V },
  /** Self-service only: punches in and out for themselves (the /me endpoints need no module right). */
  employee: {},
};

/** How much a role a company makes itself may do in one part of the app. A part that is not named is closed. */
export const LEVELS = ["view", "create", "edit", "full"] as const;
export type Level = (typeof LEVELS)[number];
const LEVEL_ACTIONS: Record<Level, readonly Action[]> = { view: V, create: ["view", "create"], edit: RW, full: ALL };
export const LEVEL_LABEL: Record<Level, string> = { view: "View", create: "Add only", edit: "Add and edit", full: "Full" };
/** The parts an own role can open. Team is left out: who has which role is for the owner and managers only. */
export const ROLE_AREAS = [
  { module: "sales", area: "Sales and bills" }, { module: "purchase", area: "Purchase and bills" }, { module: "stock", area: "Stock" }, { module: "products", area: "Products" },
  { module: "parties", area: "Parties and ledger" }, { module: "payments", area: "Payments and expenses" }, { module: "reports", area: "GST and reports" },
  { module: "production", area: "Production" }, { module: "hr", area: "Staff and payroll" }, { module: "crm", area: "Leads and follow-ups" },
  { module: "settings", area: "Company settings" }, { module: "masters", area: "Lists (sizes, units, godowns, taxes)" },
] as const satisfies readonly { module: Module; area: string }[];
export type RoleModule = (typeof ROLE_AREAS)[number]["module"];
export type RoleAccess = Partial<Record<RoleModule, Level>>;

/** What a part cannot work without: a bill needs the customer, the product and its stock to be seen. */
const NEEDS: Partial<Record<RoleModule, readonly RoleModule[]>> = { sales: ["parties", "products", "stock"], purchase: ["parties", "products", "stock"], stock: ["products"], production: ["products", "stock"], payments: ["parties"], crm: ["parties"] };
/** The parts another chosen part needs, with the name of the first one that needs it. The lists (sizes, units…) are needed by all. */
export function neededBy(access: RoleAccess): Partial<Record<RoleModule, string>> {
  const out: Partial<Record<RoleModule, string>> = {};
  for (const a of ROLE_AREAS) if (access[a.module]) for (const n of [...(NEEDS[a.module] ?? []), "masters" as const]) if (n !== a.module) out[n] ??= a.area;
  return out;
}
/** The access with "View" added wherever a chosen part needs it. */
export function withNeeds(access: RoleAccess): RoleAccess {
  const out: RoleAccess = {}, need = neededBy(access);
  for (const { module } of ROLE_AREAS) { const l = access[module] ?? (need[module] ? "view" : undefined); if (l) out[module] = l; }
  return out;
}
const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const READY = new Set(Object.entries(ROLE_LABEL).flat().map(plain));
export const TeamRoleSchema = z.object({
  name: z.string().trim().min(1, "Enter a name for the role").max(40, "Keep the name under 40 letters").refine((n) => !READY.has(plain(n)), "That name is used by a ready-made role. Choose another name."),
  access: z.partialRecord(z.enum(ROLE_AREAS.map((a) => a.module) as [RoleModule, ...RoleModule[]]), z.enum(LEVELS)).refine((a) => Object.keys(a).length > 0, "Choose at least one part this role can open").transform((a) => withNeeds(a)),
});
export type TeamRoleInput = z.output<typeof TeamRoleSchema>;
export interface TeamRole { id: string; name: string; access: RoleAccess; /** How many people have it now. */ people: number }

/** What a role made by the company opens, in a line: "Sales and bills: Add and edit, Stock: View". */
export const accessText = (access: RoleAccess): string => ROLE_AREAS.filter((a) => access[a.module]).map((a) => `${a.area}: ${LEVEL_LABEL[access[a.module]!]}`).join(", ");

/** May this person do it? `who` is a ready-made role by name, or the access of a role the company made. Anything unknown may do nothing. */
export function can(who: string | RoleAccess | null | undefined, module: Module, action: Action): boolean {
  if (!who) return false;
  if (typeof who === "string") return who in ROLE_PERMISSIONS && (ROLE_PERMISSIONS[who as Role][module]?.includes(action) ?? false);
  const level = module === "team" ? undefined : who[module];
  return level ? (LEVEL_ACTIONS[level]?.includes(action) ?? false) : false;
}
