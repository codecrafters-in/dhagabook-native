"use client";
import type { DayLog } from "@dhagabook/shared";
import { hrs } from "./ui";

const NAME: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "Not marked" };
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

/** A month as a calendar: each day shows its mark, in/out times and hours worked. Tap a day with punches to see the selfies. */
export function AttendanceCalendar({ month, rows, onDay }: { month: string; rows: DayLog[]; onDay?: (date: string) => void }) {
  const y = +month.slice(0, 4), m = +month.slice(5, 7);
  const days = new Date(y, m, 0).getDate(), lead = (new Date(y, m - 1, 1).getDay() + 6) % 7; // Monday first
  const by = new Map(rows.map((r) => [r.date, r]));
  const cells: (number | null)[] = [...Array<null>(lead).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  return (
    <div className="acal">
      <div className="acal-grid" role="list" aria-label={`Attendance calendar ${month}`}>
        {WEEK.map((w) => <div key={w} className="acal-h" aria-hidden="true">{w}</div>)}
        {cells.map((d, i) => {
          if (d === null) return <div key={`e${i}`} className="acal-c empty" aria-hidden="true" />;
          const date = `${month}-${String(d).padStart(2, "0")}`, r = by.get(date), mk = r?.mark ?? "";
          const label = `${d} ${NAME[mk]}${r?.inAt ? `, in ${r.inAt}${r.outAt ? `, out ${r.outAt}` : ""}, worked ${hrs(r.workedMin)}` : ""}`;
          const inner = <><b>{d}</b>{" "}{mk && <span className={`acal-m ${mk}`}>{NAME[mk]}</span>}{" "}{r?.inAt && <span className="acal-t">{r.inAt}{r.outAt ? `-${r.outAt}` : ""}</span>}{" "}{r?.inAt && <span className="acal-w">{hrs(r.workedMin)}</span>}</>;
          return (
            <div key={date} role="listitem" style={{ display: "contents" }}>
              {r?.inAt && onDay
                ? <button type="button" className={`acal-c on ${mk}`} onClick={() => onDay(date)}>{inner}</button>
                : <div className={`acal-c ${mk}`} aria-label={label} role="img">{inner}</div>}
            </div>
          );
        })}
      </div>
      <div className="xt-legend"><span><span className="acal-m P">P</span>Present</span><span><span className="acal-m L">L</span>Leave</span><span><span className="acal-m W">W</span>Weekly off</span><span><span className="acal-m A">A</span>Absent</span></div>
    </div>
  );
}
