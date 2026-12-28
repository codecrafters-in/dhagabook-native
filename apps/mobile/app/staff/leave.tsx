import { useState } from "react";
import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { LEAVE_TYPES, type EmployeeList, type LeaveRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { friendlyError } from "../../lib/errors";
import { useLoad } from "../../lib/hooks";
import { shortDate, todayIso } from "../../lib/format";
import { DateField, Select, SheetFrame } from "../../lib/ui-forms";
import { leaveProblem, leaveTab, type LeaveTab } from "../../lib/staff-logic";
import { Actions, Async, Badge, Button, Chips, Empty, Field, Note, Row, Screen, Txt } from "../../lib/ui";

const cap = (s: string) => (s[0]?.toUpperCase() ?? "") + s.slice(1);

/** Leave requests: approve or reject in one tap, add a leave for someone. */
export default function Leave() {
  const { add } = useLocalSearchParams<{ add?: string }>();
  const list = useLoad(() => api.get<LeaveRow[]>("/leave-requests"));
  const [tab, setTab] = useState<LeaveTab>("pending");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<{ row?: LeaveRow } | null>(add ? {} : null);
  const [err, setErr] = useState("");
  async function decide(id: string, status: "approved" | "rejected" | "cancelled" | "pending") {
    setErr("");
    try { await api.post(`/leave-requests/${id}/decision`, { status }); list.reload(); } catch (x) { setErr(friendlyError(x)); }
  }
  return (
    <Screen title="Leave" refresh={list} right={<Button label="Add leave" onPress={() => setForm({})} />} top={<>
      <Chips value={tab} onChange={setTab} items={[{ value: "pending", label: "To approve" }, { value: "approved", label: "Approved" }, { value: "rejected", label: "Rejected" }]} />
      <Field value={q} onChangeText={setQ} placeholder="Search name" returnKeyType="search" />
    </>}>
      {err ? <Note bad>{err}</Note> : null}
      <Async load={list}>{(rows) => {
        const shown = leaveTab(rows, tab, q);
        return shown.length === 0 ? <Empty title="No leave requests here" hint="Tap Add leave to record one." /> : (
          <>{shown.map((r, i) => (
            <View key={r.id}>
              <Row first={i === 0} title={r.name} sub={`${cap(r.type)} · ${shortDate(r.fromDate)}${r.toDate !== r.fromDate ? ` to ${shortDate(r.toDate)}` : ""}${r.reason ? ` · ${r.reason}` : ""}`}
                right={<><Txt size={14} weight="700">{r.days} day{r.days === 1 ? "" : "s"}</Txt>{r.status === "cancelled" ? <Badge label="Cancelled" /> : null}</>} onPress={r.status === "pending" ? () => setForm({ row: r }) : undefined} />
              {r.status === "pending" ? <Actions><Button label="Approve" onPress={() => void decide(r.id, "approved")} /><Button kind="ghost" label="Reject" onPress={() => void decide(r.id, "rejected")} /></Actions> : r.status === "approved" ? <Button kind="ghost" label="Cancel leave" onPress={() => void decide(r.id, "cancelled")} /> : null}
            </View>
          ))}</>
        );
      }}</Async>
      <LeaveSheet state={form} presetId={add && add !== "1" ? add : ""} onClose={() => setForm(null)} onDone={() => { setForm(null); list.reload(); }} />
    </Screen>
  );
}

function LeaveSheet({ state, presetId, onClose, onDone }: { state: { row?: LeaveRow } | null; presetId: string; onClose: () => void; onDone: () => void }) {
  const row = state?.row;
  const emps = useLoad(() => (state ? api.get<EmployeeList>("/employees") : Promise.resolve(null)), [!!state]);
  const [f, setF] = useState({ employeeId: "", type: "casual", fromDate: todayIso(), toDate: "", reason: "" });
  const [approve, setApprove] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const [seed, setSeed] = useState<string | null>(null);
  const key = state ? (row?.id ?? "new") : null;
  if (key !== seed) { setSeed(key); if (state) setF({ employeeId: row?.employeeId ?? presetId, type: row?.type ?? "casual", fromDate: row?.fromDate ?? todayIso(), toDate: row?.toDate ?? "", reason: row?.reason ?? "" }); setErr(""); }
  async function save() {
    const p = leaveProblem(f);
    if (p) return setErr(p);
    setBusy(true); setErr("");
    try {
      if (row) await api.patch(`/leave-requests/${row.id}`, { type: f.type, fromDate: f.fromDate, toDate: f.toDate, reason: f.reason });
      else {
        const r = await api.post<{ id?: string }>("/leave-requests", f);
        if (approve && r?.id) await api.post(`/leave-requests/${r.id}/decision`, { status: "approved" });
      }
      onDone();
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <SheetFrame visible={!!state} title={row ? "Edit leave" : "Add leave"} onClose={onClose}>
      {row ? <Txt weight="600">{row.name}</Txt> : <Select label="Person" value={f.employeeId} onChange={(employeeId) => setF({ ...f, employeeId })} placeholder="Choose a person" options={(emps.data?.rows ?? []).filter((r) => r.active).map((r) => ({ value: r.id, label: r.name, sub: r.role }))} />}
      <Select label="Type" value={f.type} onChange={(type) => setF({ ...f, type: type || "casual" })} options={LEAVE_TYPES.map((x) => ({ value: x, label: cap(x) }))} />
      <DateField label="From" value={f.fromDate} onChange={(fromDate) => setF({ ...f, fromDate, toDate: f.toDate || fromDate })} quick={[0]} />
      <DateField label="To" value={f.toDate} onChange={(toDate) => setF({ ...f, toDate })} quick={[0, 1, 2]} />
      <Field label="Reason" value={f.reason} onChangeText={(reason) => setF({ ...f, reason })} maxLength={200} autoCapitalize="sentences" />
      {!row ? <Chips value={approve ? "yes" : "no"} onChange={(v) => setApprove(v === "yes")} items={[{ value: "yes", label: "Mark as approved" }, { value: "no", label: "Leave pending" }]} /> : null}
      {err ? <Note bad>{err}</Note> : null}
      <Button label="Save" onPress={() => void save()} busy={busy} />
    </SheetFrame>
  );
}
