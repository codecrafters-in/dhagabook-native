"use client";
import { useState } from "react";
import type { TodayRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, PageHead, Sel, Input, TabsBar } from "../../components/ds";
import { hr } from "../../lib/ext-api";
import { PunchImg } from "../../components/punch-photo";
import { useSession } from "../session";
import { Err, MonthPick, Modal, errMsg, hrs, monthName, thisMonth, useLoad } from "../_ext/ui";
import { todayIso } from "../../lib/dates";

const NAME: Record<string, string> = { P: "Present", L: "Leave", W: "Weekly off", A: "Absent", H: "Half day", "": "Not marked" };
const LEAVE_KINDS = [["casual", "Casual leave (paid)"], ["sick", "Sick leave (paid)"], ["earned", "Earned leave (paid)"], ["unpaid", "Unpaid leave"]] as const;

/** Leave for one day is a real approved leave request, so payroll knows whether it is paid. */
function LeaveDay({ who, date, onClose, onDone }: { who: { id: string; name: string }; date: string; onClose: () => void; onDone: () => void }) {
  const s = useSession(), [type, setType] = useState("casual"), [reason, setReason] = useState(""), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr(undefined);
    let made: { id?: string } | undefined;
    try { made = (await hr.addLeave(s.team.id, { employeeId: who.id, fromDate: date, toDate: date, type, reason })) as { id?: string } | undefined; await hr.decide(s.team.id, made!.id!, "approved"); onDone(); }
    catch (e) { if (made?.id) await hr.decide(s.team.id, made.id, "rejected").catch(() => undefined); setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={`Leave for ${who.name}, ${date.split("-").reverse().join("/")}`} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void go()}>Give leave</Btn></>}>
      <Sel label="Kind of leave" value={type} onChange={(e) => setType(e.target.value)}>{LEAVE_KINDS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Sel>
      <Input label="Reason (optional)" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
      <p className="sub" style={{ margin: 0 }}>{type === "unpaid" ? "This day is not paid." : "This day is paid."} It is saved as an approved leave.</p>
      <Err>{err}</Err>
    </Modal>
  );
}

/** Tap a day: choose what it was. */
function DayPicker({ who, date, cur, onClose, onPick }: { who: { id: string; name: string }; date: string; cur: string; onClose: () => void; onPick: (m: string) => void }) {
  return (
    <Modal title={`${who.name}, ${date.split("-").reverse().join("/")}`} onClose={onClose} footer={<Btn kind="secondary" onClick={onClose}>Cancel</Btn>}>
      <div className="att-btns" role="group" aria-label="Choose the day's mark" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(["P", "H", "L", "W", "A", ""] as const).map((k) => <button key={k || "x"} type="button" className={`att-b ${k}${cur === k ? " on" : ""}`} aria-pressed={cur === k} onClick={() => onPick(k)}>{k === "" ? "Clear" : NAME[k]}</button>)}
      </div>
    </Modal>
  );
}

