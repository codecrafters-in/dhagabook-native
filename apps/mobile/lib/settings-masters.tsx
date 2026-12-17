import { useState } from "react";
import type { MasterItem } from "@dhagabook/shared";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { rupees } from "./format";
import { ConfirmSheet } from "./sheets";
import { masterBody, masterStart, masterSub, MASTERS, type MasterConfig } from "./settings-logic";
import { Select, SheetFrame } from "./ui-forms";
import { Async, Button, Card, Chips, Empty, Field, Note, Row, Txt } from "./ui";

/** Whether a sale may take stock below zero (shown under Units, as on web). */
function NegativeStock() {
  const st = useLoad(() => api.get<{ allowNegative: boolean }>("/stock/settings").catch(() => null));
  const [err, setErr] = useState("");
  if (!st.data) return null;
  const on = st.data.allowNegative;
  async function set(v: boolean) { setErr(""); try { await api.put("/stock/settings", { allowNegative: v }); st.reload(); } catch (x) { setErr(friendlyError(x)); } }
  return (
    <Card title="Selling more than you have">
      <Chips value={on ? "on" : "off"} onChange={(v) => void set(v === "on")} items={[{ value: "off", label: "Stop the bill" }, { value: "on", label: "Let it go through" }]} />
      <Note>{on ? "On: a sale can take stock below zero. Enter the purchase later and the count comes right." : "Off: a sale is stopped with 'Not enough stock'. Add stock first, or turn this on."}</Note>
      {err ? <Note bad>{err}</Note> : null}
    </Card>
  );
}

/** One of the simple settings lists: tax rates, godowns, units, payment terms. Add, edit, delete, same fields as web. */
export function MastersSection({ which }: { which: keyof typeof MASTERS }) {
  const cfg = MASTERS[which];
  const list = useLoad(async () => {
    const [items, usage] = await Promise.all([api.get<MasterItem[]>(`/masters/${cfg.kind}`), which === "units" ? Promise.resolve({} as Record<string, number>) : api.get<Record<string, number>>(`/masters/${cfg.kind}/usage`).catch(() => ({}) as Record<string, number>)]);
    return { items, usage };
  }, [which]);
  const [form, setForm] = useState<{ row?: MasterItem } | null>(null);
  const [del, setDel] = useState<MasterItem | null>(null);
  return (
    <>
      <Txt size={13} tone="#6b7280">{cfg.sub}</Txt>
      <Button label={`Add ${cfg.noun}`} onPress={() => setForm({})} />
      <Async load={list}>{({ items, usage }) => items.length === 0 ? <Empty title={`No ${cfg.noun}s yet`} /> : (
        <Card>{items.map((r, i) => (
          <Row key={r.id} first={i === 0} title={r.name} sub={masterSub(which, r, usage[r.id] ?? 0) + (which === "godowns" && (usage[r.id] ?? 0) > 0 ? ` · stock ${rupees(usage[r.id] ?? 0)}` : "")} right="Edit" onPress={() => setForm({ row: r })} />
        ))}</Card>
      )}</Async>
      {which === "units" ? <NegativeStock /> : null}
      <MasterSheet cfg={cfg} state={form} onClose={() => setForm(null)} onDone={() => { setForm(null); list.reload(); }} onDelete={(r) => { setForm(null); setDel(r); }} />
      <ConfirmSheet visible={!!del} title={`Delete "${del?.name ?? ""}"?`} message="This cannot be undone. A row that is already used cannot be deleted." confirmLabel="Delete" onConfirm={async () => { if (del) await api.del(`/masters/${cfg.kind}/${del.id}`); list.reload(); }} onClose={() => setDel(null)} />
    </>
  );
}

function MasterSheet({ cfg, state, onClose, onDone, onDelete }: { cfg: MasterConfig; state: { row?: MasterItem } | null; onClose: () => void; onDone: () => void; onDelete: (r: MasterItem) => void }) {
  const row = state?.row;
  const [v, setV] = useState<Record<string, string>>({});
  const [seed, setSeed] = useState<string | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const key = state ? `${cfg.kind}:${row?.id ?? "new"}` : null;
  if (key !== seed) { setSeed(key); if (state) setV(masterStart(cfg, row)); setErr(""); }
  async function save() {
    const r = masterBody(cfg, v);
    if ("error" in r) return setErr(r.error);
    setBusy(true); setErr("");
    try { if (row) await api.patch(`/masters/${cfg.kind}/${row.id}`, r.body); else await api.post(`/masters/${cfg.kind}`, r.body); onDone(); } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={!!state} title={row ? `Edit ${cfg.noun}` : `Add ${cfg.noun}`} onClose={onClose}>
      {cfg.fields.map((f) => f.kind === "choice"
        ? <Select key={f.key} label={f.label} value={v[f.key] ?? ""} onChange={(x) => setV({ ...v, [f.key]: x })} options={f.options ?? []} />
        : <Field key={f.key} label={f.label} value={v[f.key] ?? ""} onChangeText={(x) => setV({ ...v, [f.key]: x })} placeholder={f.placeholder} maxLength={f.max} keyboardType={f.kind === "number" ? "decimal-pad" : "default"} autoCapitalize={f.key === "hsnDefault" || f.key === "code" ? "none" : "words"} />)}
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
      {row ? <Button kind="danger" label={`Delete ${cfg.noun}`} onPress={() => onDelete(row)} /> : null}
    </SheetFrame>
  );
}
