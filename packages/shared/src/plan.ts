import { z } from "zod";

/** The rules for free and paid use, from the server's settings. `paidFrom` null: free for everyone. */
export interface PlanRules { paidFrom: string | null; freeDays: number; graceDays: number; noticeDays: number }
/** ok: nothing to say. ending: the last day is near. grace: it has passed and everything still works. locked: see, print and share only. */
export type PlanStage = "ok" | "ending" | "grace" | "locked";
export interface PlanState { stage: PlanStage; /** The last day that is free or paid for; null while the app is free for everyone. */ lastDay: string | null; /** Full days until `lastDay` (minus once it has passed). */ daysLeft: number | null; /** The last day comes from the free time, not from a payment. */ free: boolean; /** In `grace`: the last day new entries can be made. */ graceEnds?: string; /** Where the owner pays (website only: the phone app must not link to it). */ url?: string }

const DAY = 86_400_000;
const num = (d: string) => Date.parse(`${d}T00:00:00Z`);
export const planAddDays = (d: string, n: number): string => new Date(num(d) + n * DAY).toISOString().slice(0, 10);
/** The same day of a later month, or that month's last day (31 Jan + 1 month = 28 Feb). */
export function planAddMonths(d: string, n: number): string {
  const [y, m, day] = d.split("-").map(Number) as [number, number, number], last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(day, last))).toISOString().slice(0, 10);
}
const later = (...d: (string | null)[]): string | null => d.filter((x): x is string => !!x).sort().at(-1) ?? null;

/** The last day a company can use everything: the latest of the free period for all, its own first days, and what it has paid. */
export function planLastDay(r: PlanRules, c: { createdOn: string; paidUntil: string | null }): string | null {
  return r.paidFrom ? later(planAddDays(r.paidFrom, -1), planAddDays(c.createdOn, r.freeDays - 1), c.paidUntil) : null;
}
export function planState(r: PlanRules, c: { createdOn: string; paidUntil: string | null }, today: string): PlanState {
  const lastDay = planLastDay(r, c);
  if (!lastDay) return { stage: "ok", lastDay: null, daysLeft: null, free: true };
  const free = lastDay !== c.paidUntil, daysLeft = Math.round((num(lastDay) - num(today)) / DAY);
  if (daysLeft >= 0) return { stage: daysLeft <= r.noticeDays ? "ending" : "ok", lastDay, daysLeft, free };
  return daysLeft >= -r.graceDays ? { stage: "grace", lastDay, daysLeft, free, graceEnds: planAddDays(lastDay, r.graceDays) } : { stage: "locked", lastDay, daysLeft, free };
}
/** What a payment buys: counted from the last day the company already has, so paying early loses nothing. */
export function planExtend(r: PlanRules, c: { createdOn: string; paidUntil: string | null }, today: string, months: number): string {
  return planAddMonths(later(planAddDays(today, -1), planLastDay(r, c), c.paidUntil)!, months);
}

const shown = (d: string) => new Date(num(d)).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
/** What to tell people. The owner hears about an end that is near; everyone hears about one that stops their work. */
export function planLines(t: { role: string; plan?: PlanState }): { title: string; text: string; bad: boolean } | null {
  const p = t.plan;
  if (!p?.lastDay || p.stage === "ok" || (p.stage !== "locked" && t.role !== "owner")) return null;
  const what = p.free ? "Your free time" : "Your plan";
  if (p.stage === "ending") return { title: `${what} ends on ${shown(p.lastDay)}`, text: "After that nothing new can be saved. Everything you have stays.", bad: false };
  if (p.stage === "grace") return { title: `${what} ended on ${shown(p.lastDay)}`, text: `You can keep working until ${shown(p.graceEnds ?? p.lastDay)}.`, bad: false };
  return { title: t.role === "owner" ? `${what} has ended` : "This company's plan has ended", text: "You can still see, print and share everything, but nothing new can be saved.", bad: true };
}

/** The message on a refused save. No word on where to pay: the phone app shows it too, and Google Play does not allow sending people to another payment page. */
export const PLAN_ENDED = "This company's plan has ended, so nothing new can be saved. You can still see, print and share everything.";

/** Platform admin: add months for a payment, or set the date by hand (null takes it off). */
export const PlanChangeSchema = z.union([
  z.object({ months: z.number().int().min(1).max(36), note: z.string().trim().max(200).default("") }).strict(),
  z.object({ until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a date").refine((d) => !Number.isNaN(num(d)) && planAddDays(d, 0) === d, "Choose a date").nullable(), note: z.string().trim().max(200).default("") }).strict(),
]);
export type PlanChange = z.infer<typeof PlanChangeSchema>;
export interface AdminCompany { id: string; name: string; createdOn: string; paidUntil: string | null; people: number; owner: { name: string; email: string; phone: string }; plan: PlanState; last: { at: string; note: string } | null }
export interface AdminCompanies { rules: PlanRules; found: number; rows: AdminCompany[] }
