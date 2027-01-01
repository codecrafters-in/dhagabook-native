import type { Module } from "@dhagabook/shared";
import type { IconName } from "./icons";
import { SET_GROUPS } from "./settings-nav";

type Part = "production" | "staff" | "eInvoice";
/** `part`: an optional part of the menu (Settings, Menu parts). `mod`: what the role must be allowed to see. */
interface MenuLeaf { label: string; href: string; hint?: string; part?: Part; mod?: Module }
export interface MenuGroup { id: string; label: string; icon: IconName; items: MenuLeaf[]; mod?: Module; part?: Part; /** Tapping it opens this page at once, with nothing to unfold. */ href?: string }

/** The whole web menu, grouped the way the web groups it. Words match the web app. */
export const MENU: MenuGroup[] = [
  { id: "sales", label: "Sales", icon: "receipt", mod: "sales", items: [
    { label: "Estimates", href: "/invoices?type=quotation" }, { label: "Sales orders", href: "/invoices?type=order" }, { label: "Bills", href: "/invoices" },
    { label: "Delivery challans", href: "/challans" }, { label: "Sale returns", href: "/credit-notes" },
  ] },
  { id: "purchase", label: "Purchase", icon: "cart", mod: "purchase", items: [
    { label: "Purchase orders", href: "/purchase/orders" }, { label: "Purchase bills", href: "/purchase" }, { label: "Purchase returns", href: "/purchase/debit-notes" },
  ] },
  { id: "inventory", label: "Inventory", icon: "box", mod: "products", items: [
    { label: "Products", href: "/catalog" }, { label: "Categories and options", href: "/categories" }, { label: "Stock", href: "/stock", mod: "stock" }, { label: "Transfers", href: "/product/transfer", mod: "stock" },
    { label: "Stock count", href: "/stock-count", mod: "stock" }, { label: "Sets and bundles", href: "/bundles" }, { label: "Labels", href: "/labels" },
  ] },
  { id: "parties", label: "Parties", icon: "users", mod: "parties", items: [
    { label: "Customers", href: "/parties" }, { label: "Suppliers", href: "/parties?kind=vendor" }, { label: "Agents", href: "/agents" }, { label: "Transporters", href: "/transporters" },
  ] },
  { id: "accounts", label: "Accounts", icon: "wallet", mod: "payments", items: [
    { label: "Payments", href: "/payments" }, { label: "Expenses", href: "/payments?tab=expenses" }, { label: "Ledger", href: "/ledger", mod: "reports" },
    { label: "Day book", href: "/day-book", mod: "reports" }, { label: "Cash and bank", href: "/cash-bank" }, { label: "Follow-ups", href: "/followups", mod: "crm" },
  ] },
  /** Only for people who cannot see Accounts, where it normally is. */
  { id: "followups", label: "Follow-ups", icon: "clock", mod: "crm", href: "/followups", items: [{ label: "Follow-ups", href: "/followups" }] },
  { id: "gst", label: "GST and e-way", icon: "gst", mod: "reports", items: [
    { label: "e-Invoice", href: "/gst/e-invoice", part: "eInvoice" }, { label: "e-Way bill", href: "/gst/eway" }, { label: "GSTR-1", href: "/gst/gstr-1" }, { label: "GSTR-3B", href: "/gst/gstr-3b" }, { label: "HSN summary", href: "/gst/hsn" },
  ] },
  { id: "production", label: "Production", icon: "factory", mod: "production", part: "production", items: [
    { label: "Production", href: "/production" }, { label: "Shop floor", href: "/shop-floor" }, { label: "Bill of materials", href: "/bom" }, { label: "Work centers", href: "/work-centers" }, { label: "Job work", href: "/jobwork" },
  ] },
  { id: "staff", label: "Staff and payroll", icon: "staff", mod: "hr", part: "staff", items: [
    { label: "Employees", href: "/staff" }, { label: "Attendance", href: "/attendance" }, { label: "Leave", href: "/staff/leave" }, { label: "Payroll", href: "/staff/payroll" },
  ] },
  { id: "wa", label: "WhatsApp", icon: "chat", items: [
    { label: "Chats", href: "/whatsapp" }, { label: "Broadcasts", href: "/whatsapp/broadcasts" }, { label: "Messages", href: "/whatsapp/messages" }, { label: "Templates", href: "/whatsapp/templates" },
  ] },
  { id: "reports", label: "Reports", icon: "chart", mod: "reports", items: [
    { label: "All reports", href: "/reports" }, { label: "Sales register", href: "/reports/register" }, { label: "Profit and loss", href: "/reports/profit-loss" },
    { label: "Receivable ageing", href: "/reports/ageing" }, { label: "Stock summary", href: "/reports/stock" },
  ] },
  /** Everything that was deleted, to bring back or delete for good. */
  { id: "archive", label: "Archive", icon: "trash", href: "/archive", items: [{ label: "Archive", href: "/archive", hint: "Deleted things: bring back or delete for good" }] },
  /** Opens its own page; the items are only for the search and for what a role may see. */
  { id: "settings", label: "Settings", icon: "settings", href: "/settings", items: SET_GROUPS.flatMap((g) => g.items.map((i) => ({ label: i.label, href: `/settings?section=${i.id}`, hint: i.sub, mod: i.need }))) },
];

