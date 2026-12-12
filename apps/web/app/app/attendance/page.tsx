"use client";
import { useState } from "react";
import type { TodayRow } from "@dhagabook/shared";
import { Btn, Card, Empty, PageHead } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, MonthPick, Modal, errMsg, hrs, monthName, thisMonth, useLoad } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

const CYCLE = ["P", "L", "W", "A", ""] as const;
const NAME: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", "": "Not marked" };

/** The shop link employees open on any phone: name, PIN, selfie. Only an owner or manager sees this. */
function LinkCard() {
  const s = useSession();
  const { data, reload, error } = useLoad(() => hr.link(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [copied, setCopied] = useState(false);
  const url = data?.key ? `${window.location.origin}/attendance/${data.key}` : "";
  const make = async () => { setErr(undefined); try { await hr.newLink(s.team.id); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const stop = async () => { setErr(undefined); try { await hr.stopLink(s.team.id); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr("Copy failed. Select the link and copy it by hand."); } };
  return (
    <Card title="Attendance link" sub="Send this link to your team. They choose their name, enter their PIN and take a selfie. Set each PIN on the employee page.">
      <Err>{error ?? err}</Err>
      {url ? <p style={{ margin: "0 0 12px", wordBreak: "break-all" }}><code>{url}</code></p> : <p style={{ margin: "0 0 12px" }}>No link yet.</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {url && <Btn kind="secondary" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Btn>}
        <Btn kind="secondary" onClick={() => void make()}>{url ? "Make a new link" : "Make a link"}</Btn>
        {url && <Btn kind="secondary" onClick={() => void stop()}>Stop the link</Btn>}
      </div>
      {url && <p className="sub" style={{ margin: "10px 0 0" }}>A new link stops the old one at once.</p>}
    </Card>
  );
}

/** The faces taken when this person punched in and out today. */
function Faces({ e, onClose }: { e: TodayRow; onClose: () => void }) {
  return (
    <Modal title={`${e.name}, today`} onClose={onClose} footer={<Btn onClick={onClose}>Close</Btn>}>
      <div className="photo-grid">
        <figure>{e.inPhoto ? <img src={e.inPhoto} alt={`${e.name} punched in at ${e.inAt}`} /> : <div className="nophoto">No photo</div>}<figcaption>Punched in {e.inAt ?? "-"}</figcaption></figure>
        {(e.outAt || e.outPhoto) && <figure>{e.outPhoto ? <img src={e.outPhoto} alt={`${e.name} punched out at ${e.outAt}`} /> : <div className="nophoto">No photo</div>}<figcaption>Punched out {e.outAt ?? "-"}</figcaption></figure>}
      </div>
    </Modal>
  );
}

export default function Attendance() {
  const s = useSession(), [faces, setFaces] = useState<TodayRow | null>(null);
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>(), [info, setInfo] = useState<string>();
  const { data: g, error, reload } = useLoad(() => hr.attendance(s.team.id, month), [s.team.id, month]);
  const board = useLoad(() => hr.board(s.team.id), [s.team.id]);
  const can = s.can("hr", "edit");
  const click = async (id: string, d: number, cur: string) => {
    const next = CYCLE[(CYCLE.indexOf((cur || "") as (typeof CYCLE)[number]) + 1) % CYCLE.length]!;
    try { await hr.mark(s.team.id, { employeeId: id, date: `${month}-${String(d).padStart(2, "0")}`, mark: next || null }); await reload(); } catch (e) { setErr(errMsg(e)); }
  };
  const markToday = async () => { const un = (board.data ?? []).filter((e) => !e.mark && e.status !== "leave"); if (un.length && !window.confirm(`Mark ${un.length} ${un.length === 1 ? "person" : "people"} present for today?\n\n${un.map((e) => e.name).join(", ")}\n\nYou can change any of them afterwards.`)) return; try { const r = await hr.markToday(s.team.id); setInfo(r.marked === 0 ? "Everyone is already marked for today. Tap a name below to change one." : `${r.marked} marked present.`); setMonth(thisMonth()); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const today = todayIso(), dayNo = month === today.slice(0, 7) ? +today.slice(8, 10) : month > today.slice(0, 7) ? 0 : 99;
  const setToday = async (id: string, mark: string) => { try { await hr.mark(s.team.id, { employeeId: id, date: today, mark }); await reload(); await board.reload(); } catch (e) { setErr(errMsg(e)); } };
  const days = Array.from({ length: g?.days ?? 0 }, (_, i) => i + 1);
  return (
    <>
      <PageHead title="Attendance" sub={monthName(month)}>
        <MonthPick value={month} onChange={setMonth} />
        {can && <Btn icon="check" onClick={() => void markToday()}>Mark today</Btn>}
      </PageHead>
      <Err>{error ?? err}</Err>{info && <p className="ok" role="status">{info}</p>}
      {board.data && board.data.length > 0 && month === today.slice(0, 7) && (
        <Card title="Today" sub="Who is in, on a break or gone home. Employees with a login punch themselves; you can still set anyone by hand.">
          <ul className="att-today" aria-label="Today">
            {[...(board.data ?? [])].sort((a, b) => Number(!!a.mark) - Number(!!b.mark)).map((e) => { const m = e.mark; return (
              <li key={e.id}>
                <span className="att-who">{e.inPhoto ? <button type="button" className="att-face" aria-label={`See ${e.name}'s photo`} onClick={() => setFaces(e)}><img src={e.inPhoto} alt="" /></button> : <span className="att-face none" aria-hidden="true">{e.name.slice(0, 1)}</span>}<span><b>{e.name}</b>
                  <span className="sub" style={{ display: "block" }}>{e.status === "working" ? `In since ${e.inAt}` : e.status === "on_break" ? `On a break (in ${e.inAt})` : e.status === "out" ? `${e.inAt} to ${e.outAt} · break ${hrs(e.breakMin)} · worked ${hrs(e.workedMin)}` : e.status === "leave" ? "On leave" : m === "L" ? "Leave marked by you: unpaid unless an approved leave request covers it" : m ? `${NAME[m]} (marked by you)` : e.hasLogin ? "Has not punched in" : "Not marked yet"}{e.shiftMin > 0 && (e.status === "working" || e.status === "out") ? ` · shift ${hrs(e.shiftMin)}` : ""}{e.fixedBreakMin > 0 && e.status === "working" ? ` · break ${hrs(e.fixedBreakMin)} fixed` : ""}</span></span></span>
                <span className="att-btns" role="group" aria-label={`${e.name} today`}>
                  {(["P", "A", "L"] as const).map((k) => <button key={k} type="button" className={`att-b ${k}${m === k ? " on" : ""}`} aria-pressed={m === k} disabled={!can} onClick={() => void setToday(e.id, m === k ? "" : k)}>{k === "P" ? "Present" : k === "A" ? "Absent" : "Leave"}</button>)}
                </span></li>); })}
          </ul>
        </Card>
      )}
      {faces && <Faces e={faces} onClose={() => setFaces(null)} />}
      <Card>
        {g && g.employees.length === 0 ? <Empty>No working employees yet. Add them under Employees.</Empty> : g && (
          <div className="tw" tabIndex={0} ref={(el) => { if (el && month === thisMonth() && el.dataset.scrolled !== month) { el.dataset.scrolled = month; const th = el.querySelector<HTMLElement>(`thead th:nth-child(${dayNo + 1})`); if (th) el.scrollLeft = Math.max(0, th.offsetLeft - el.clientWidth / 2); } }}>
            <table className="tb xt-att" style={{ minWidth: 1100 }}>
              <thead><tr><th style={{ position: "sticky", left: 0, background: "var(--surface, #fff)", zIndex: 1 }}>Name</th>{days.map((d) => <th key={d}>{d}</th>)}<th className="r" style={{ position: "sticky", right: 0, background: "var(--surface, #fff)" }} title="Present days plus weekly offs: the days that are paid">Paid days</th></tr></thead>
              <tbody>{g.employees.map((e) => (
                <tr key={e.id}><td className="b" style={{ position: "sticky", left: 0, background: "var(--surface, #fff)", zIndex: 1 }}>{e.name}</td>
                  {days.map((d) => { const m = e.marks[String(d)] ?? ""; return <td key={d}><button type="button" className={`xt-mk ${m}`} disabled={!can || d > dayNo} aria-label={`${e.name}, ${d} ${monthName(month)}: ${NAME[m]}`} onClick={() => void click(e.id, d, m)}>{m || "·"}</button></td>; })}
                  <td className="r b" style={{ position: "sticky", right: 0, background: "var(--surface, #fff)" }}>{e.total}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="xt-legend"><span><span className="xt-mk P">P</span>Present</span><span><span className="xt-mk L">L</span>Leave</span><span><span className="xt-mk W">W</span>Weekly off</span><span><span className="xt-mk A">A</span>Absent</span><span>Tap a day to change it.</span></div>
      </Card>
      {s.can("team", "create") && <LinkCard />}
    </>
  );
}
