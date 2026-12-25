/** A cell of a table that is sent as a file. */
export type Cell = string | number | null | undefined;
export const toCsv = (rows: Cell[][]): string => rows.map((r) => r.map((c) => {
  const v = c == null ? "" : typeof c === "string" && /^[=+\-@\t\r]/.test(c) ? `'${c}` : String(c);
  return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}).join(",")).join("\r\n");

/** Small CSV reader: quoted fields, commas and newlines inside quotes, "" as an escaped quote. */
export function parseCsv(text: string): string[][] {
  // Excel's "CSV UTF-8" starts the file with an invisible mark, and in some regions it separates columns with ; or a tab instead of a comma.
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const first = text.split(/\r?\n/, 1)[0] ?? "";
  const count = (d: string) => first.split(d).length - 1;
  const sep = count(",") >= count(";") && count(",") >= count("\t") ? "," : count(";") >= count("\t") ? ";" : "\t";
  const rows: string[][] = []; let row: string[] = [], cur = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
