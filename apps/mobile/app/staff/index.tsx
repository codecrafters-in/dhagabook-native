import { useState } from "react";
import { View } from "react-native";
import type { EmployeeList } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { initials } from "../../lib/format";
import { filterEmployees } from "../../lib/staff-logic";
import { Kpis } from "../../lib/staff-ui";
import { Async, Badge, Chips, Empty, Field, Row, Screen, Txt, t } from "../../lib/ui";

const TODAY = { present: ["Present", "good"], leave: ["On leave", "warn"], absent: ["Absent", "warn"], off: ["Weekly off", "muted"], unmarked: ["Not marked", "muted"] } as const;

/** Employees: the people who work with you (web: Staff and payroll > Employees). */
export default function Employees() {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"working" | "left" | "all">("working");
  const list = useLoad(() => api.get<EmployeeList>("/employees"));
  const fab = { label: "Add employee", href: "/staff/new" };
  return (
    <Screen title="Employees" back="/menu" fab={fab} refresh={list}>
      <Async load={list}>{(l) => {
        const rows = filterEmployees(l.rows, q, show);
        return (
          <>
            <Kpis items={[{ label: "Employees", value: String(l.total), note: `${l.presentToday} present today`, tone: "good" }, { label: "On leave", value: String(l.onLeaveToday), note: "Today" }]} />
            <Field value={q} onChangeText={setQ} placeholder="Search name or phone" returnKeyType="search" />
            <Chips value={show} onChange={setShow} items={[{ value: "working", label: "Working" }, { value: "left", label: "Left" }, { value: "all", label: "All" }]} />
            {rows.length === 0 ? <Empty title={l.rows.length === 0 ? "No employees yet" : "No match"} hint={l.rows.length === 0 ? "Add the people who work with you." : "Try another search or filter."} action={l.rows.length === 0 ? fab : undefined} /> : rows.map((r, i) => (
              <Row key={r.id} first={i === 0} href={`/staff/${r.id}`} title={r.name} sub={[r.role, r.place, r.phone].filter(Boolean).join(" · ") || undefined}
                lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(r.name)}</Txt></View>}
                right={r.active ? <Badge label={TODAY[r.today][0]} tone={TODAY[r.today][1]} /> : <Badge label="Left" />} />
            ))}
          </>
        );
      }}</Async>
    </Screen>
  );
}
