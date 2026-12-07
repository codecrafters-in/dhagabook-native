/** Indian digit grouping, e.g. 1234567 -> "12,34,567". */
export function inr(n: number): string {
  return new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 }).format(n);
}
