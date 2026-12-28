import { useState } from "react";
import { ROLE_LABEL, ROLE_MATRIX, ROLE_MATRIX_ROLES } from "@dhagabook/shared";
import { refreshAccess, type Mods } from "./access";
import { api } from "./client";
import { whenText } from "./format";
import { Intro, Told, useMayEdit, usePref } from "./settings-ui";
import { useDebounced, useLoad } from "./hooks";
import { Async, Badge, Card, Empty, Field, Row, Screen } from "./ui";
import { DateField, Select } from "./ui-forms";
import { Toggle } from "./ui-items";

/** Switch parts of the menu on or off. A hidden part keeps its data. */
export function MenuPartsSection() {
  const p = usePref("modules"), edit = useMayEdit();
  const row = (k: keyof Mods, label: string, hint: string) => <Toggle key={k} label={label} hint={hint} value={p.v![k]} onChange={(x) => { if (!edit) return p.setMsg({ bad: true, text: "Only the owner or a manager can change this." }); const was = p.v!; if (!p.busy) void p.save({ ...was, [k]: x }).then((ok) => (ok ? refreshAccess() : p.setDraft(was))); }} />;
  return (
    <Async load={p.load}>{() => (
      <>
        <Intro>Sales, purchase, stock, accounts and GST always show. Hiding a part does not delete anything.</Intro>
        <Card title="Optional parts">{row("production", "Production", "Production, bill of materials and job work")}{row("staff", "Staff and payroll", "Employees, attendance, leave and salary")}{row("eInvoice", "e-Invoice", "For businesses that must raise e-invoices")}</Card>
        <Told msg={p.msg} />
      </>
    )}</Async>
  );
}

export function RolesSection() {
  const [role, setRole] = useState<string>(ROLE_MATRIX_ROLES[0]!), i = Math.max(0, ROLE_MATRIX_ROLES.findIndex((r) => r === role));
  return <><Intro>What each role can see and do. Give a role when you add someone to your team.</Intro><Select label="Role" value={role} onChange={(v) => v && setRole(v)} options={ROLE_MATRIX_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))} /><Card title={`What ${ROLE_LABEL[ROLE_MATRIX_ROLES[i]!]} can do`}>{ROLE_MATRIX.map((r, k) => { const x = r.access[i] ?? "No access"; return <Row key={r.area} first={k === 0} title={r.area} right={<Badge label={x} tone={x === "No access" ? "muted" : x === "View" ? "warn" : "good"} />} />; })}</Card></>;
}

/** "sales/docs/1b2c…/cancel" in words: "sales docs cancel". */
const place = (e: string): string => e.split("/").filter((x) => x && !/^[0-9a-f-]{20,}$|^\d{8,}$/i.test(x)).join(" ").replace(/[-_]/g, " ") || e;
interface LogRow { id: string; action: string; entity: string; detail: string; at: string; who: string | null }
/** A page of its own, as its search stays in place. */
export function ActivitySection({ title }: { title: string }) {
  const [q, setQ] = useState(""), dq = useDebounced(q), [from, setFrom] = useState(""), [n, setN] = useState(60);
  const load = useLoad(() => api.get<LogRow[]>("/audit", { limit: 300, q: dq.trim() || undefined, from: from || undefined }), [dq, from]);
  return <Screen title={title} back="/settings" top={<Field value={q} onChangeText={setQ} placeholder="Search bill, payment, product" returnKeyType="search" />}><Intro>Who changed what, and when. Newest first.</Intro><DateField label="Since (optional)" value={from} onChange={setFrom} optional quick={[0, -7]} /><Async load={load}>{(rows) => rows.length === 0 ? <Empty title="Nothing found" /> : <>{rows.slice(0, n).map((r, i) => <Row key={r.id} first={i === 0} title={`${r.action}: ${place(r.entity)}`} sub={[r.detail && !/^(GET|POST|PUT|PATCH|DELETE) /.test(r.detail) ? r.detail : "", r.who].filter(Boolean).join("\n")} rightSub={whenText(r.at)} />)}{rows.length > n ? <Row title="Show more" onPress={() => setN(n + 100)} /> : null}</>}</Async></Screen>;
}
