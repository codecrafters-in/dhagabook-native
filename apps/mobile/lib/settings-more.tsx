import { useState } from "react";
import { ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES } from "@dhagabook/shared";
import { refreshAccess, useAccess, type Mods } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { whenText } from "./format";
import { useDebounced, useLoad } from "./hooks";
import { Async, Badge, Card, Empty, Field, Note, Row } from "./ui";
import { DateField, Select } from "./ui-forms";
import { Toggle } from "./ui-items";

/** Switch parts of the menu on or off. A hidden part keeps its data. */
export function MenuPartsSection() {
  const load = useLoad(() => api.get<Mods>("/prefs/modules")), a = useAccess(), [now, setNow] = useState<Mods | null>(null), [err, setErr] = useState("");
  return (
    <Async load={load}>{(saved) => {
      const v = now ?? saved;
      const row = (k: keyof Mods, label: string, hint: string) => <Toggle key={k} label={label} hint={hint} value={v[k]} onChange={(x) => void (async () => { if (!a.can("settings", "edit")) return setErr("Only the owner or manager can change this."); const next = { ...v, [k]: x }; setNow(next); setErr(""); try { setNow(await api.put<Mods>("/prefs/modules", next)); await refreshAccess(); } catch (e) { setNow(v); setErr(friendlyError(e)); } })()} />;
      return <><Card title="Optional parts">{row("production", "Production", "Production, bill of materials and job work")}{row("staff", "Staff and payroll", "Employees, attendance, leave and salary")}{row("eInvoice", "e-Invoice", "For businesses that must raise e-invoices")}</Card>{err ? <Note bad>{err}</Note> : null}<Note>Sales, purchase, stock, accounts and GST always show. Hiding a part does not delete anything.</Note></>;
    }}</Async>
  );
}

export function RolesSection() {
  const [role, setRole] = useState<string>(ROLE_MATRIX_ROLES[0]!), i = Math.max(0, ROLE_MATRIX_ROLES.findIndex((r) => r === role));
  return <><Select label="Role" value={role} onChange={(v) => v && setRole(v)} options={ROLE_MATRIX_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} /><Card title={`What ${ROLE_LABEL[ROLE_MATRIX_ROLES[i]!]} can do`}>{ROLE_MATRIX.map((r, k) => { const x = r.access[i] ?? "No access"; return <Row key={r.area} first={k === 0} title={r.area} right={<Badge label={x} tone={x === "No access" ? "muted" : x === "View" ? "warn" : "good"} />} />; })}</Card></>;
}

/** "sales/docs/1b2c…/cancel" in words: "sales docs cancel". */
const place = (e: string): string => e.split("/").filter((x) => x && !/^[0-9a-f-]{20,}$|^\d{8,}$/i.test(x)).join(" ").replace(/[-_]/g, " ") || e;
interface LogRow { id: string; action: string; entity: string; detail: string; at: string; who: string | null }
export function ActivitySection() {
  const [q, setQ] = useState(""), dq = useDebounced(q), [from, setFrom] = useState(""), [n, setN] = useState(60);
  const load = useLoad(() => api.get<LogRow[]>("/audit", { limit: 300, q: dq.trim() || undefined, from: from || undefined }), [dq, from]);
  return <><Field value={q} onChangeText={setQ} placeholder="Search invoice, payment, product" returnKeyType="search" /><DateField label="Since (optional)" value={from} onChange={setFrom} optional quick={[0, -7]} /><Async load={load}>{(rows) => rows.length === 0 ? <Empty title="Nothing found" /> : <>{rows.slice(0, n).map((r, i) => <Row key={r.id} first={i === 0} title={`${r.action}: ${place(r.entity)}`} sub={[r.detail && !/^(GET|POST|PUT|PATCH|DELETE) /.test(r.detail) ? r.detail : "", r.who].filter(Boolean).join("\n")} rightSub={whenText(r.at)} />)}{rows.length > n ? <Row title="Show more" onPress={() => setN(n + 100)} /> : null}</>}</Async></>;
}
