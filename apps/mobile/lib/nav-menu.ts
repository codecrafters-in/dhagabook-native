import type { IconName } from "./icons";

export interface MenuLeaf { label: string; href: string; hint?: string }
export interface MenuGroup { id: string; label: string; icon: IconName; items: MenuLeaf[] }

/** Everything on the web menu except Reports, grouped the way the web groups it. Words match the web app. */
export const MENU: MenuGroup[] = [
  { id: "sales", label: "Sales", icon: "receipt", items: [
    { label: "Invoices", href: "/invoices" }, { label: "Quotations", href: "/invoices?type=quotation" }, { label: "Sales orders", href: "/invoices?type=order" },
    { label: "Delivery challans", href: "/challans" }, { label: "Credit notes", href: "/credit-notes" }, { label: "Point of sale", href: "/quick-sale", hint: "Quick bill" },
  ] },
  { id: "purchase", label: "Purchase", icon: "cart", items: [
    { label: "Purchase orders", href: "/purchase/orders" }, { label: "Vendor bills", href: "/purchase" }, { label: "Debit notes", href: "/purchase/debit-notes" },
  ] },
  { id: "parties", label: "Parties", icon: "users", items: [
    { label: "Customers", href: "/parties" }, { label: "Vendors", href: "/parties?kind=vendor" }, { label: "Agents", href: "/agents" }, { label: "Transporters", href: "/transporters" },
  ] },
  { id: "inventory", label: "Inventory", icon: "box", items: [
    { label: "Products", href: "/catalog" }, { label: "Stock", href: "/stock" }, { label: "Categories and options", href: "/categories" }, { label: "Transfers", href: "/product/transfer" },
    { label: "Stock count", href: "/stock-count" }, { label: "Bundles and rolls", href: "/bundles" }, { label: "Labels", href: "/labels" },
  ] },
  { id: "accounts", label: "Accounts", icon: "wallet", items: [
    { label: "Payments", href: "/payments" }, { label: "Expenses", href: "/payments?tab=expenses" }, { label: "Ledger", href: "/ledger" },
    { label: "Day book", href: "/day-book" }, { label: "Cash and bank", href: "/cash-bank" }, { label: "Follow-ups", href: "/followups" },
  ] },
  { id: "production", label: "Production", icon: "factory", items: [
    { label: "Production plan", href: "/production" }, { label: "Bill of materials", href: "/bom" }, { label: "Job work", href: "/jobwork" },
  ] },
  { id: "staff", label: "Staff and payroll", icon: "staff", items: [
    { label: "Employees", href: "/staff" }, { label: "Attendance", href: "/attendance" }, { label: "Leave", href: "/staff/leave" }, { label: "Payroll", href: "/staff/payroll" },
  ] },
  { id: "settings", label: "Settings", icon: "settings", items: [
    { label: "Company", href: "/settings?section=company" }, { label: "Numbering", href: "/settings?section=numbering" }, { label: "Taxes", href: "/settings?section=taxes" },
    { label: "Godowns", href: "/settings?section=godowns" }, { label: "Units", href: "/settings?section=units" }, { label: "Team", href: "/settings?section=users" },
  ] },
];

/** The "New" list (web: New menu), grouped. */
export interface NewItem { label: string; href: string; icon: IconName }
export const NEW_GROUPS: { title: string; items: NewItem[] }[] = [
  { title: "Sell", items: [
    { label: "New bill", href: "/quick-sale", icon: "receipt" }, { label: "New quotation", href: "/quick-sale?kind=quotation", icon: "edit" },
    { label: "New order", href: "/quick-sale?kind=order", icon: "box" }, { label: "Receive payment", href: "/payment", icon: "wallet" },
  ] },
  { title: "Buy", items: [
    { label: "New vendor bill", href: "/purchase/new", icon: "cart" }, { label: "Purchase order", href: "/purchase/order-new", icon: "cart" },
    { label: "Pay vendor", href: "/payment?kind=payment", icon: "wallet" }, { label: "Add expense", href: "/expense/new", icon: "tag" },
  ] },
  { title: "Add", items: [
    { label: "Add party", href: "/party/new", icon: "users" }, { label: "Add product", href: "/product/new", icon: "box" },
    { label: "Add employee", href: "/staff/new", icon: "staff" }, { label: "Print labels", href: "/labels", icon: "barcode" },
  ] },
  { title: "Make", items: [
    { label: "Production plan", href: "/production", icon: "factory" }, { label: "Job work", href: "/jobwork", icon: "layers" }, { label: "Delivery challan", href: "/challans/new", icon: "truck" },
  ] },
];

/** Filter the More menu by what was typed (matches group or item names, case-insensitive). Empty query returns everything. */
export function filterMenu(q: string, menu: MenuGroup[] = MENU): MenuGroup[] {
  const w = q.trim().toLowerCase();
  if (!w) return menu;
  return menu.flatMap((g) => {
    const items = g.label.toLowerCase().includes(w) ? g.items : g.items.filter((i) => i.label.toLowerCase().includes(w) || (i.hint ?? "").toLowerCase().includes(w));
    return items.length ? [{ ...g, items }] : [];
  });
}

export type TabId = "home" | "sell" | "stock" | "parties" | "more";
/** Which bottom-bar tab a screen belongs to, from its path: so the bar is the same on every screen. */
export function tabFor(path: string): TabId | null {
  const p = path.split("?")[0] ?? "";
  if (/^\/(login|otp|forgot)(\/|$)|^\/$/.test(p) || p === "/index") return null;
  if (p === "/home" || p.startsWith("/notifications") || p.startsWith("/search")) return "home";
  if (/^\/(invoices|invoice|quick-sale|challans|credit-notes|pos)(\/|$)/.test(p)) return "sell";
  if (/^\/(catalog|stock|product|labels|scan|transfers|stock-count|bundles|categories)(\/|$)/.test(p)) return "stock";
  if (/^\/(parties|party)(\/|$)/.test(p)) return "parties";
  return "more";
}
