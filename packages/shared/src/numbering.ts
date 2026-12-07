/** Financial year label such as "26-27" for a date, given the month the year starts (April = 4 in India). */
export function financialYear(date: Date, startMonth = 4): string {
  const y = date.getUTCFullYear();
  const start = date.getUTCMonth() + 1 >= startMonth ? y : y - 1;
  const end = startMonth === 1 ? start : start + 1;
  return `${String(start % 100).padStart(2, "0")}-${String(end % 100).padStart(2, "0")}`;
}

/** "FT/{FY}/{####}" + FY "26-27" + 7 -> "FT/26-27/0007". The number of # signs is the minimum width. */
export function formatNumber(pattern: string, counter: number, fy: string): string {
  return pattern
    .replace(/\{FY\}/g, fy)
    .replace(/\{(#{3,8})\}/, (_m, h: string) => String(counter).padStart(h.length, "0"));
}
