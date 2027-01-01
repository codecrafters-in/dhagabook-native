import type { BomRow, StepFile, WorkOrderRow } from "@dhagabook/shared";
import { badCount } from "@dhagabook/shared";

/** The steps and materials of a bill of materials or of one production order: the same rules as the web page. */
export interface Line { component: string; qty: string; unit: string; rate: string; variantId: string; label: string; step: string }
export interface Step { name: string; workCenterId: string; minutes: string; employeeId: string; instructions: string; files: StepFile[]; /** Done by an outside party (job work). */ outside: boolean; jobPartyId: string; jobParty: string; jobRate: string }
export const blankLine = (): Line => ({ component: "", qty: "", unit: "m", rate: "", variantId: "", label: "", step: "" });
export const blankStep = (): Step => ({ name: "", workCenterId: "", minutes: "", employeeId: "", instructions: "", files: [], outside: false, jobPartyId: "", jobParty: "", jobRate: "" });
const round = (n: number) => Math.round(n * 1000) / 1000;

/** `times` turns the amounts of one batch into the amounts of an order. */
export const linesOf = (rows: BomRow["lines"], times = 1): Line[] => rows.map((l) => ({ component: l.component, qty: String(round(l.qty * times)), unit: l.unit, rate: String(l.rate ?? ""), variantId: l.variantId ?? "", label: "", step: l.step ? String(l.step) : "" }));
export const stepsOf = (rows: { name: string; workCenterId?: string | null; minutes: number; assignedId?: string | null; instructions?: string; files?: StepFile[]; outside?: boolean; jobPartyId?: string | null; jobParty?: string; jobRate?: number }[], times = 1): Step[] =>
  rows.map((o) => ({ name: o.name, workCenterId: o.workCenterId ?? "", minutes: o.minutes ? String(round(o.minutes * times)) : "", employeeId: o.assignedId ?? "", instructions: o.instructions ?? "", files: o.files ?? [], outside: !!o.outside, jobPartyId: o.jobPartyId ?? "", jobParty: o.jobParty ?? "", jobRate: o.jobRate ? String(o.jobRate) : "" }));
/** The steps a bill of materials gives an order. A product made wholly outside is one step, done by its usual party. */
export const stepsOfBom = (b: BomRow, times = 1): Step[] => stepsOf(b.makeBy === "jobwork" && !b.operations.length ? [{ name: b.workType || "Job work", minutes: 0, outside: true, jobPartyId: b.jobPartyId, jobParty: b.jobParty }] : b.operations, times);
/** The bill to fill in by itself: the only one made here, or the only one there is. */
export const usualBom = (rows: BomRow[]): BomRow | undefined => { const here = rows.filter((b) => b.makeBy !== "jobwork"); return here.length === 1 ? here[0] : rows.length === 1 ? rows[0] : undefined; };
/** How much of an outside step is not sent yet. */
export const leftToSend = (w: Pick<WorkOrderRow, "inQty" | "jobs">): number => Math.max(0, round(w.inQty - (w.jobs ?? []).reduce((n, j) => n + j.sent, 0)));
/** What is wrong with the quantity to send, or "". */
export const sendError = (typed: string, left: number, unit: string): string => { const n = Number(typed); return !(n > 0) ? "Enter how many you send." : n > left ? `Only ${left} ${unit} can be sent.` : badCount(n, left, unit) ?? ""; };

/** What is sent: empty rows are left out, and a material keeps its step when an empty step before it goes. */
export function recipeBody(lines: Line[], steps: Step[]) {
  const kept = steps.map((x, i) => ({ x, i })).filter(({ x }) => x.name.trim());
  const at = (step: string) => { const k = kept.findIndex(({ i }) => i === Number(step) - 1); return k < 0 ? null : k + 1; };
  return {
    lines: lines.filter((l) => l.component.trim()).map((l) => ({ component: l.component.trim(), qty: Number(l.qty), unit: l.unit, rate: Number(l.rate) || 0, variantId: l.variantId || null, step: at(l.step) })),
    operations: kept.map(({ x }) => ({ name: x.name.trim(), workCenterId: x.workCenterId || null, minutes: Number(x.minutes) || 0, employeeId: x.employeeId || null, instructions: x.instructions.trim(), files: x.files, ...(x.outside ? { workCenterId: null, employeeId: null, minutes: 0, outside: true, jobPartyId: x.jobPartyId || null, jobRate: Number(x.jobRate) || 0 } : {}) })),
  };
}
/** The first thing wrong with the materials, in words, or "". */
export const recipeError = (lines: Line[]): string => { const bad = lines.find((l) => l.component.trim() && !(Number(l.qty) > 0)); return bad ? `Enter how much ${bad.component.trim()} is needed.` : ""; };
/** Taking a step out: its materials go back to "at the start", the later ones keep their own step. */
export const dropStep = (lines: Line[], i: number): Line[] => lines.map((l) => (Number(l.step) === i + 1 ? { ...l, step: "" } : Number(l.step) > i + 1 ? { ...l, step: String(Number(l.step) - 1) } : l));
/** Changing "How many" from `was` to `now` changes every amount with it. */
export const scale = (v: string, was: number, now: number): string => (Number(v) > 0 && was > 0 ? String(round((Number(v) * now) / was)) : v);

export const STEP_TONE = { done: "good", in_progress: "warn", ready: "muted", waiting: "muted" } as const;
export const stepLabel = (w: Pick<WorkOrderRow, "status" | "runningSince"> & { planStatus?: string; outside?: boolean }): string =>
  w.planStatus === "done" && w.status !== "done" ? "Not needed" : w.status === "done" ? "Done" : w.outside && w.status !== "waiting" ? (w.status === "ready" ? "To send" : "With party") : w.status === "ready" ? "Ready" : w.status === "waiting" ? "Waiting" : w.runningSince ? "Doing" : "Paused";
const span = (sec: number): string => { const m = Math.floor(sec / 60); return m < 1 ? "under 1 min" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ""}`; };
type Timed = Pick<WorkOrderRow, "status" | "runningSince" | "workedSec" | "minutes">;
export const workedSec = (w: Timed, now: number): number => w.workedSec + (w.runningSince ? Math.max(0, (now - new Date(w.runningSince).getTime()) / 1000) : 0);
/** Time worked on a step, next to the time it should take. */
export const stepTime = (w: Timed, now = Date.now()): string =>
  w.status === "ready" || w.status === "waiting" ? (w.minutes > 0 ? `Should take ${span(w.minutes * 60)}` : "") : `${span(workedSec(w, now))}${w.minutes > 0 ? ` of ${span(w.minutes * 60)}` : ""}`;

/** What is wrong with the number of good pieces typed, or "". 0 is a real answer, an empty box is not. */
export const goodError = (typed: string, came: number, unit: string): string => (!typed.trim() || !(Number(typed) >= 0) ? "Enter how many came out good. Enter 0 if none did." : badCount(Number(typed), came, unit) ?? "");
export const goodHint = (typed: string, came: number, unit: string): string => { const bad = round(came - Number(typed)); return typed.trim() && bad > 0 && bad <= came ? `${bad} ${unit} rejected` : `${came} ${unit} came in`; };
export const ALL_BAD = "All are rejected: the order ends here and nothing goes into stock. The material stays used.";
