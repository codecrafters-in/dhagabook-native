import { useState } from "react";
import { View } from "react-native";
import { useAccess } from "../lib/access";
import type { Me } from "../lib/api";
import { PersonPhoto } from "../lib/avatar";
import { api } from "../lib/client";
import { friendlyError } from "../lib/errors";
import { useLoad } from "../lib/hooks";
import { pickPhoto } from "../lib/pick-file";
import { useSignOut } from "../lib/signout";
import { Actions, Async, Button, Card, Field, Note, Row, Screen, Txt, t } from "../lib/ui";

/** Who is signed in: photo, name and mobile number (the same profile as the web app), the team, and sign out. */
export default function Profile() {
  const load = useLoad(async () => { const [me, teams] = await Promise.all([api.me(), api.teams()]); return { me, teams }; }), a = useAccess(), out = useSignOut();
  return (
    <Screen title="My profile" refresh={load}>
      <Async load={load}>{({ me, teams }) => (
        <>
          <Edit key={me.userId} me={me} onSaved={load.reload} />
          <Card title="Team">
            <Row first title={a.teamName || "Current team"} sub={a.roleName} right="Current" />
            {teams.length > 1 ? <Row title="Switch team" sub={`${teams.length} teams`} href="/teams" /> : null}
            {a.can("team", "view") ? <Row title="Team members and roles" sub="Settings" href="/settings?section=users" /> : null}
          </Card>
          <Button kind="ghost" label="Sign out" onPress={out.ask} />
          {out.sheet}
          <Card title="Delete account">
            <Row first title="Delete my account" sub="Removes your account and your data for good" href="/delete-account" />
          </Card>
        </>
      )}</Async>
    </Screen>
  );
}

function Edit({ me, onSaved }: { me: Me; onSaved: () => void }) {
  const [name, setName] = useState(me.name ?? ""), [phone, setPhone] = useState(me.phone ?? ""), [busy, setBusy] = useState(""), [msg, setMsg] = useState<{ bad: boolean; text: string } | null>(null);
  const save = async (what: string, body: Partial<Pick<Me, "name" | "phone" | "avatar">>, done: string) => { setBusy(what); setMsg(null); try { await api.updateMe(body); onSaved(); setMsg({ bad: false, text: done }); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); } finally { setBusy(""); } };
  const photo = async () => { try { const f = await pickPhoto("gallery", 320); if (f) await save("photo", { avatar: `data:${f.mime};base64,${f.base64}` }, "Photo saved."); } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); } };
  return (
    <>
      <View style={{ alignItems: "center", gap: 6 }}>
        <PersonPhoto name={me.name || me.email} uri={me.avatar} size={96} />
        <Txt size={20} weight="700">{me.name || me.email.split("@")[0]}</Txt>
        <Txt tone={t.muted}>{me.email}</Txt>
      </View>
      <Actions>
        <Button kind="ghost" label={me.avatar ? "Change photo" : "Add photo"} busy={busy === "photo"} onPress={() => void photo()} />
        {me.avatar ? <Button kind="ghost" label="Remove photo" disabled={!!busy} onPress={() => void save("gone", { avatar: null }, "Photo removed.")} /> : null}
      </Actions>
      <Card title="Your details">
        <Field label="Name" value={name} onChangeText={setName} maxLength={100} autoCapitalize="words" />
        <Field label="Mobile number" value={phone} onChangeText={setPhone} maxLength={20} keyboardType="phone-pad" />
        {msg ? <Note bad={msg.bad}>{msg.text}</Note> : null}
        <Button label="Save" busy={busy === "save"} disabled={!name.trim() || (name.trim() === (me.name ?? "") && phone.trim() === (me.phone ?? ""))} onPress={() => void save("save", { name: name.trim(), phone: phone.trim() }, "Saved.")} />
      </Card>
    </>
  );
}
