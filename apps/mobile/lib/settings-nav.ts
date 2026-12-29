import type { Module } from "@dhagabook/shared";
import type { IconName } from "./icons";

export interface SetItem { id: string; label: string; sub: string; icon: IconName; need: Module }
/** Every settings page, in the same groups as the web app. */
export const SET_GROUPS = [
  { title: "Business", items: [
    { id: "company", label: "Company details", sub: "Name, GSTIN, address and bank on your bills", icon: "store", need: "settings" },
    { id: "branding", label: "Logo and print look", sub: "Logo, paper size and footer note", icon: "image", need: "settings" },
    { id: "numbering", label: "Numbering", sub: "How bill and challan numbers look", icon: "tag", need: "settings" },
    { id: "taxes", label: "Taxes and GST rates", sub: "Rates applied on products", icon: "gst", need: "masters" },
    { id: "terms", label: "Payment terms", sub: "When customers and suppliers should pay", icon: "clock", need: "masters" },
  ] },
  { title: "Stock", items: [
    { id: "godowns", label: "Godowns and shops", sub: "Places where you keep stock", icon: "box", need: "masters" },
    { id: "units", label: "Units", sub: "How you count and sell", icon: "layers", need: "masters" },
  ] },
  { title: "People", items: [
    { id: "users", label: "Team", sub: "People who can sign in", icon: "users", need: "team" },
    { id: "roles", label: "Roles and access", sub: "What each role can do", icon: "shield", need: "settings" },
    { id: "places", label: "Work locations", sub: "Where each role can punch in", icon: "pin", need: "hr" },
    { id: "activity", label: "Activity log", sub: "Who changed what, and when", icon: "eye", need: "settings" },
  ] },
  { title: "App", items: [
    { id: "modules", label: "Menu parts", sub: "Show only what your business uses", icon: "grid", need: "settings" },
    { id: "whatsapp", label: "WhatsApp number", sub: "The number your bills are sent from", icon: "chat", need: "settings" },
    { id: "backup", label: "Import and backup", sub: "A copy of your records, or bring old data in", icon: "download", need: "settings" },
  ] },
] as const satisfies { title: string; items: SetItem[] }[];
export type SectionId = (typeof SET_GROUPS)[number]["items"][number]["id"];
/** The settings pages this person's role may open. */
export const settingsFor = (can: (m: Module, a: "view") => boolean): { title: string; items: SetItem[] }[] =>
  SET_GROUPS.map((g) => ({ title: g.title, items: (g.items as readonly SetItem[]).filter((i) => can(i.need, "view")) })).filter((g) => g.items.length > 0);
