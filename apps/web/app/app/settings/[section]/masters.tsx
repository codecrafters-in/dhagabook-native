"use client";
import { useCallback, useEffect, useState } from "react";
import type { MasterItem, MasterKind } from "@dhagabook/shared";
import { ApiError, settings } from "../../../lib/api";
import { useI18n } from "../../../lib/i18n";
import { Button, ErrorText, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

/** Extra fields per kind: what the owner can set besides the name. */
const EXTRA: Record<MasterKind, { key: string; label: string; type: "text" | "number" | "color" | "select"; options?: string[]; init: unknown }[]> = {
  sizes: [], categories: [],
  colours: [{ key: "hex", label: "Colour", type: "color", init: "#888888" }],
  units: [{ key: "code", label: "Code", type: "text", init: "" }],
  godowns: [{ key: "kind", label: "Type", type: "select", options: ["godown", "shop"], init: "godown" }],
  taxes: [{ key: "rate", label: "Rate %", type: "number", init: 0 }],
  terms: [{ key: "days", label: "Days", type: "number", init: 0 }],
};

export function MastersEditor({ kind }: { kind: MasterKind }) {
  const s = useSession();
  const { t } = useI18n();
  const [items, setItems] = useState<MasterItem[] | null>(null);
  const [archived, setArchived] = useState(false);
  const [name, setName] = useState("");
  const [extra, setExtra] = useState<Record<string, unknown>>(() => Object.fromEntries(EXTRA[kind].map((f) => [f.key, f.init])));
  const [error, setError] = useState<string>();
  const canEdit = s.can("masters", "edit"), canCreate = s.can("masters", "create"), canDelete = s.can("masters", "delete");

  const load = useCallback(async () => {
    const all = await settings.masters(s.team.id, kind, true);
    setItems(archived ? all : all.filter((i) => !i.archived));
  }, [s.team.id, kind, archived]);
  useEffect(() => { void load(); }, [load]);

  const run = async (fn: () => Promise<unknown>) => {
    setError(undefined);
    try { await fn(); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server."); }
  };

  const move = (i: number, d: -1 | 1) => {
    const a = items![i]!, b = items![i + d];
    if (!b) return;
    void run(async () => { await settings.updateMaster(s.team.id, kind, a.id, { sort: b.sort }); await settings.updateMaster(s.team.id, kind, b.id, { sort: a.sort === b.sort ? a.sort + d : a.sort }); });
  };

  return (
    <section className="card">
      {canCreate && (
        <form className="inline" style={{ marginBottom: 12 }} onSubmit={(e) => { e.preventDefault(); void run(async () => { await settings.addMaster(s.team.id, kind, { name, ...extra }); setName(""); }); }}>
          <input aria-label={t("common.name")} placeholder={t("common.name")} required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
          {EXTRA[kind].map((f) => f.type === "select"
            ? <select key={f.key} aria-label={f.label} value={String(extra[f.key])} onChange={(e) => setExtra({ ...extra, [f.key]: e.target.value })}>{f.options!.map((o) => <option key={o}>{o}</option>)}</select>
            : <input key={f.key} aria-label={f.label} type={f.type} style={f.type === "number" ? { width: 90 } : f.type === "text" ? { width: 90 } : { padding: 0, width: 44 }} value={String(extra[f.key])} onChange={(e) => setExtra({ ...extra, [f.key]: f.type === "number" ? Number(e.target.value) : e.target.value })} />)}
          <Button size="sm" type="submit">{t("common.add")}</Button>
        </form>
      )}
      <ErrorText>{error}</ErrorText>
      <label className="chk" style={{ marginBottom: 8 }}><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />{t("common.showArchived")}</label>
      {!items ? <Skeleton h={120} /> : (
        <ul className="list">
          {items.map((it, i) => (
            <li key={it.id} className={`row${it.archived ? " arch" : ""}`}>
              <span className="who">
                {kind === "colours" && typeof it.hex === "string" && <span className="swatch" style={{ background: it.hex }} aria-hidden="true" />}
                {canEdit ? <input aria-label={`${t("common.name")} ${it.name}`} defaultValue={it.name} style={{ minHeight: 36, padding: "0 8px", font: "inherit", border: "1px solid transparent", borderRadius: 8, background: "transparent" }}
                  onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== it.name) void run(() => settings.updateMaster(s.team.id, kind, it.id, { name: v })); else e.target.value = it.name; }} /> : <b>{it.name}</b>}
                {kind === "taxes" && <span className="muted">{String(it.rate)}%</span>}
                {kind === "terms" && <span className="muted">{String(it.days)} d</span>}
                {kind === "units" && <span className="muted">{String(it.code)}</span>}
                {kind === "godowns" && <span className="badge">{String(it.kind)}</span>}
              </span>
              <span className="inline">
                {canEdit && <>
                  <Button size="sm" variant="ghost" aria-label={`Move ${it.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>↑</Button>
                  <Button size="sm" variant="ghost" aria-label={`Move ${it.name} down`} disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</Button>
                  <Button size="sm" variant="ghost" onClick={() => void run(() => settings.updateMaster(s.team.id, kind, it.id, { archived: !it.archived }))}>{it.archived ? t("common.restore") : t("common.archive")}</Button>
                </>}
                {canDelete && <Button size="sm" variant="danger" aria-label={`Delete ${it.name}`} onClick={() => void run(() => settings.deleteMaster(s.team.id, kind, it.id))}>{t("common.delete")}</Button>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
