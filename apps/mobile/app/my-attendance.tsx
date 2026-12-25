import { useState } from "react";
import type { MyDay } from "@dhagabook/shared";
import { useAccess } from "../lib/access";
import { api } from "../lib/client";
import { shortDate, todayIso } from "../lib/format";
import { useLoad } from "../lib/hooks";
import { MyLeave, Punch, type Unlinked } from "../lib/my-day";
import { Stats } from "../lib/report-ui";
import { hrs, MARK_NAME } from "../lib/staff-logic";
import { MonthStepper } from "../lib/staff-ui";
import { Async, Button, Card, Empty, Note, Row, Screen, go } from "../lib/ui";

/** The home of an employee login: punch in, break, punch out, leave. Others reach it from the menu. */
export default function MyAttendance() {
  const [month, setMonth] = useState(todayIso().slice(0, 7)), a = useAccess(), only = a.role === "employee";
  const load = useLoad(() => api.get<MyDay | Unlinked>("/me/attendance", { month }), [month]);
  return (
    <Screen title="My attendance" back={only ? undefined : "/menu"} refresh={load}>
      <Async load={load}>{(d) => "linked" in d ? <Empty title="No employee is linked to this login" hint="This page is for staff who punch in." /> : (
        <>
          <Punch d={d} reload={load.reload} />
          <MonthStepper month={month} onChange={setMonth} max={todayIso().slice(0, 7)} />
          <Stats items={[{ label: "Days present", value: d.month.daysPresent, tone: "good" }, { label: "Hours worked", value: hrs(d.month.workedMin) }]} />
          <Card title="My days">{d.month.rows.length === 0 ? <Note>Your days show here after you punch in.</Note> : d.month.rows.map((r, i) => <Row key={r.date} first={i === 0} title={shortDate(r.date)} sub={r.inAt ? `In ${r.inAt}${r.outAt ? ` · out ${r.outAt}` : ""}` : MARK_NAME[r.mark]} right={r.workedMin ? hrs(r.workedMin) : undefined} rightSub={r.inAt ? MARK_NAME[r.mark] : undefined} />)}</Card>
          <MyLeave />
        </>
      )}</Async>
      {only ? <Button kind="ghost" label="Account and sign out" onPress={() => go("/account")} /> : null}
    </Screen>
  );
}
