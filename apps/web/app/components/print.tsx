"use client";
import { useEffect } from "react";

/**
 * One place that prepares a screen for the printer.
 * A list prints as a clean table: no filters, tabs, tiles, tick boxes or row menus; every loaded row, not only the visible page;
 * and only the ticked rows when some are ticked (the same rule Export follows).
 */
type Fn = () => void;
const before: Fn[] = [], after: Fn[] = [];
let wired = false;

function wire() {
  if (wired || typeof window === "undefined") return;
  wired = true;
  window.addEventListener("beforeprint", () => { before.forEach((f) => f()); prepare(); });
  window.addEventListener("afterprint", () => { restore(); after.forEach((f) => f()); });
}

/** Run `on` just before the print sheet opens and `off` after it closes. `on` may flush React state synchronously. */
export function onPrint(on: Fn, off: Fn): () => void {
  wire(); before.push(on); after.push(off);
  return () => { before.splice(before.indexOf(on), 1); after.splice(after.indexOf(off), 1); };
}

const NP = "data-np";
function prepare() {
  document.querySelectorAll<HTMLTableElement>("table.tb").forEach((t) => {
    // A column with no heading text is the tick box or the row menu: leave it off the paper.
    const heads = [...t.querySelectorAll<HTMLElement>("thead th")];
    const skip = heads.map((th, i) => (th.textContent ?? "").trim() === "" ? i : -1).filter((i) => i >= 0);
    heads.forEach((th, i) => { if (skip.includes(i)) th.setAttribute(NP, ""); });
    const rows = [...t.querySelectorAll<HTMLTableRowElement>("tbody tr")];
    const anyTicked = rows.some((r) => r.querySelector<HTMLInputElement>("input[type=checkbox]:checked"));
    rows.forEach((r) => {
      if (anyTicked && !r.querySelector("input[type=checkbox]:checked")) { r.setAttribute(NP, ""); return; }
      [...r.children].forEach((c, i) => { if (skip.includes(i) && (c as HTMLTableCellElement).colSpan <= 1) c.setAttribute(NP, ""); });
    });
  });
  // The line above the table: what is being shown (read before the controls are hidden).
  const free = (e: Element) => !e.closest("table.tb, .sl-inv, .print-root, .print-meta");
  const what = document.querySelector<HTMLElement>(".pm-what"), when = document.querySelector<HTMLElement>(".pm-when");
  if (what) {
    const parts: (string | undefined)[] = [document.querySelector(".tabsbar [aria-selected=true]")?.textContent?.trim()];
    document.querySelectorAll<HTMLElement>("main button[aria-haspopup]").forEach((b) => { if (free(b)) if (!/export|download|print|share|more|compare/i.test(b.textContent ?? "")) parts.push(b.textContent?.trim()); });
    document.querySelectorAll<HTMLSelectElement>("main select").forEach((x) => { if (free(x) && !x.closest(".pg-size")) parts.push(x.selectedOptions[0]?.text.trim()); });
    document.querySelectorAll<HTMLInputElement>("main input").forEach((i) => {
      if (!free(i) || !i.value) return;
      if (i.type === "date" || i.type === "month") parts.push(new Date(i.value).toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" }));
      else if (["text", "search", ""].includes(i.type)) parts.push(`Search: ${i.value}`);
    });
    const ticked = document.querySelectorAll("table.tb tbody input[type=checkbox]:checked").length;
    if (ticked) parts.push(`${ticked} selected`);
    const n = ticked || document.querySelectorAll("table.tb:not(.sl-inv *) tbody tr:not([data-np])").length;
    what.textContent = [...new Set(parts.filter((x): x is string => !!x && !/^all\b/i.test(x)))].concat(n ? [`${n} ${n === 1 ? "row" : "rows"}`] : []).join("  ·  ");
  }
  if (when) when.textContent = `Printed ${new Date().toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
  // Controls stay on screen only: buttons, filters, search boxes.
  document.querySelectorAll("main :is(button, select, textarea, input:not([type=checkbox]), .btn, [role=tab])").forEach((e) => {
    if (!free(e)) return;
    e.setAttribute(NP, "");
    // A box left with nothing in it (a bordered filter field, a toolbar) goes too.
    for (let w = e.parentElement; w && w.id !== "main" && w.tagName !== "MAIN" && bare(w); w = w.parentElement) w.setAttribute(NP, "");
  });
}
/** True when an element holds no visible text, table or picture once the hidden controls are ignored. */
function bare(el: Element): boolean {
  if (el.hasAttribute(NP)) return true;
  if (el.matches("table, img, h1, h2, h3, canvas")) return false;
  for (const n of el.childNodes) {
    if (n.nodeType === 3 && (n.textContent ?? "").trim()) return false;
    if (n.nodeType === 1 && !bare(n as Element)) return false;
  }
  return true;
}
function restore() { document.querySelectorAll(`[${NP}]`).forEach((e) => e.removeAttribute(NP)); }

/** Printed at the top of every page that prints; hidden on screen. */
export function PrintMeta({ team }: { team: string }) {
  useEffect(() => { wire(); }, []);
  return <div className="print-meta" aria-hidden="true"><b>{team}</b><span className="pm-what" /><span className="pm-when" /></div>;
}
