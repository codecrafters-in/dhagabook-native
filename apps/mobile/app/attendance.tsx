import { useState } from "react";
import { Pressable, View } from "react-native";
import type { EmployeeList } from "@dhagabook/shared";
import { api } from "../lib/client";
import { useLoad } from "../lib/hooks";
import { initials, shortDate, todayIso } from "../lib/format";
import { addDays } from "../lib/forms";
import { Async, Button, Note, Row, Screen, Txt, t } from "../lib/ui";

type Mark = "P" | "A" | "L";
const FROM_TODAY = { present: "P", absent: "A", leave: "L" } as const;
const TODAY = todayIso();

export default function Attendance() {
  const [today, setToday] = useState(TODAY);
  const load = useLoad(() => api.get<EmployeeList>("/employees", { today }), [today]);
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function save() {
    setBusy(true); setMsg("");
    try {
      for (const [employeeId, mark] of Object.entries(marks)) await api.put("/attendance", { employeeId, date: today, mark });
      setMarks({}); setMsg("Attendance saved."); load.reload();
    } catch (x) { setMsg((x as Error).message); } finally { setBusy(false); }
  }
  return (
    <Screen title="Attendance" back="/menu" refresh={load}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Pressable accessibilityLabel="Previous day" style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center" }} onPress={() => { setMarks({}); setToday(addDays(today, -1)); }}><Txt size={22}>‹</Txt></Pressable>
        <Txt weight="600">{today === TODAY ? "Today, " : ""}{shortDate(today, true)}</Txt>
        <Pressable accessibilityLabel="Next day" disabled={today >= TODAY} style={{ width: 44, height: 44, alignItems: "center", justifyContent: "center", opacity: today >= TODAY ? 0.3 : 1 }} onPress={() => { setMarks({}); setToday(addDays(today, 1)); }}><Txt size={22}>›</Txt></Pressable>
      </View>
      <Async load={load}>{(l) => (
        <>
          {l.rows.filter((e) => e.active).map((e, i) => {
            const cur: Mark | undefined = marks[e.id] ?? (e.today in FROM_TODAY ? FROM_TODAY[e.today as keyof typeof FROM_TODAY] : undefined);
            return (
              <Row key={e.id} first={i === 0} title={e.name} sub={e.role || undefined}
                lead={<View style={{ width: 40, height: 40, borderRadius: 20, backgroundColor: t.primaryTint, alignItems: "center", justifyContent: "center" }}><Txt weight="700" tone={t.primary}>{initials(e.name)}</Txt></View>}
                right={<View style={{ flexDirection: "row", gap: 4 }}>{(["P", "A", "L"] as const).map((m) => (
                  <Pressable key={m} accessibilityLabel={m === "P" ? "Present" : m === "A" ? "Absent" : "Leave"} onPress={() => setMarks({ ...marks, [e.id]: m })}
                    style={{ width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: cur === m ? t.primary : t.surface, borderWidth: 1, borderColor: cur === m ? t.primary : t.line }}>
                    <Txt weight="700" tone={cur === m ? t.primaryOnColor : t.ink}>{m}</Txt>
                  </Pressable>))}</View>} />
            );
          })}
          <Note>P Present · A Absent · L Leave</Note>
          {msg ? <Note>{msg}</Note> : null}
          <Button label="Save attendance" busy={busy} disabled={Object.keys(marks).length === 0} onPress={() => void save()} />
        </>
      )}</Async>
    </Screen>
  );
}
