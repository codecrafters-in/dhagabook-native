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


/** Download rows as a CSV file the browser can hand to Excel. Cells that start with = + - @ are prefixed so a spreadsheet never runs them as formulas. */
export function downloadCsv(name: string, rows: (string | number)[][]) {
  const cell = (v: string | number) => { const t = String(v); const safe = /^[=+\-@]/.test(t) && typeof v === "string" ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };
  const url = URL.createObjectURL(new Blob(["\uFEFF" + rows.map((r) => r.map(cell).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click(); URL.revokeObjectURL(url);
}
