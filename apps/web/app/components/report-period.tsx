"use client";
import { useEffect, useState } from "react";
import { PERIODS, periodRange, todayIso } from "../lib/dates";
import { settings } from "../lib/api";
import { Input, Sel } from "./ds";
import { useSession } from "../app/session";

/** A period choice for the reports: presets that follow the company's financial year, or any two dates. */
export function useReportPeriod(initial = "month") {
  const s = useSession();
  const [per, setPer] = useState(initial), [fy, setFy] = useState(4);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  useEffect(() => { void settings.company(s.team.id).then((c) => setFy(c.fyStartMonth || 4), () => undefined); }, [s.team.id]);
  const range = periodRange(per, fy, { from, to });
  const picker = (
    <>
      <Sel aria-label="Period" value={per} onChange={(e) => { setPer(e.target.value); if (e.target.value === "custom" && !from) { setFrom(periodRange("month", fy)[0]); setTo(todayIso()); } }}>{PERIODS.map(([id, l]) => <option key={id} value={id}>{l}</option>)}</Sel>
      {per === "custom" && <><Input aria-label="From" type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /><Input aria-label="To" type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></>}
    </>
  );
  return { per, range, picker, ready: per !== "custom" || (!!from && !!to && from <= to) };
}
