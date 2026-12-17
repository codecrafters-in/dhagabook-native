import { z } from "zod";

/** Quantities hold up to 3 decimals (12.5 m, 0.4 m); stored as numeric(14,3). */
export const roundQty = (n: number): number => Math.round((n + Number.EPSILON) * 1000) / 1000;

/** A quantity with up to 3 decimals, rounded exactly (never to a whole number). */
export const qtyNum = (min: number, max = 1_000_000) =>
  z.number({ message: "Enter a number" }).min(min, min > 0 ? "Quantity must be more than zero" : "Cannot be below zero").max(max, "That is too large").transform(roundQty);

/** Shows a quantity without trailing zeros: 12.5, 90, 0.4 (never 12.500 or 90.0). */
export const fmtQty = (n: number | null | undefined): string => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "0";
  const s = roundQty(n).toFixed(3).replace(/\.?0+$/, "");
  return s === "-0" ? "0" : s;
};
