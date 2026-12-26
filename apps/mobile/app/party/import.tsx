import { useState } from "react";
import type { ImportResult } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { parseCsv } from "../../lib/csv";
import { friendlyError } from "../../lib/errors";
import { IMPORT_COLUMNS, importRows, type ImportSheet } from "../../lib/party-import";
import { pickAnyFile } from "../../lib/pick-file";
import { saveCsv } from "../../lib/save-file";
import { Button, Card, Note, Row, Screen, Txt, go, t } from "../../lib/ui";

/** Many parties at once from a CSV file, with their old dues (web: Import parties). */
export default function ImportParties() {
  const [sheet, setSheet] = useState<ImportSheet | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [done, setDone] = useState<ImportResult | null>(null);
  const run = async (fn: () => Promise<void>) => { setBusy(true); setError(""); try { await fn(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); } };
  const choose = () => run(async () => {
    const f = await pickAnyFile(["text/csv", "text/comma-separated-values", "text/plain", "application/vnd.ms-excel"], ".csv");
    if (!f) return;
    setDone(null); setSheet(null);
    if (/\.xlsx?$/i.test(f.name)) throw new Error("This is an Excel file. In Excel choose File, Save As, CSV (Comma delimited), then choose that file.");
    setSheet(importRows(f.name, parseCsv(await f.text())));
  });
  const send = (s: ImportSheet) => run(async () => {
    const all: ImportResult = { created: 0, updated: 0, variants: 0, errors: [] };
    try {
      for (let i = 0; i < s.rows.length; i += 500) { const r = await api.post<ImportResult>(`/parties/import?offset=${i}`, { rows: s.rows.slice(i, i + 500) }); all.created += r.created; all.updated += r.updated; all.variants += r.variants; all.errors.push(...r.errors); }
    } finally { if (all.created || all.updated || all.errors.length) setDone(all); setSheet(null); }
  });
  const n = sheet?.rows.length ?? 0;
  return (
    <Screen title="Import parties" back="/parties">
      <Card title="From a CSV file">
        <Txt size={13} tone={t.muted}>The first row must have the column names. Kind can be customer, supplier, agent or transporter, or several with a space between. Add openingAmount, openingType (receivable or payable) and openingDate to bring old dues too.</Txt>
        <Button kind="ghost" label="Get a template" onPress={() => void run(() => saveCsv("parties-template.csv", [IMPORT_COLUMNS, ["Raj Textiles", "customer", "9876543210", "", "", "Ring Road", "Surat", "395002", 30, 25000, "receivable", "2026-03-31", "gst"]]))} />
        <Button icon="upload" label="Choose CSV file" busy={busy && !sheet} onPress={() => void choose()} />
      </Card>
      {error ? <Note bad>{error}</Note> : null}
      {sheet ? (
        <Card title={sheet.name} sub={`${n} row${n === 1 ? "" : "s"} found. Nothing is saved yet.`}>
          {sheet.rows.slice(0, 5).map((r, i) => <Row key={i} first={i === 0} title={r.name || "(no name)"} sub={[r.kind, r.phone, r.city].filter(Boolean).join(" · ")} right={r.openingAmount} />)}
          {n > 5 ? <Txt size={12} tone={t.muted}>...and {n - 5} more</Txt> : null}
          <Button label={`Import ${n} ${n === 1 ? "party" : "parties"}`} busy={busy} onPress={() => void send(sheet)} />
          <Button kind="ghost" label="Cancel" disabled={busy} onPress={() => setSheet(null)} />
        </Card>
      ) : null}
      {done ? (
        <Card title="Import finished" sub={`${done.created} new, ${done.updated} updated, ${done.variants} opening bills added, ${done.errors.length} skipped.`}>
          {done.errors.slice(0, 50).map((e, i) => <Row key={i} first={i === 0} title={`Row ${e.row + 1}`} sub={e.message} />)}
          <Button kind="ghost" label="See parties" onPress={() => go("/parties")} />
        </Card>
      ) : null}
    </Screen>
  );
}
