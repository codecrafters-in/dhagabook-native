import type { BomRow, ChallanDoc, JobWorkRow, PlanRow } from "@dhagabook/shared";
import { shortDate } from "./format";

export const PLAN_LABEL = { planned: "Planned", in_progress: "In progress", done: "Done", cancelled: "Cancelled" } as const;
export const PLAN_TONE = { planned: "muted", in_progress: "warn", done: "good", cancelled: "muted" } as const;
export const JOB_LABEL = { with_party: "With party", part: "Part received", received: "Received", cancelled: "Cancelled" } as const;
export const JOB_TONE = { with_party: "warn", part: "warn", received: "good", cancelled: "muted" } as const;
export const WORK_TYPES = ["Dyeing", "Block print", "Screen print", "Embroidery", "Washing", "Stitching"];

export type PlanTab = "open" | "done" | "all";
export function filterPlans(rows: PlanRow[], tab: PlanTab, q: string): PlanRow[] {
  const w = q.trim().toLowerCase();
  return rows.filter((r) => (tab === "all" || (tab === "open" ? r.status === "planned" || r.status === "in_progress" : r.status === "done")) && (!w || `${r.number} ${r.item}`.toLowerCase().includes(w)));
}

export type BomTab = "active" | "inactive" | "all";
export function filterBoms(rows: BomRow[], tab: BomTab, q: string): BomRow[] {
  const w = q.trim().toLowerCase();
  return rows.filter((r) => (tab === "all" || (tab === "active") === r.active) && (!w || r.name.toLowerCase().includes(w)));
}

export type JobTab = "with" | "late" | "received" | "all";
export const isLate = (r: JobWorkRow, today: string): boolean => !!r.dueDate && r.dueDate < today && (r.status === "with_party" || r.status === "part");
export function filterJobs(rows: JobWorkRow[], tab: JobTab, q: string, today: string, party = "", work = ""): JobWorkRow[] {
  const w = q.trim().toLowerCase();
  return rows.filter((r) => (tab === "all" || (tab === "late" ? isLate(r, today) : tab === "with" ? r.status === "with_party" || r.status === "part" : r.status === "received"))
    && (!party || r.party === party) && (!work || r.workType === work) && (!w || `${r.number} ${r.party}`.toLowerCase().includes(w)));
}

/** Next plan status buttons, as web's row menu: Start, Mark done, Reopen. */
export function planMoves(status: PlanRow["status"]): { label: string; to: PlanRow["status"] }[] {
  if (status === "planned") return [{ label: "Start", to: "in_progress" }, { label: "Mark done", to: "done" }];
  if (status === "in_progress") return [{ label: "Mark done", to: "done" }];
  if (status === "done") return [{ label: "Reopen", to: "in_progress" }];
  return [];
}

/** What we owe the job worker for a lot: charge + GST - TDS (same sum as web). */
export const jobOwed = (charge: number, gstPct: number, tdsPct: number): number => Math.round(charge * (1 + gstPct / 100 - tdsPct / 100) * 100) / 100;

/** Number from a text box; empty or bad text is 0. */
export const num = (s: string): number => { const n = Number(s.replace(/,/g, "")); return Number.isFinite(n) ? n : 0; };

export interface BomLineForm { component: string; qty: string; unit: string; rate: string; variantId: string; label: string }
export const blankLine = (): BomLineForm => ({ component: "", qty: "", unit: "m", rate: "", variantId: "", label: "" });
/** The payload web sends for a bill of materials: empty components are dropped, rate defaults to 0. */
export function bomPayload(f: { name: string; outputQty: string; unit: string; note: string }, lines: BomLineForm[], outputVariantId: string) {
  return { name: f.name.trim(), outputQty: num(f.outputQty), unit: f.unit, note: f.note,
    lines: lines.filter((l) => l.component.trim()).map((l) => ({ component: l.component.trim(), qty: num(l.qty), unit: l.unit, rate: num(l.rate), variantId: l.variantId || null })),
    outputVariantId: outputVariantId || null };
}

/** Challan lines: quantity left to send is what is on the document less what is already dispatched; zero lines are left out. */
export function challanLines(lines: { id: string; variantId: string; qty: number; dispatchedQty?: number }[], qty: Record<string, string>, pcs: Record<string, string>) {
  return lines.map((l) => ({ variantId: l.variantId, qty: num(qty[l.id] ?? String(Math.max(0, l.qty - (l.dispatchedQty ?? 0)))), pieces: pcs[l.id] ?? "" })).filter((l) => l.qty > 0);
}

/** Plain text of the challan for sharing (web prints the page; a phone shares text). */
export function challanText(c: ChallanDoc): string {
  return [`Delivery challan ${c.number}`, `Date: ${shortDate(c.date, true)}`, `To: ${c.partyName}${c.partyDelivery || c.partyAddress ? `, ${c.partyDelivery || c.partyAddress}` : ""}`, c.partyGstin ? `GSTIN: ${c.partyGstin}` : "", `Reason: ${c.reason}`, "",
    ...c.lines.map((l) => `${l.label}: ${l.qty} ${l.unit}${l.pieces ? ` (thaan ${l.pieces})` : ""}`), "", `Transporter: ${c.transporterName ?? "-"}  LR: ${c.lrNo || "-"}  Vehicle: ${c.vehicleNo || "-"}`].filter((x, i, a) => x !== "" || a[i - 1] !== "").join("\n");
}