/** The shop link employees open on any phone: name, PIN, selfie. Only an owner or manager sees this. */
function LinkCard() {
  const s = useSession();
  const { data, reload, error } = useLoad(() => hr.link(s.team.id), [s.team.id]);
  const [err, setErr] = useState<string>(), [copied, setCopied] = useState(false), [ends, setEnds] = useState<string>("never");
  const url = data?.key ? `${window.location.origin}/attendance/${data.key}` : "";
  const make = async () => { setErr(undefined); try { await hr.newLink(s.team.id, ends === "never" ? null : Number(ends)); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const stop = async () => { setErr(undefined); try { await hr.stopLink(s.team.id); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const copy = async () => { try { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr("Copy failed. Select the link and copy it by hand."); } };
  return (
    <Card title="Attendance link" sub="Send this link to your team. They choose their name, enter their PIN and take a selfie. Set each PIN on the employee page.">
      <Err>{error ?? err}</Err>
      {url ? <p style={{ margin: "0 0 12px", wordBreak: "break-all" }}><code>{url}</code></p> : <p style={{ margin: "0 0 12px" }}>No link yet.</p>}
      {data?.expiresAt && <p className="sub" style={{ margin: "0 0 12px" }}>{data.expiresAt < todayIso() ? "This link has ended. Make a new one." : `This link ends on ${data.expiresAt}.`}</p>}
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
        {url && <Btn kind="secondary" onClick={() => void copy()}>{copied ? "Copied" : "Copy link"}</Btn>}
        <Sel label="Link ends" value={ends} onChange={(e) => setEnds(e.target.value)}><option value="never">Never</option><option value="7">In 7 days</option><option value="30">In 30 days</option><option value="90">In 90 days</option></Sel>
        <Btn kind="secondary" onClick={() => void make()}>{url ? "Make a new link" : "Make a link"}</Btn>
        {url && <Btn kind="secondary" onClick={() => void stop()}>Stop the link</Btn>}
      </div>
      {url && <p className="sub" style={{ margin: "10px 0 0" }}>A new link stops the old one at once.</p>}
    </Card>
  );
}

/** The faces taken when this person punched in and out today. */
function Faces({ tid, e, onClose }: { tid: string; e: TodayRow; onClose: () => void }) {
  return (
    <Modal title={`${e.name}, today`} onClose={onClose} footer={<Btn onClick={onClose}>Close</Btn>}>
      <div className="photo-grid">
        <figure>{e.inPhotoId ? <PunchImg tid={tid} id={e.inPhotoId} alt={`${e.name} punched in at ${e.inAt}`} /> : <div className="nophoto">No photo</div>}<figcaption>Punched in {e.inAt ?? "-"}</figcaption></figure>
        {(e.outAt || e.outPhotoId) && <figure>{e.outPhotoId ? <PunchImg tid={tid} id={e.outPhotoId} alt={`${e.name} punched out at ${e.outAt}`} /> : <div className="nophoto">No photo</div>}<figcaption>Punched out {e.outAt ?? "-"}</figcaption></figure>}
      </div>
    </Modal>
  );
}

export default function Attendance() {
  const s = useSession(), [faces, setFaces] = useState<TodayRow | null>(null), [show, setShow] = useState("all");
  const [month, setMonth] = useState(thisMonth()), [err, setErr] = useState<string>(), [info, setInfo] = useState<string>();
  const { data: g, error, reload } = useLoad(() => hr.attendance(s.team.id, month), [s.team.id, month]);
  const board = useLoad(() => hr.board(s.team.id), [s.team.id]);
  const can = s.can("hr", "edit");
  const [pick, setPick] = useState<{ who: { id: string; name: string }; date: string; cur: string } | null>(null), [leaveFor, setLeaveFor] = useState<{ who: { id: string; name: string }; date: string } | null>(null);
  const setMark = async (id: string, date: string, mark: string) => { try { await hr.mark(s.team.id, { employeeId: id, date, mark: mark || null }); await reload(); await board.reload(); } catch (e) { setErr(errMsg(e)); } };
  const click = (e: { id: string; name: string }, d: number, cur: string) => setPick({ who: e, date: `${month}-${String(d).padStart(2, "0")}`, cur });
  const markToday = async () => { const un = (board.data ?? []).filter((e) => !e.mark && e.status !== "leave"); if (un.length && !window.confirm(`Mark ${un.length} ${un.length === 1 ? "person" : "people"} present for today?\n\n${un.map((e) => e.name).join(", ")}\n\nYou can change any of them afterwards.`)) return; try { const r = await hr.markToday(s.team.id); setInfo(r.marked === 0 ? "Everyone is already marked for today. Tap a name below to change one." : `${r.marked} marked present.`); setMonth(thisMonth()); await reload(); } catch (e) { setErr(errMsg(e)); } };
  const today = todayIso(), dayNo = month === today.slice(0, 7) ? +today.slice(8, 10) : month > today.slice(0, 7) ? 0 : 99;
  const setToday = async (id: string, mark: string) => { await setMark(id, today, mark); };
  const days = Array.from({ length: g?.days ?? 0 }, (_, i) => i + 1);
  return (
    <>
      <PageHead title="Attendance" sub={monthName(month)}>
        <MonthPick value={month} onChange={setMonth} />
        {can && <Btn icon="check" onClick={() => void markToday()}>Mark today</Btn>}
      </PageHead>
      <Err>{error ?? err}</Err>{info && <p className="ok" role="status">{info}</p>}
      {board.data && board.data.length > 0 && month === today.slice(0, 7) && (() => {
        const all = [...board.data].sort((a, b) => a.name.localeCompare(b.name)); // a fixed order: a row never jumps when you mark it
        const kind = (e: TodayRow) => (e.status === "leave" || e.mark === "L" ? "leave" : e.mark === "A" ? "absent" : e.status !== "not_in" || e.mark === "P" || e.mark === "H" ? "present" : "none");
        const n = (k: string) => all.filter((e) => kind(e) === k).length, rows = show === "all" ? all : all.filter((e) => kind(e) === show);
        const chip = (e: TodayRow): [string, "green" | "yellow" | "red" | "grey" | "blue"] => e.status === "on_break" ? ["On a break", "yellow"] : e.status === "working" ? ["Working", "green"] : e.status === "out" ? ["Done for today", "blue"] : e.status === "leave" ? ["On leave", "yellow"] : e.mark === "P" ? ["Present", "green"] : e.mark === "H" ? ["Half day", "yellow"] : e.mark === "A" ? ["Absent", "red"] : e.mark === "L" ? ["Leave", "yellow"] : e.mark === "W" ? ["Weekly off", "grey"] : ["Not marked", "grey"];
        return (
          <Card title="Today" sub="Pick a person's status with one tap. The list keeps the same order, so you can go down it quickly.">
            <TabsBar value={show} onChange={setShow} items={[{ id: "all", label: `All ${all.length}` }, { id: "present", label: `Present ${n("present")}` }, { id: "absent", label: `Absent ${n("absent")}` }, { id: "leave", label: `Leave ${n("leave")}` }, { id: "none", label: `Not marked ${n("none")}` }]} />
            {rows.length === 0 ? <Empty>No one here.</Empty> : <ul className="att-today" aria-label="Today">
              {rows.map((e) => { const m = e.mark, c = chip(e); return (
                <li key={e.id}>
                  <span className="att-who">{e.inPhotoId ? <button type="button" className="att-face" aria-label={`See ${e.name}'s photo`} onClick={() => setFaces(e)}><PunchImg tid={s.team.id} id={e.inPhotoId} alt="" /></button> : <span className="att-face none" aria-hidden="true">{e.name.slice(0, 1)}</span>}<span><b>{e.name}</b> <Chip tone={c[1]}>{c[0]}</Chip>
                    <span className="sub" style={{ display: "block" }}>{e.inAt ? `In ${e.inAt}${e.outAt ? ` · Out ${e.outAt}` : ""} · Break ${e.breakMin > 0 ? hrs(e.breakMin) : e.fixedBreakMin > 0 ? `${hrs(e.fixedBreakMin)} fixed` : "none"}${e.status === "out" ? ` · Worked ${hrs(e.workedMin)}` : ""}` : m === "L" && e.status !== "leave" ? "Leave without a leave request: unpaid" : m ? "Marked by you" : e.hasLogin ? "Has not punched in" : ""}{e.shiftMin > 0 && e.inAt ? ` · Shift ${hrs(e.shiftMin)}` : ""}</span></span></span>
                  <span className="att-btns" role="group" aria-label={`${e.name} today`}>
                    {(["P", "A", "L"] as const).map((k) => <button key={k} type="button" className={`att-b ${k}${m === k ? " on" : ""}`} aria-pressed={m === k} disabled={!can} onClick={() => (k === "L" && m !== "L" ? setLeaveFor({ who: { id: e.id, name: e.name }, date: today }) : void setToday(e.id, m === k ? "" : k))}>{k === "P" ? "Present" : k === "A" ? "Absent" : "Leave"}</button>)}
                  </span></li>); })}
            </ul>}
          </Card>
        );
      })()}
      {pick && <DayPicker {...pick} onClose={() => setPick(null)} onPick={(k) => { const p = pick; setPick(null); if (k === "L") setLeaveFor({ who: p.who, date: p.date }); else void setMark(p.who.id, p.date, k); }} />}
      {leaveFor && <LeaveDay {...leaveFor} onClose={() => setLeaveFor(null)} onDone={() => { setLeaveFor(null); void reload(); void board.reload(); }} />}
      {faces && <Faces tid={s.team.id} e={faces} onClose={() => setFaces(null)} />}
      <Card>
        {g && g.employees.length === 0 ? <Empty>No working employees yet. Add them under Employees.</Empty> : g && (
          <div className="tw" tabIndex={0} ref={(el) => { if (el && month === thisMonth() && el.dataset.scrolled !== month) { el.dataset.scrolled = month; const th = el.querySelector<HTMLElement>(`thead th:nth-child(${dayNo + 1})`); if (th) el.scrollLeft = Math.max(0, th.offsetLeft - el.clientWidth / 2); } }}>
            <table className="tb xt-att" style={{ minWidth: 1100 }}>
              <thead><tr><th style={{ position: "sticky", left: 0, background: "var(--surface, #fff)", zIndex: 1 }}>Name</th>{days.map((d) => <th key={d}>{d}</th>)}<th className="r" style={{ position: "sticky", right: 0, background: "var(--surface, #fff)" }} title="Present days plus weekly offs: the days that are paid">Paid days</th></tr></thead>
              <tbody>{g.employees.map((e) => (
                <tr key={e.id}><td className="b" style={{ position: "sticky", left: 0, background: "var(--surface, #fff)", zIndex: 1 }}>{e.name}</td>
                  {days.map((d) => { const m = e.marks[String(d)] ?? ""; return <td key={d}><button type="button" className={`xt-mk ${m}`} disabled={!can || d > dayNo} aria-label={`${e.name}, ${d} ${monthName(month)}: ${NAME[m]}`} onClick={() => click(e, d, m)}>{m || "·"}</button></td>; })}
                  <td className="r b" style={{ position: "sticky", right: 0, background: "var(--surface, #fff)" }}>{e.total}</td></tr>
              ))}</tbody>
            </table>
          </div>
        )}
        <div className="xt-legend"><span><span className="xt-mk P">P</span>Present</span><span><span className="xt-mk L">L</span>Leave</span><span><span className="xt-mk H">H</span>Half day</span><span><span className="xt-mk W">W</span>Weekly off</span><span><span className="xt-mk A">A</span>Absent</span><span>Tap a day to choose what it was.</span></div>
      </Card>
      {s.can("team", "create") && <LinkCard />}
    </>
  );
}
