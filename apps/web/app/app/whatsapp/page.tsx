"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WhatsappHealth, WhatsappStatus, WhatsappUsage } from "@dhagabook/shared";
import { whatsapp } from "../../lib/api";
import { Btn, Card, Chip, Input, Kpi, LinkBtn, PageHead, SkelBlock } from "../../components/ds";
import { useSession } from "../session";

export default function WhatsApp() {
  const s = useSession(), tid = s.team.id;
  const [st, setSt] = useState<WhatsappStatus | null>(null), [hl, setHl] = useState<WhatsappHealth | null>(null), [us, setUs] = useState<WhatsappUsage | null>(null);
  const [lim, setLim] = useState({ perMinute: "", dailyCap: "" }), [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  useEffect(() => { void whatsapp.status(tid).then(setSt, () => setSt({ connected: false, displayNumber: "", verifiedName: "", sentThisMonth: 0, receivedThisMonth: 0, webhook: null, recent: [] })); }, [tid]);
  useEffect(() => {
    if (!st?.connected) return;
    void whatsapp.health(tid).then(setHl, () => setHl(null));
    void whatsapp.usage(tid).then((u) => { setUs(u); setLim({ perMinute: String(u.perMinute), dailyCap: String(u.dailyCap) }); }, () => undefined);
  }, [st?.connected, tid]);
  async function save() {
    setBusy(true); setMsg(null);
    try { const u = await whatsapp.setLimits(tid, { perMinute: Number(lim.perMinute), dailyCap: Number(lim.dailyCap) }); setUs(u); setMsg({ ok: true, text: "Limits saved." }); }
    catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not save" }); } finally { setBusy(false); }
  }
  const edit = s.can("settings", "edit");
  const q = hl?.quality;
  return (
    <>
      <PageHead title="WhatsApp" sub="Send bills, reminders and offers from your own number with approved templates">
        <LinkBtn kind="secondary" href="/app/settings/whatsapp">{st?.connected ? "Connection settings" : "Connect WhatsApp"}</LinkBtn>
      </PageHead>
      <div className="kpis">
        <Kpi tone="green" label="Business number" value={st?.connected ? <Chip tone="green">Connected</Chip> : <Chip tone="grey">Not connected</Chip>} note={st?.connected ? st.displayNumber : "Connect to start sending"} />
        <Kpi tone="blue" label="Sent this month" value={String(st?.sentThisMonth ?? 0)} note="Messages that left your number" />
        <Kpi tone="red" label="Failed (7 days)" value={String(hl?.stats.failed ?? 0)} note={hl ? "See the reason in Message log" : ""} />
        <Kpi tone="purple" label="Number quality" value={q ? <Chip tone={q === "GREEN" ? "green" : q === "YELLOW" ? "yellow" : q === "RED" ? "red" : "grey"}>{q === "GREEN" ? "Good" : q === "YELLOW" ? "Medium" : q === "RED" ? "Poor" : "Not known"}</Chip> : "…"} note={hl?.tierLabel ? `Meta allows ${hl.tierLabel}` : ""} />
      </div>
      {st?.connected && (
        <ul className="wa-nav" aria-label="WhatsApp tools">
          {([["/app/whatsapp/templates", "Templates", "Import from Meta, edit and send"], ["/app/whatsapp/log", "Message log", "Every message, customer and failure reason"], ["/app/whatsapp/broadcast", "Broadcasts", "One message to many customers"], ["/app/whatsapp/automation", "Automatic messages", "Bills, payments, reminders"]] as const).map(([h, t, d]) => (
            <li key={h}><Link href={h} className="wa-navc"><b>{t}</b><span>{d}</span></Link></li>))}
        </ul>)}
      {st?.connected && (
        <div className="wa-two">
          <Card title="Sending limits" sub="Slow, steady sending keeps your number safe with Meta. Messages over a limit wait and go out automatically.">
            {!us ? <SkelBlock lines={3} /> : (
              <>
                <div className="wa-health">
                  <div><small>Last minute</small><b>{us.sentLastMinute} / {us.perMinute}</b></div>
                  <div><small>Customers in 24 hours</small><b>{us.customersToday} / {us.effectiveCap}</b></div>
                  <div><small>Meta allows</small><b>{us.tierPerDay ? `${us.tierPerDay.toLocaleString("en-IN")} a day` : "Not known yet"}</b></div>
                </div>
                {edit && (
                  <div className="fgrid" style={{ marginTop: 12 }}>
                    <Input label="Messages a minute" type="number" min={1} max={80} value={lim.perMinute} onChange={(e) => setLim({ ...lim, perMinute: e.target.value })} hint="20 is safe. Meta allows up to 80 a second." />
                    <Input label="Customers a day (your cap)" type="number" min={1} value={lim.dailyCap} onChange={(e) => setLim({ ...lim, dailyCap: e.target.value })} hint="The lower of this and Meta's limit is used." />
                  </div>)}
                {msg && <p className={msg.ok ? "wa-ok" : "err"} role="alert">{msg.text}</p>}
                {edit && <div className="wa-actions"><Btn busy={busy} onClick={() => void save()}>Save limits</Btn></div>}
              </>)}
          </Card>
          <Card title="Meta's rules we follow" sub="Built in, nothing to set up">
            <ul className="wa-rules">
              <li>Only approved templates are sent, so there are no surprise messages.</li>
              <li>Marketing messages pause by themselves if Meta rates your number Poor.</li>
              <li>Customers who reply STOP are skipped in broadcasts and automatic messages.</li>
              <li>Each message and its result is kept in the Message log, with the reason if it failed.</li>
            </ul>
            {hl?.error && <p className="err" role="alert">{hl.error}</p>}
          </Card>
        </div>)}
    </>
  );
}
