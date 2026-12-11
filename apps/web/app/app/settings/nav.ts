import type { IconName } from "../../components/icons";

/** `href` marks a link to a page that lives outside /app/settings; otherwise `k` is the URL part under /app/settings. */
export interface SetItem { k: string; label: string; icon: IconName; need?: "settings" | "masters" | "team"; href?: string }
export const itemHref = (i: SetItem) => i.href ?? `/app/settings/${i.k}`;
/** The Settings groups and pages. Pages that already exist elsewhere in the app are linked, not copied. */
export const SET_GROUPS: { title: string; items: SetItem[] }[] = [
  { title: "Business", items: [
    { k: "company", label: "Company details", icon: "users", need: "settings" }, { k: "branding", label: "Logo and print look", icon: "image", need: "settings" },
    { k: "numbering", label: "Numbering", icon: "tag", need: "settings" }, { k: "taxes", label: "Taxes and GST rates", icon: "gst", need: "masters" },
    { k: "terms", label: "Payment terms", icon: "clock", need: "masters" }, { k: "books", label: "Books (CH)", icon: "layers", need: "settings" }] },
  { title: "Stock and products", items: [
    { k: "godowns", label: "Godowns and shops", icon: "box", need: "masters" }, { k: "attributes", label: "Categories and options", icon: "layers", need: "masters" },
    { k: "units", label: "Units", icon: "grid", need: "masters" }, { k: "barcode-labels", label: "Barcode and QR labels", icon: "barcode", href: "/app/barcode-labels" }] },
  { title: "Money", items: [
    { k: "cash-bank", label: "Bank and cash accounts", icon: "wallet", href: "/app/cash-bank" }, { k: "einvoice", label: "e-Invoice and e-way", icon: "gst", need: "settings" }] },
  { title: "People and access", items: [{ k: "users", label: "Users", icon: "user", need: "team" }, { k: "roles", label: "Roles and access", icon: "shield", need: "settings" }] },
  { title: "Connections", items: [
    { k: "whatsapp", label: "WhatsApp number", icon: "chat", need: "settings" }, { k: "printers", label: "Printers", icon: "print", need: "settings" }] },
  { title: "Account", items: [
    { k: "security", label: "Security and sessions", icon: "lock", href: "/app/security" }, { k: "notifications", label: "Notifications", icon: "bell", href: "/app/notifications" },
    { k: "import", label: "Import and backup", icon: "upload", need: "settings" }, { k: "billing", label: "Plan and billing", icon: "star", need: "settings" }] },
];
