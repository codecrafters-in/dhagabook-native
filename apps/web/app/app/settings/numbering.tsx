"use client";
import { useEffect, useState } from "react";
import type { NumberingSeries } from "@dhagabook/shared";
import { Card, Chip, PageHead, Tbl } from "../../components/ds";
import { settings } from "../../lib/api";
import { useSession } from "../session";
import { sx } from "./api";
import { errText, Toggle } from "./ui";

const ORDER = ["invoice", "challan", "order", "purchase_order", "credit_note", "receipt"];
const NAMES: Record<string, string> = { invoice: "Invoice", challan: "Challan", order: "Sales order", purchase_order: "Purchase order", credit_note: "Credit note", receipt: "Receipt" };
const prefixOf = (p: string) => p.split("{")[0] ?? "";

function Row({ n, canEdit, onSave }: { n: NumberingSeries; canEdit: boolean; onSave: (id: string, b: { pattern?: string; resetFy?: boolean; next?: number }) => void }) {
  const [prefix, setPrefix] = useState(prefixOf(n.pattern));
  const [next, setNext] = useState(String(n.next).padStart(4, "0"));
  useEffect(() => { setPrefix(prefixOf(n.pattern)); setNext(String(n.next).padStart(4, "0")); }, [n.pattern, n.next]);
  const rest = n.pattern.slice(prefixOf(n.pattern).length);
  return (
    <tr>
      <td><b>{NAMES[n.docType]}</b></td>
      <td><input className="tbl-in" aria-label={`Prefix for ${NAMES[n.docType]}`} value={prefix} disabled={!canEdit} maxLength={12} style={{ width: 110 }}
        onChange={(e) => setPrefix(e.target.value)} onBlur={() => { if (prefix !== prefixOf(n.pattern) && prefix.trim()) onSave(n.id, { pattern: prefix + rest }); else setPrefix(prefixOf(n.pattern)); }} /></td>
      <td><input className="tbl-in" aria-label={`Next number for ${NAMES[n.docType]}`} inputMode="numeric" value={next} disabled={!canEdit} style={{ width: 90 }}
        onChange={(e) => setNext(e.target.value.replace(/\D/g, ""))} onBlur={() => { const x = Number(next); if (x && x !== n.next) onSave(n.id, { next: x }); else setNext(String(n.next).padStart(4, "0")); }} /></td>
      <td>{n.preview}</td>
      <td>{canEdit ? <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}><Toggle on={n.resetFy} label={`Restart each year for ${NAMES[n.docType]}`} onChange={(v) => onSave(n.id, { resetFy: v })} /><Chip tone={n.resetFy ? "green" : "grey"}>{n.resetFy ? "Yes" : "No"}</Chip></span> : <Chip tone={n.resetFy ? "green" : "grey"}>{n.resetFy ? "Yes" : "No"}</Chip>}</td>
    </tr>
  );
}

export function Numbering() {
  const s = useSession();
  const [list, setList] = useState<NumberingSeries[] | null>(null);
  const [error, setError] = useState<string>();
  const canEdit = s.can("settings", "edit");
  const load = () => sx.numbering(s.team.id).then(setList);
  useEffect(() => { void load(); }, [s.team.id]);
  const save = async (id: string, b: { pattern?: string; resetFy?: boolean; next?: number }) => {
    setError(undefined);
    try { await settings.patchNumbering(s.team.id, id, b); } catch (e) { setError(errText(e)); }
    await load();
  };
  const rows = (list ?? []).filter((n) => n.book === "gst" && ORDER.includes(n.docType)).sort((a, b) => ORDER.indexOf(a.docType) - ORDER.indexOf(b.docType));
  return (
    <>
      <PageHead title="Numbering" sub="How invoice, challan and order numbers look" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {error && <p className="set-err" role="alert">{error}</p>}
      <Card>
        {!list ? <p className="muted">Loading…</p> : (
          <Tbl head={[{ label: "Document" }, { label: "Prefix" }, { label: "Next number" }, { label: "Looks like" }, { label: "Restart each year" }]} min={620}>
            {rows.map((n) => <Row key={n.id} n={n} canEdit={canEdit} onSave={(id, b) => void save(id, b)} />)}
          </Tbl>
        )}
        <p className="sub">GST law needs invoice numbers in a running sequence. Gaps are flagged for you.</p>
      </Card>
    </>
  );
}
