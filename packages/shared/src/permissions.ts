import type { Role } from "./teams";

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

export function can(role: string | null | undefined, module: Module, action: Action): boolean {
  if (!role || !(role in ROLE_PERMISSIONS)) return false;
  return ROLE_PERMISSIONS[role as Role][module]?.includes(action) ?? false;
}
