"use client";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MyDay, PublicPunchPage } from "@dhagabook/shared";
import { api } from "../../lib/api";
import { Btn, Chip } from "../../components/ds";

type Tone = "green" | "yellow" | "grey" | "blue";
const STATUS: Record<string, [string, Tone]> = { not_in: ["Not punched in", "grey"], working: ["Working", "green"], on_break: ["On a break", "yellow"], out: ["Done for today", "blue"], leave: ["On leave today", "yellow"] };
const msg = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");

/** Public shop attendance page: choose your name, enter your PIN, take a selfie, tap what you are doing. No account. */
export default function PunchPage() {
  const { key } = useParams<{ key: string }>();
  const base = `/public/punch/${key}`;
  const [page, setPage] = useState<PublicPunchPage | null>(null), [bad, setBad] = useState(false);
  const [who, setWho] = useState(""), [pin, setPin] = useState(""), [day, setDay] = useState<MyDay | null>(null);
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false), [done, setDone] = useState<string>();
  const [camErr, setCamErr] = useState<string>();
  const video = useRef<HTMLVideoElement>(null), stream = useRef<MediaStream | null>(null);

  useEffect(() => { void api<PublicPunchPage>(base).then(setPage, () => setBad(true)); }, [base]);
  const stopCam = useCallback(() => { stream.current?.getTracks().forEach((t) => t.stop()); stream.current = null; }, []);
  useEffect(() => stopCam, [stopCam]);
  useEffect(() => {
    if (!day) return;
    setCamErr(undefined);
    navigator.mediaDevices?.getUserMedia({ video: { facingMode: "user", width: 480, height: 480 }, audio: false })
      .then((s) => { stream.current = s; if (video.current) { video.current.srcObject = s; void video.current.play(); } })
      .catch(() => setCamErr("Allow the camera to take your selfie. Attendance needs a photo."));
    return stopCam;
  }, [day === null, stopCam]);

  const check = async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setErr(undefined); setDone(undefined); try { setDay(await api<MyDay>(base, { body: { employeeId: who, ...(pin ? { pin } : {}) } })); } catch (x) { setErr(msg(x)); } finally { setBusy(false); } };
  const snap = () => {
    const v = video.current; if (!v || !v.videoWidth) return null;
    const c = document.createElement("canvas"), s = 240; c.width = s; c.height = Math.round((v.videoHeight / v.videoWidth) * s);
    c.getContext("2d")!.drawImage(v, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.6);
  };
  const go = async (kind: string) => {
    const photo = snap();
    if (!photo) { setErr("The camera is not ready. Allow it and try again."); return; }
    setBusy(true); setErr(undefined);
    try {
      const r = await api<MyDay>(base, { body: { employeeId: who, ...(pin ? { pin } : {}), kind, photo } });
      stopCam(); setDay(null); setPin(""); setWho("");
      setDone(`${r.employee.name}: ${kind === "in" ? "punched in" : kind === "out" ? "punched out" : kind === "break_start" ? "break started" : "break ended"} at ${r.events.at(-1)?.t ?? ""}.`);
    } catch (x) { setErr(msg(x)); } finally { setBusy(false); }
  };

  if (bad) return <main className="punch-pub"><h1>Attendance</h1><p role="alert">This attendance link is not active. Ask your manager for the new link.</p></main>;
  if (!page) return <main className="punch-pub" aria-busy="true"><h1>Attendance</h1></main>;
  const st = day ? STATUS[day.status]! : null;
  const needsPin = !!page.employees.find((e) => e.id === who)?.needsPin;
  return (
    <main className="punch-pub">
      <h1>{page.team}</h1>
      <p className="sub">Attendance</p>
      {done && <p className="ok" role="status">{done}</p>}
      {!day ? (
        <form onSubmit={check} className="stack" style={{ gap: 12 }}>
          <label className="pfld"><span>Your name</span>
            <select value={who} onChange={(e) => { setWho(e.target.value); setPin(""); }} required><option value="">Choose your name</option>{page.employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}</select></label>
          {needsPin && <label className="pfld"><span>Your PIN</span>
            <input type="password" inputMode="numeric" autoComplete="off" pattern="\d{4,6}" maxLength={6} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} required /></label>}
          {err && <p className="err" role="alert">{err}</p>}
          <Btn type="submit" busy={busy} disabled={!who || (needsPin && pin.length < 4)}>Continue</Btn>
        </form>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <p style={{ margin: 0 }}><b>{day.employee.name}</b> <Chip tone={st![1]}>{st![0]}</Chip></p>
          {day.inAt && <p className="sub" style={{ margin: 0 }}>In {day.inAt}{day.outAt ? ` · Out ${day.outAt}` : ""}</p>}
          <video ref={video} className="punch-cam" playsInline muted aria-label="Camera preview" />
          {camErr && <p className="err" role="alert">{camErr}</p>}
          {err && <p className="err" role="alert">{err}</p>}
          <div className="punch-btns">
            {day.status === "not_in" && <Btn busy={busy} disabled={!!camErr} onClick={() => void go("in")}>Punch in</Btn>}
            {day.status === "working" && <>{day.fixedBreakMin === 0 && <Btn kind="secondary" busy={busy} disabled={!!camErr} onClick={() => void go("break_start")}>Start break</Btn>}<Btn busy={busy} disabled={!!camErr} onClick={() => void go("out")}>Punch out</Btn></>}
            {day.status === "on_break" && <Btn busy={busy} disabled={!!camErr} onClick={() => void go("break_end")}>End break</Btn>}
            {(day.status === "out" || day.status === "leave") && <p className="sub" style={{ margin: 0 }}>{day.status === "out" ? "You are done for today." : "You are on approved leave today."}</p>}
          </div>
          {day.status === "working" && day.fixedBreakMin > 0 && <p className="sub" style={{ margin: 0 }}>Your {day.fixedBreakMin} minute break is fixed and taken off automatically. Just punch out when you finish.</p>}
          <Btn kind="secondary" onClick={() => { stopCam(); setDay(null); setPin(""); setErr(undefined); }}>Not me</Btn>
        </div>
      )}
    </main>
  );
}
