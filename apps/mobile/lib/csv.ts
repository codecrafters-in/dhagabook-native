/** A cell of a table that is sent as a file. */
export type Cell = string | number | null | undefined;
export const toCsv = (rows: Cell[][]): string => rows.map((r) => r.map((c) => {
  const v = c == null ? "" : typeof c === "string" && /^[=+\-@\t\r]/.test(c) ? `'${c}` : String(c);
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}).join(",")).join("\r\n");
