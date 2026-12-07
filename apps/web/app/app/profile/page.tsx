"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { teams, auth } from "../../lib/api";
import { useI18n } from "../../lib/i18n";
import { Avatar, Btn, Card, Ico, Input, PageHead, Sel } from "../../components/ds";
import { TogRow } from "../../components/auth-misc";
import { useSubmit } from "../../components/use-form";
import { useSession } from "../session";

export default function Profile() {
  const s = useSession();
  const r = useRouter();
  const { lang, setLang } = useI18n();
  const [name, setName] = useState("");
  useEffect(() => { void teams.members(s.team.id).then((m) => setName(m.find((x) => x.userId === s.userId)?.name ?? "")); }, [s.team.id, s.userId]);
  const all = useSubmit(async () => { await auth.logOutAll(); r.replace("/login"); });
  const shown = name || (s.email.split("@")[0] ?? s.email);
  return (
    <>
      <PageHead title="My profile" sub="Your own sign-in details" />
      <div className="mset">
        <Card>
          <div className="mprof"><Avatar name={shown} /><div><strong style={{ fontSize: 18 }}>{shown}</strong><div className="sub">{s.team.role} · {s.team.name}</div></div></div>
          <div className="fgrid">
            <Input label="Name" value={name} readOnly />
            <Input label="Mobile" placeholder="Not saved yet" disabled />
            <Input label="Email" value={s.email} readOnly />
            <Sel label="Language" value={lang} onChange={(e) => setLang(e.target.value as typeof lang)}><option value="en">English</option><option value="hi">हिन्दी</option><option value="gu">ગુજરાતી</option><option value="ar">العربية</option></Sel>
          </div>
          <p className="mnote" style={{ margin: "12px 0" }}>Name and mobile cannot be edited yet. Language applies as soon as you pick it.</p>
          <div style={{ display: "flex", justifyContent: "flex-end" }}><Btn disabled>Save</Btn></div>
        </Card>
        <div className="stack">
          <Card title="Sign-in">
            <TogRow title="Ask for OTP on new device" />
            <TogRow title="Stay signed in on this computer" on />
            <p className="mnote">Sign-in options are not configurable yet.</p>
            <div style={{ marginTop: 12 }}><Btn kind="danger" block busy={all.busy} onClick={() => void all.submit()}><Ico n="logout" size={18} />Sign out of all devices</Btn></div>
          </Card>
          <Card title="Alerts for me">
            <TogRow title="Payment received" />
            <TogRow title="Low stock" />
            <TogRow title="Overdue reminders" />
            <p className="mnote">Alerts are not available yet.</p>
          </Card>
        </div>
      </div>
    </>
  );
}
