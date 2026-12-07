"use client";
import { useEffect, useState } from "react";
import type { NumberingSeries } from "@dhagabook/shared";
import { ApiError, settings } from "../../../lib/api";
import { ErrorText, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

export function NumberingEditor() {
  const s = useSession();
  const [list, setList] = useState<NumberingSeries[] | null>(null);
  const [error, setError] = useState<string>();
  const canEdit = s.can("settings", "edit");
  useEffect(() => { void settings.numbering(s.team.id).then(setList); }, [s.team.id]);
  const patch = async (id: string, body: { pattern?: string; resetFy?: boolean }) => {
    setError(undefined);
    try { const n = await settings.patchNumbering(s.team.id, id, body); setList((l) => l!.map((x) => (x.id === id ? n : x))); }
    catch (e) { setError(e instanceof ApiError ? e.message : "Could not save."); setList(await settings.numbering(s.team.id)); }
  };
  return (
    <section className="card">
      <p className="muted" style={{ marginTop: 0 }}>Use {"{FY}"} for the financial year (e.g. 26-27) and {"{####}"} for the running number. Numbers never repeat and are never reused.</p>
      <ErrorText>{error}</ErrorText>
      {!list ? <Skeleton h={120} /> : (
        <ul className="list">
          {list.map((n) => (
            <li key={n.id} className="row">
              <span><b style={{ textTransform: "capitalize" }}>{n.docType}</b> <span className="badge">{n.book.toUpperCase()}</span></span>
              <span className="inline">
                <input aria-label={`Pattern for ${n.docType} ${n.book}`} defaultValue={n.pattern} disabled={!canEdit} onBlur={(e) => { if (e.target.value !== n.pattern) void patch(n.id, { pattern: e.target.value }); }} />
                <label className="chk"><input type="checkbox" checked={n.resetFy} disabled={!canEdit} onChange={(e) => void patch(n.id, { resetFy: e.target.checked })} />Reset each year</label>
                <span className="muted">Next: <code>{n.preview}</code></span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
