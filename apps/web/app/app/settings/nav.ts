import type { IconName } from "../../components/icons";

export interface SetItem { /** The URL part under /app/settings. */ k: string; label: string; icon: IconName; need: "settings" | "masters" | "team" | "hr" }
export const itemHref = (i: SetItem) => `/app/settings/${i.k}`;
/** The Settings pages. Only what has no place of its own: anything the main menu, the bell or the account menu opens is not listed again here. */
export const SET_GROUPS: { title: string; items: SetItem[] }[] = [
  { title: "Business", items: [
    { k: "company", label: "Company details", icon: "users", need: "settings" }, { k: "branding", label: "Logo and print look", icon: "image", need: "settings" },
    { k: "numbering", label: "Numbering", icon: "tag", need: "settings" }, { k: "taxes", label: "Taxes and GST rates", icon: "gst", need: "masters" }, { k: "terms", label: "Payment terms", icon: "clock", need: "masters" }] },
  { title: "Stock", items: [{ k: "godowns", label: "Godowns and shops", icon: "box", need: "masters" }, { k: "units", label: "Units", icon: "layers", need: "masters" }] },
  { title: "People", items: [{ k: "users", label: "Users", icon: "user", need: "team" }, { k: "roles", label: "Roles and access", icon: "shield", need: "settings" }, { k: "work-places", label: "Work locations", icon: "pin", need: "hr" }, { k: "activity", label: "Activity log", icon: "clock", need: "settings" }] },
  { title: "App", items: [{ k: "modules", label: "Menu parts", icon: "grid", need: "settings" }, { k: "whatsapp", label: "WhatsApp number", icon: "chat", need: "settings" }, { k: "import", label: "Import and backup", icon: "upload", need: "settings" }] },
];
/** Old settings addresses of pages that live in the main menu, the account menu or the bell: they still open the right page. */
export const MOVED: Record<string, string> = { attributes: "/app/categories", "barcode-labels": "/app/barcode-labels", "cash-bank": "/app/cash-bank", einvoice: "/app/e-invoice", security: "/app/profile", notifications: "/app/notifications" };
