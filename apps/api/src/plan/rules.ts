import { planAddDays, planState, type PlanRules, type PlanState } from "@dhagabook/shared";
import { istToday } from "../today";

const days = (v: string | undefined, or: number) => { const n = Number(v); return v?.trim() && Number.isInteger(n) && n >= 0 && n <= 3650 ? n : or; };
const isDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(d)) && planAddDays(d, 0) === d;
let told = "";

/** PAID_FROM (YYYY-MM-DD) is the first day the app is paid. Empty: free for everyone. A date that cannot be read also leaves it free, so a typing mistake never locks anyone out. */
export function planRules(env: NodeJS.ProcessEnv = process.env): PlanRules {
  const from = env.PAID_FROM?.trim() ?? "";
  if (from && !isDay(from) && told !== from) { told = from; console.error(`PAID_FROM is not a date like 2027-07-01: "${from}". The app stays free.`); }
  return { paidFrom: isDay(from) ? from : null, freeDays: days(env.FREE_DAYS, 30), graceDays: days(env.GRACE_DAYS, 7), noticeDays: days(env.NOTICE_DAYS, 15) };
}
/** PLAN_URL: the website page where the owner pays. Shown on the website only. */
const planUrl = (env: NodeJS.ProcessEnv = process.env) => (/^https:\/\//.test(env.PLAN_URL ?? "") ? env.PLAN_URL : undefined);

export interface PlanRow { created_on: string; paid_until: string | null }
/** The columns `planOf` needs, for a query with `teams t`. */
export const PLAN_COLUMNS = "t.created_at::date::text AS created_on, t.paid_until::text AS paid_until";
export function planOf(row: PlanRow): PlanState {
  const p = planState(planRules(), { createdOn: row.created_on, paidUntil: row.paid_until }, istToday()), url = planUrl();
  return p.stage === "ok" || !url ? p : { ...p, url };
}

/** ADMIN_EMAILS: who may open the companies page, separated by commas. Needs a verified email. */
export const isPlatformAdmin = (a: { email: string | null; verified: boolean }, env: NodeJS.ProcessEnv = process.env): boolean =>
  a.verified && !!a.email && (env.ADMIN_EMAILS ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean).includes(a.email.toLowerCase());
