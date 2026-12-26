import { useState } from "react";
import { View } from "react-native";
import type { EmployeeList } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad, useSlice } from "../../lib/hooks";
import { initials } from "../../lib/format";
import { filterEmployees } from "../../lib/staff-logic";
import { ListScreen, Stats } from "../../lib/list";
import { Badge, Row, Txt, t } from "../../lib/ui";

const TODAY = { present: ["Present", "good"], leave: ["On leave", "warn"], absent: ["Absent", "warn"], off: ["Weekly off", "muted"], unmarked: ["Not marked", "muted"] } as const;

/** Employees: the people who work with you (web: Staff and payroll > Employees). */
export default function Employees() {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"working" | "left" | "all">("working");
  const list = useLoad(() => api.get<EmployeeList>("/employees"));
  const l = list.data;
  const { rows, pages } = useSlice(l ? filterEmployees(l.rows, q, show) : [], [q, show]);
  return (
    <ListScreen archive="employee" title="Employees" add={{ label: "Add employee", href: "/staff/new" }} load={list} pages={pages} noun={["employee", "employees"]}
      search={{ value: q, onChange: setQ, placeholder: "Search name or phone" }}
      chips={{ value: show, onChange: setShow, items: [{ value: "working", label: "Working" }, { value: "left", label: "Left" }, { value: "all", label: "All" }] }}
      summary={l ? <Stats items={[{ label: "Present today", value: `${l.presentToday} of ${l.total}` }, { label: "On leave", value: String(l.onLeaveToday) }]} /> : null}
      empty={{ narrowed: !!l?.rows.length, title: "No employees yet", hint: "Add the people who work with you." }}>
      {rows.map((r) => (
        <Row key={r.id} href={`/staff/${r.id}`} title={r.name} sub={[r.role, r.place, r.phone].filter(Boolean).join(" · ") || undefined}
          lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(r.name)}</Txt></View>}
          right={r.active ? <Badge label={TODAY[r.today][0]} tone={TODAY[r.today][1]} /> : <Badge label="Left" />} />
      ))}
    </ListScreen>
  );
}
