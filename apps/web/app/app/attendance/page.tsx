"use client";
import { useState } from "react";
import { Btn, Card, Empty, PageHead } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, errMsg, monthName, thisMonth, useLoad } from "../_ext/ui";

const CYCLE = ["P", "L", "W", "A", ""] as const;
const NAME: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "Not marked" };

export default function Attendance() {
  const s = useSession();
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>(), [info, setInfo] = useState<string>();
  const { data: g, error, reload } = useLoad(() => hr.attendance(s.team.id, month), [s.team.id, month]);
  const can = s.can("hr", "edit");
  const click = async (id: string, d: number, cur: string) => {
    const next = CYCLE[(CYCLE.indexOf((cur || "") as (typeof CYCLE)[number]) + 1) % CYCLE.length]!;
    try { await hr.mark(s.team.id, { employeeId: id, date: `${month}-${String(d).padStart(2, "0")}`, mark: next || null }); await reload(); } catch (e) { setErr(errMsg(e)); }
  };
  const markToday = async () => { try { const r = await hr.markToday(s.team.id); setInfo(`${r.marked} marked present.`); setMonth(thisMonth()); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const days = Array.from({ length: g?.days ?? 0 }, (_, i) => i + 1);
  return (
    <>
      <PageHead title="Attendance" sub={monthName(month)}>
        <MonthPick value={month} onChange={setMonth} />
        {can && <Btn icon="check" onClick={() => void markToday()}>Mark today</Btn>}
      </PageHead>
      <Err>{error ?? err}</Err>{info && <p className="ok" role="status">{info}</p>}
      <Card>
        {g && g.employees.length === 0 ? <Empty>No working employees yet. Add them under Employees.</Empty> : g && (
          <div className="tw" tabIndex={0}>
            <table className="tb xt-att" style={{ minWidth: 1100 }}>
              <thead><tr><th>Name</th>{days.map((d) => <th key={d}>{d}</th>)}<th className="r">Days</th></tr></thead>
              <tbody>{g.employees.map((e) => (
                <tr key={e.id}><td className="b">{e.name}</td>
                  {days.map((d) => { const m = e.marks[String(d)] ?? ""; return <td key={d}><button type="button" className={`xt-mk ${m}`} disabled={!can} aria-label={`${e.name}, ${d} ${monthName(month)}: ${NAME[m]}`} onClick={() => void click(e.id, d, m)}>{m || "·"}</button></td>; })}
                  <td className="r b">{e.total}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="xt-legend"><span><span className="xt-mk P">P</span>Present</span><span><span className="xt-mk L">L</span>Leave</span><span><span className="xt-mk W">W</span>Weekly off</span><span><span className="xt-mk A">A</span>Absent</span><span>Tap a day to change it.</span></div>
      </Card>
    </>
  );
}
