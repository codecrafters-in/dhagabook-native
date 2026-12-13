"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { SessionInfo } from "@dhagabook/shared";
import { auth } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { Avatar, Btn, Card, Chip, Ico, Input, PageHead, Tbl } from "../../components/ds";
import { ErrorText, Skeleton } from "../../components/ui";
import { useSubmit } from "../../components/use-form";
import { useSession } from "../session";

/** One place for the person: their own name and mobile, and the devices signed in to their account. */
export default function Profile() {
  const s = useSession();
  const r = useRouter();
  const [name, setName] = useState(""), [phone, setPhone] = useState(""), [saved, setSaved] = useState(false);
  const [list, setList] = useState<SessionInfo[] | null>(null), [allDev, setAllDev] = useState(false);
  useEffect(() => { void auth.me().then((m) => { setName(m.name ?? ""); setPhone(m.phone ?? ""); }); void auth.sessions().then(setList); }, []);
  const save = useSubmit(async () => { setSaved(false); await auth.updateMe({ name: name.trim(), phone: phone.trim() }); await s.reload(); setSaved(true); });
  const [oldPw, setOldPw] = useState(""), [newPw, setNewPw] = useState(""), [pwDone, setPwDone] = useState(false);
  const pw = useSubmit(async () => { setPwDone(false); await auth.changePassword({ oldPassword: oldPw, newPassword: newPw }); setOldPw(""); setNewPw(""); setPwDone(true); });
  const { lang, setLang } = useI18n();
  const all = useSubmit(async () => { await auth.logOutAll(); r.replace("/login"); });
  const shown = name || (s.email.split("@")[0] ?? s.email);
  return (
    <>
      <PageHead title="My account" sub="Your own details and the devices you are signed in on" />
      <div className="mset">
        <Card title="Your details">
          <div className="mprof"><Avatar name={shown} /><div><strong style={{ fontSize: 18 }}>{shown}</strong><div className="sub">{s.team.role} · {s.team.name}</div></div></div>
          <form onSubmit={(e) => { e.preventDefault(); void save.submit(); }}>
            <div className="fgrid">
              <Input label="Name" value={name} onChange={(e) => { setName(e.target.value); setSaved(false); }} />
              <Input label="Mobile" inputMode="tel" placeholder="Optional" value={phone} onChange={(e) => { setPhone(e.target.value); setSaved(false); }} />
              <Input label="Email" value={s.email} readOnly />
            </div>
            <ErrorText>{save.error}</ErrorText>
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, marginTop: 12 }}>
              {saved && <span role="status" className="sub">Saved</span>}
              <Btn type="submit" busy={save.busy} disabled={!name.trim()}>Save</Btn>
            </div>
          </form>
        </Card>
        <Card title="Language" sub="The menu words. Kept on this device; other screens are in English for now.">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{([["en", "English"], ["hi", "हिन्दी"], ["gu", "ગુજરાતી"]] as const).map(([id, label]) => <Btn key={id} kind={lang === id ? "primary" : "secondary"} onClick={() => setLang(id)}>{label}</Btn>)}</div>
        </Card>
        <Card title="Change password" sub="You stay signed in here; other devices are signed out.">
          <form onSubmit={(e) => { e.preventDefault(); void pw.submit(); }}>
            <div className="fgrid">
              <Input label="Current password" type="password" autoComplete="current-password" value={oldPw} onChange={(e) => { setOldPw(e.target.value); setPwDone(false); }} />
              <Input label="New password (10 or more characters)" type="password" autoComplete="new-password" value={newPw} onChange={(e) => { setNewPw(e.target.value); setPwDone(false); }} />
            </div>
            <ErrorText>{pw.error}</ErrorText>
            <div style={{ display: "flex", justifyContent: "flex-end", alignItems: "center", gap: 12, marginTop: 12 }}>
              {pwDone && <span role="status" className="sub">Password changed</span>}
              <Btn type="submit" busy={pw.busy} disabled={!oldPw || newPw.length < 10}>Change password</Btn>
            </div>
          </form>
        </Card>
        <Card title="Signed-in devices" sub="If you lost a phone or used a shared computer, sign out everywhere.">
          {!list ? <Skeleton h={60} /> : (
            <Tbl head={[{ label: "Device" }, { label: "Signed in" }, { label: "" }]} min={320}>
              {[...list].sort((a, b) => Number(b.current) - Number(a.current) || b.createdAt.localeCompare(a.createdAt)).slice(0, allDev ? undefined : 10).map((x) => <tr key={x.id}><td><strong>{x.device ?? "Unknown device"}</strong></td><td>{new Date(x.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}</td><td>{x.current ? <Chip>This device</Chip> : <Btn kind="secondary" className="sm" onClick={() => void auth.revokeSession(x.id).then(() => auth.sessions().then(setList))}>Sign out</Btn>}</td></tr>)}
            </Tbl>)}
          {list && list.length > 10 && !allDev && <div style={{ marginTop: 8 }}><Btn kind="secondary" onClick={() => setAllDev(true)}>Show all {list.length}</Btn></div>}
          <div style={{ marginTop: 12 }}><Btn kind="danger" block busy={all.busy} onClick={() => void all.submit()}><Ico n="logout" size={18} />Sign out of all devices</Btn></div>
        </Card>
      </div>
    </>
  );
}
