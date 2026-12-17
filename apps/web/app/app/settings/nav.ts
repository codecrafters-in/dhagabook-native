import type { IconName } from "../../components/icons";

/** `href` marks a link to a page that lives outside /app/settings; otherwise `k` is the URL part under /app/settings. */
export interface SetItem { k: string; label: string; desc: string; icon: IconName; need?: "settings" | "masters" | "team"; href?: string }
export const itemHref = (i: SetItem) => i.href ?? `/app/settings/${i.k}`;
/** The Settings groups and pages. Pages that already exist elsewhere in the app are linked, not copied. */
export const SET_GROUPS: { title: string; tone: "green" | "blue" | "purple" | "orange" | "teal" | "grey"; items: SetItem[] }[] = [
  { title: "Business", tone: "green", items: [
    { k: "company", desc: "Name, GSTIN, address", label: "Company details", icon: "users", need: "settings" }, { k: "branding", desc: "Logo and how bills look", label: "Logo and print look", icon: "image", need: "settings" },
    { k: "numbering", desc: "Invoice and bill numbers", label: "Numbering", icon: "tag", need: "settings" }, { k: "taxes", desc: "GST rates and HSN", label: "Taxes and GST rates", icon: "gst", need: "masters" },
    { k: "terms", desc: "Due days and discounts", label: "Payment terms", icon: "clock", need: "masters" },
    { k: "modules", desc: "Production, staff, leads, e-invoice", label: "Menu parts", icon: "grid", need: "settings" }] },
  { title: "Stock and products", tone: "blue", items: [
    { k: "godowns", desc: "Where your stock sits", label: "Godowns and shops", icon: "box", need: "masters" }, { k: "attributes", desc: "Sizes, colours, categories", label: "Categories and options", icon: "layers", need: "masters" },
    { k: "units", desc: "Metre, piece, kg", label: "Units", icon: "grid", need: "masters" }, { k: "barcode-labels", desc: "Print labels for stock", label: "Barcode and QR labels", icon: "barcode", href: "/app/barcode-labels" }] },
  { title: "Money", tone: "orange", items: [
    { k: "cash-bank", desc: "Where money comes in and goes out", label: "Bank and cash accounts", icon: "wallet", href: "/app/cash-bank" }, { k: "einvoice", desc: "How e-invoice and e-way bill work", label: "e-Invoice and e-way", icon: "gst", need: "settings" }] },
  { title: "People and access", tone: "purple", items: [{ k: "users", desc: "Invite and manage your team", label: "Users", icon: "user", need: "team" }, { k: "activity", desc: "Who changed what, and when", label: "Activity log", icon: "clock", need: "settings" }, { k: "roles", desc: "Who can see and do what", label: "Roles and access", icon: "shield", need: "settings" }] },
  { title: "Connections", tone: "teal", items: [
    { k: "whatsapp", desc: "Connect and send from your number", label: "WhatsApp number", icon: "chat", need: "settings" }] },
  { title: "Account", tone: "grey", items: [
    { k: "security", desc: "Your name, mobile and signed-in devices", label: "My account", icon: "lock", href: "/app/profile" }, { k: "notifications", desc: "What you get alerted about", label: "Notifications", icon: "bell", href: "/app/notifications" },
    { k: "import", desc: "Bring data in, take a copy out", label: "Import and backup", icon: "upload", need: "settings" }] },
];
