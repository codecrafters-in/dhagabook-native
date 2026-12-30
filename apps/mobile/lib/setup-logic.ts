import { GST_STATES } from "@dhagabook/shared";
import { gstinError } from "./party-logic";

const MIN_PASSWORD = 10;
const isEmail = (e: string) => /^\S+@\S+\.\S+$/.test(e);

export interface AccountForm { name: string; email: string; password: string }
/** What is missing on "Create account", in plain words ("" = fine). */
export function accountProblem(f: AccountForm): string {
  if (!f.name.trim()) return "Enter your name.";
  if (!isEmail(f.email.trim())) return "Enter a full email address, like name@shop.com.";
  if (f.password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} letters or numbers for the password.`;
  return "";
}

export interface BusinessForm { name: string; gstin: string; state: string; city: string; phone: string }
export const blankBusiness: BusinessForm = { name: "", gstin: "", state: "", city: "", phone: "" };
/** The states of India by name, as the company keeps them (97 and 99 are not places a shop can be in). */
export const HOME_STATES = Object.entries(GST_STATES).filter(([c]) => c !== "97" && c !== "99").map(([, n]) => ({ value: n, label: n })).sort((a, b) => a.label.localeCompare(b.label));

/** Typing the GST number also fills the state: its first two digits are the state code. */
export function withGstin(f: BusinessForm, raw: string): BusinessForm {
  const gstin = raw.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 15), state = GST_STATES[gstin.slice(0, 2)];
  return { ...f, gstin, state: gstin.length >= 2 && state ? state : f.state };
}

/** What is missing on "Set up your business" ("" = fine). */
export function businessProblem(f: BusinessForm): string {
  if (f.name.trim().length < 2) return "Enter your business name.";
  if (f.phone.replace(/\D/g, "").length < 10) return "Enter a phone number with 10 digits.";
  const g = gstinError(f.gstin);
  if (g) return `${g}. Leave it empty if you have none.`;
  if (!f.state) return "Choose your state.";
  if (f.gstin && GST_STATES[f.gstin.slice(0, 2)] !== f.state) return "The state does not match the GST number.";
  if (!f.city.trim()) return "Enter your city.";
  return "";
}
export const businessBody = (f: BusinessForm): BusinessForm => ({ name: f.name.trim(), gstin: f.gstin, state: f.state, city: f.city.trim(), phone: f.phone.trim() });
