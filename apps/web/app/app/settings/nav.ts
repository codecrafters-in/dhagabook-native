import type { IconName } from "../../components/icons";

export interface SetItem { k: string; label: string; icon: IconName; need?: "settings" | "masters" | "team" }
/** The Settings groups and pages, in the design's order. `k` is the URL part under /app/settings. */
export const SET_GROUPS: { title: string; cols: number; items: SetItem[] }[] = [
  { title: "Business", cols: 4, items: [
    { k: "company", label: "Company details", icon: "users", need: "settings" }, { k: "branding", label: "Logo and print look", icon: "image", need: "settings" },
    { k: "numbering", label: "Numbering", icon: "tag", need: "settings" }, { k: "godowns", label: "Godowns and shops", icon: "box", need: "masters" }] },
  { title: "Products", cols: 4, items: [
    { k: "attributes", label: "Categories and options", icon: "layers", need: "masters" }, { k: "units", label: "Units", icon: "grid", need: "masters" },
    { k: "taxes", label: "Taxes and GST rates", icon: "gst", need: "masters" }, { k: "terms", label: "Payment terms", icon: "clock", need: "masters" }] },
  { title: "People", cols: 2, items: [{ k: "users", label: "Users", icon: "user", need: "team" }, { k: "roles", label: "Roles and access", icon: "shield", need: "settings" }] },
  { title: "Connections", cols: 3, items: [
    { k: "einvoice", label: "e-Invoice and e-way", icon: "gst", need: "settings" }, { k: "whatsapp", label: "WhatsApp number", icon: "chat", need: "settings" }, { k: "printers", label: "Printers", icon: "print", need: "settings" }] },
  { title: "App", cols: 3, items: [
    { k: "language", label: "Language", icon: "globe", need: "settings" }, { k: "import", label: "Import and backup", icon: "upload", need: "settings" }, { k: "billing", label: "Plan and billing", icon: "star", need: "settings" }] },
];
