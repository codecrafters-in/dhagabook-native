"use client";
import { useCallback, useEffect, useState } from "react";
import { whatsappLink, whatsappNumber, type WhatsappStatus } from "@dhagabook/shared";
import { Btn, Card, Chip, Input, PageHead, SkelBlock } from "../../components/ds";
import { API_URL, whatsapp } from "../../lib/api";
import { useSession } from "../session";
import { errText, SaveBar, ToggleRow, usePref } from "./ui";

/** Connect the team's WhatsApp Business number (Meta Cloud API) so invoices go out as PDFs from the app itself. */
function Connection({ canEdit }: { canEdit: boolean }) {
  const s = useSession();
  const [st, setSt] = useState<WhatsappStatus | null>(null);
  const [f, setF] = useState({ phoneNumberId: "", token: "", wabaId: "", appSecret: "" });
  const [copied, setCopied] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState<string>(), [msg, setMsg] = useState<{ ok: boolean; t: string }>();
  const load = useCallback(() => { void whatsapp.status(s.team.id).then(setSt, (e) => setMsg({ ok: false, t: errText(e) })); }, [s.team.id]);
  useEffect(() => { load(); }, [load]);
  const run = async (what: string, fn: () => Promise<WhatsappStatus>, ok: string) => {
    setBusy(what); setMsg(undefined);
    try { setSt(await fn()); setMsg({ ok: true, t: ok }); } catch (e) { setMsg({ ok: false, t: errText(e) }); } finally { setBusy(undefined); }
  };
  if (!st) return <Card title="Connection"><SkelBlock /></Card>;
  return (
    <Card title="Connection" action={<Chip tone={st.connected ? "green" : "grey"}>{st.connected ? "Connected" : "Not connected"}</Chip>}>
      {msg && <p role={msg.ok ? "status" : "alert"} className={msg.ok ? "muted" : "set-err"} style={{ margin: 0 }}>{msg.t}</p>}
      {st.connected ? (
        <>
          <p style={{ margin: 0 }}>Sending from <strong>{st.displayNumber || "your business number"}</strong>{st.verifiedName ? ` (${st.verifiedName})` : ""}. Share, then WhatsApp, then Send PDF now sends the bill as a PDF from here.</p>
          <div className="set-g2">
            <Input label="Send a test message to" placeholder="Your own number, 98XXX XXXXX" value={to} onChange={(e) => setTo(e.target.value)} hint={whatsappNumber(to) ? `Goes to +${whatsappNumber(to)}` : "With or without +91"} />
            <div style={{ alignSelf: "end", display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Btn busy={busy === "test"} disabled={!canEdit || !whatsappNumber(to)} onClick={() => void run("test", () => whatsapp.test(s.team.id, to), "Test message sent. Check that phone's WhatsApp.")}>Send test message</Btn>
              <Btn kind="secondary" busy={busy === "off"} disabled={!canEdit} onClick={() => void run("off", () => whatsapp.disconnect(s.team.id), "Disconnected.")}>Disconnect</Btn>
            </div>
          </div>
          {st.webhook && (
            <div className="wa-hook" role="group" aria-label="Webhook for Meta">
              <h3>Receive replies and delivery ticks</h3>
              <p className="sub" style={{ margin: 0 }}>In your Meta app open WhatsApp, then Configuration. Under Webhook press Edit, paste these two values, press Verify and save, then subscribe to <b>messages</b>.</p>
              {[["Callback URL", `${API_URL}${st.webhook.path}`], ["Verify token", st.webhook.verifyToken]].map(([k, v]) => (
                <div className="wa-copy" key={k}><span>{k}</span><code>{v}</code><Btn kind="secondary" className="sm" onClick={() => { void navigator.clipboard?.writeText(v!); setCopied(k!); setTimeout(() => setCopied(""), 1500); }}>{copied === k ? "Copied" : "Copy"}</Btn></div>))}
              {st.webhook.secured ? <p className="ok" style={{ margin: 0 }}>App secret saved. Incoming events are checked against it.</p> : (
                <>
                  <p className="set-err" role="alert" style={{ margin: 0 }}>The app secret is not saved, so incoming messages are refused. Paste it from Meta app, Settings, Basic, App secret.</p>
                  <div className="set-g2"><Input label="App secret" type="password" autoComplete="off" value={f.appSecret} disabled={!canEdit} onChange={(e) => setF({ ...f, appSecret: e.target.value })} /><div style={{ alignSelf: "end" }}><Btn disabled={!canEdit || f.appSecret.trim().length < 8} busy={busy === "sec"} onClick={() => void run("sec", () => whatsapp.saveSecret(s.team.id, f.appSecret.trim()).then((r) => { setF({ ...f, appSecret: "" }); return r; }), "App secret saved.")}>Save app secret</Btn></div></div>
                </>)}
            </div>)}
        </>
      ) : (
        <>
          <ol className="sub" style={{ margin: 0, paddingInlineStart: 20, display: "grid", gap: 4 }}>
            <li>Open developers.facebook.com, create an app of type Business, and add the WhatsApp product.</li>
            <li>Open WhatsApp, then API Setup. Copy the <b>Phone number ID</b> shown under the From number.</li>
            <li>Make a token: Business settings, System users, add a system user, give it your app, and generate a token with the whatsapp_business_messaging permission. (For a first try, the 24-hour temporary token on API Setup also works.)</li>
            <li>While the number is in test mode, add your own phone under To, Manage phone number list.</li>
          </ol>
          <div className="set-g2">
            <Input label="Phone number ID" inputMode="numeric" placeholder="For example 109876543210987" value={f.phoneNumberId} disabled={!canEdit} onChange={(e) => setF({ ...f, phoneNumberId: e.target.value })} />
            <Input label="Access token" type="password" autoComplete="off" placeholder="Starts with EAA…" value={f.token} disabled={!canEdit} onChange={(e) => setF({ ...f, token: e.target.value })} hint="Saved encrypted. It is never shown again." />
          </div>
          <div className="set-g2">
            <Input label="WhatsApp Business Account ID (for templates)" inputMode="numeric" placeholder="Optional now, needed for templates" value={f.wabaId} disabled={!canEdit} onChange={(e) => setF({ ...f, wabaId: e.target.value })} />
            <Input label="App secret (to accept replies)" type="password" autoComplete="off" placeholder="Meta app, Settings, Basic" value={f.appSecret} disabled={!canEdit} onChange={(e) => setF({ ...f, appSecret: e.target.value })} hint="Saved encrypted. Without it incoming messages are refused." />
          </div>
          <div><Btn busy={busy === "on"} disabled={!canEdit || !f.phoneNumberId.trim() || f.token.trim().length < 20} onClick={() => void run("on", () => whatsapp.connect(s.team.id, { phoneNumberId: f.phoneNumberId, token: f.token, wabaId: f.wabaId || undefined, appSecret: f.appSecret || undefined }).then((r) => { setF({ phoneNumberId: "", token: "", wabaId: "", appSecret: "" }); return r; }), "Connected. Send a test message to check it.")}>Connect WhatsApp</Btn></div>
        </>
      )}
    </Card>
  );
}

export function WhatsApp() {
  const p = usePref("whatsapp");
  if (!p.v) return <Card><SkelBlock /></Card>;
  const v = p.v, off = !p.canEdit;
  return (
    <>
      <PageHead title="WhatsApp number" sub="Send invoices and reminders from your own number" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Connection canEdit={!off} />
      <Card title="Without connecting">
        <p className="sub" style={{ margin: 0 }}>Until a business number is connected, every WhatsApp button opens your own WhatsApp with the message typed, and you press Send.</p>
        <div className="set-g2"><Input label="Your WhatsApp number" placeholder="+91 98XXX XXXXX" value={v.number} disabled={off} onChange={(e) => p.patch({ number: e.target.value })} hint={whatsappNumber(v.number) ? `Opens chat with +${whatsappNumber(v.number)}` : "Type the number with or without +91"} />
          <div style={{ alignSelf: "end" }}><a className="btn soft" target="_blank" rel="noreferrer" aria-disabled={!whatsappNumber(v.number)} href={whatsappNumber(v.number) ? whatsappLink(v.number, "Test message from Dhagabook. WhatsApp is working.") : undefined}>Open a test chat</a></div></div>
      </Card>
      <Card title="When to send">
        <p className="muted" style={{ margin: "0 0 8px" }}>These choices are saved. Messages go out when you press Send on a bill or reminder; sending them on a schedule by themselves is not built yet.</p>
        <ToggleRow title="Send invoice when confirmed" on={v.sendOnConfirm} disabled={off} onChange={(x) => p.patch({ sendOnConfirm: x })} />
        <ToggleRow title="Remind before due date" sub={`${v.remindBeforeDays} days before`} on={v.remindBefore} disabled={off} onChange={(x) => p.patch({ remindBefore: x })} />
        <ToggleRow title="Remind when overdue" sub={`Every ${v.overdueEveryDays} days`} on={v.remindOverdue} disabled={off} onChange={(x) => p.patch({ remindOverdue: x })} />
        <ToggleRow title="Thank customer after payment" on={v.thankAfterPayment} disabled={off} onChange={(x) => p.patch({ thankAfterPayment: x })} />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
    </>
  );
}