/** What this person sees: groups their role may open, without the optional parts that are switched off. */
export function menuFor(can: (m: Module, a: "view") => boolean, parts: Record<Part, boolean>, menu: MenuGroup[] = MENU): MenuGroup[] {
  return menu.filter((g) => (g.id !== "followups" || !can("payments", "view")) && (!g.mod || can(g.mod, "view")) && (!g.part || parts[g.part])).map((g) => ({ ...g, items: g.items.filter((i) => (!i.part || parts[i.part]) && (!i.mod || can(i.mod, "view"))) })).filter((g) => g.items.length > 0);
}

/** The "New" list (web: New menu), grouped. */
export interface NewItem { label: string; href: string; icon: IconName; mod: Module; part?: Part }
export const NEW_GROUPS: { title: string; items: NewItem[] }[] = [
  { title: "Sell", items: [
    { label: "New bill", href: "/quick-sale", icon: "receipt", mod: "sales" }, { label: "New estimate", href: "/quick-sale?kind=quotation", icon: "edit", mod: "sales" },
    { label: "New order", href: "/quick-sale?kind=order", icon: "box", mod: "sales" }, { label: "Receive payment", href: "/payment", icon: "wallet", mod: "payments" },
  ] },
  { title: "Buy", items: [
    { label: "New purchase bill", href: "/purchase/new", icon: "cart", mod: "purchase" }, { label: "Purchase order", href: "/purchase/order-new", icon: "cart", mod: "purchase" },
    { label: "Pay supplier", href: "/payment?kind=payment", icon: "wallet", mod: "payments" }, { label: "Add expense", href: "/expense/new", icon: "tag", mod: "payments" },
  ] },
  { title: "Add", items: [
    { label: "Add party", href: "/party/new", icon: "users", mod: "parties" }, { label: "Add product", href: "/product/new", icon: "box", mod: "products" },
    { label: "Add employee", href: "/staff/new", icon: "staff", mod: "hr", part: "staff" }, { label: "Print labels", href: "/labels", icon: "barcode", mod: "products" },
  ] },
  { title: "Make", items: [
    { label: "New production", href: "/production/new", icon: "factory", mod: "production", part: "production" }, { label: "Job work", href: "/jobwork/new", icon: "layers", mod: "production", part: "production" }, { label: "Delivery challan", href: "/challans/new", icon: "truck", mod: "sales" },
  ] },
];

/** The "New" list for this person: only what their role may create. */
export const newFor = (can: (m: Module, a: "create") => boolean, parts: Record<Part, boolean>) =>
  NEW_GROUPS.map((g) => ({ ...g, items: g.items.filter((i) => can(i.mod, "create") && (!i.part || parts[i.part])) })).filter((g) => g.items.length > 0);

export type TabId = "home" | "sell" | "stock" | "parties" | "more";
/** Which bottom-bar tab a screen belongs to, from its path: so the bar is the same on every screen. */
export function tabFor(path: string): TabId | null {
  const p = path.split("?")[0] ?? "";
  if (/^\/(login|otp|forgot|signup|setup)(\/|$)|^\/$/.test(p) || p === "/index") return null;
  if (p === "/home" || p.startsWith("/notifications") || p.startsWith("/search")) return "home";
  if (/^\/(invoices|invoice|quick-sale|challans|credit-notes)(\/|$)/.test(p)) return "sell";
  if (/^\/(catalog|stock|product|labels|scan|transfers|stock-count|bundles|categories)(\/|$)/.test(p)) return "stock";
  if (/^\/(parties|party)(\/|$)/.test(p)) return "parties";
  return "more";
}
