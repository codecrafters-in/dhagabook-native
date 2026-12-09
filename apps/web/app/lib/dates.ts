/** Today, and any date, as YYYY-MM-DD in the browser's own time zone. (toISOString gives the UTC day, which is yesterday before 5:30 am in India.) */
export const isoLocal = (d: Date): string => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const todayIso = (): string => isoLocal(new Date());
