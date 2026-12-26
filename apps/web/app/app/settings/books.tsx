"use client";
import { useEffect, useState } from "react";
import { teams } from "../../lib/api";
import { Btn, Card, Input, PageHead, SkelBlock } from "../../components/ds";
import { useSession } from "../session";

/** Owner only: show or hide the CH (second) book for the whole team. Nothing is deleted; switching it on again brings everything back. */
export function Books() {
  const s = useSession();
  const [on, setOn] = useState<boolean | null>(null), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  useEffect(() => { void teams.books(s.team.id).then((r) => { if (r.locked) window.location.replace("/app/settings"); else setOn(r.chEnabled); }, () => setErr("Could not load this setting.")); }, [s.team.id]);
  const owner = s.team.role === "owner";
  const [hasCode, setHasCode] = useState(false), [code, setCode] = useState("");
  useEffect(() => { void teams.books(s.team.id).then((r) => setHasCode(r.hasCode), () => undefined); }, [s.team.id]);
  const set = async (v: boolean) => {
    setBusy(true); setErr(undefined);
    try { const r = await teams.setBooks(s.team.id, { chEnabled: v, ...(hasCode ? { code } : {}) }); if (r.error) setErr(r.error); else { setOn(r.chEnabled); setCode(""); await s.reload(); } } catch { setErr("Could not save. Try again."); } finally { setBusy(false); }
  };
  return (
    <>
      <PageHead title="Books (CH)" sub="Keep a second CH book next to the GST book, or hide it for everyone" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card>
        {on === null ? <SkelBlock /> : (
          <div style={{ display: "grid", gap: 12, maxWidth: 560 }}>
            <p style={{ margin: 0 }}><b>{on ? "CH book is on" : "CH book is hidden"}</b></p>
            <p className="muted" style={{ margin: 0 }}>
              {on ? "Sales can be split between the GST bill and a CH bill, and members you allow can see the CH book, its reports and payments."
                : "Nobody in this team sees CH bills, the CH share on sales, CH payments or CH reports. Your CH records are kept safe and come back if you switch it on again."}
            </p>
            {hasCode && owner && <Input label="Code" type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} />}
            {err && <p className="err" role="alert">{err}</p>}
            {owner ? <div><Btn kind={on ? "secondary" : "primary"} busy={busy} onClick={() => void set(!on)}>{on ? "Hide CH for this team" : "Show CH for this team"}</Btn></div>
              : <p className="muted" style={{ margin: 0 }}>Only the owner can change this.</p>}
          </div>
        )}
      </Card>
    </>
  );
}
