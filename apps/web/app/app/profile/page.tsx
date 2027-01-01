"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { roleTitle, type SessionInfo } from "@dhagabook/shared";
import { auth } from "../../lib/api";
import { LANG_LABEL, useI18n, type Lang } from "../../lib/i18n";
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
  // Language is saved on the account, so it follows the person to every device.
  const [langErr, setLangErr] = useState("");
  const pickLang = async (l: Lang) => { setLangErr(""); try { await auth.updateMe({ language: l }); setLang(l); } catch { setLangErr("Could not save the language. Try again."); } };
  // Photo: a small JPG or PNG, kept on the account. Larger files are refused here so the page stays quick.
  const [photoErr, setPhotoErr] = useState(""), [photoBusy, setPhotoBusy] = useState(false);
  const photo = async (f: File | undefined) => {
    setPhotoErr("");
    if (!f) return;
    if (!["image/jpeg", "image/png"].includes(f.type)) return setPhotoErr("Use a JPG or PNG photo.");
    if (f.size > 200 * 1024) return setPhotoErr("That photo is over 200 KB. Choose a smaller one.");
    setPhotoBusy(true);
    try {
      const data = await new Promise<string>((ok, bad) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = () => bad(fr.error); fr.readAsDataURL(f); });
      await auth.updateMe({ avatar: data }); await s.reload();
    } catch { setPhotoErr("Could not save the photo. Try again."); } finally { setPhotoBusy(false); }
  };
  const removePhoto = async () => { setPhotoErr(""); setPhotoBusy(true); try { await auth.updateMe({ avatar: null }); await s.reload(); } catch { setPhotoErr("Could not remove the photo. Try again."); } finally { setPhotoBusy(false); } };
  const all = useSubmit(async () => { await auth.logOutAll(); r.replace("/login"); });
  const shown = name || (s.email.split("@")[0] ?? s.email);
  return (
    <>
      <PageHead title="My account" sub="Your own details and the devices you are signed in on" />
      <div className="mset">
        <Card title="Your details">
          <div className="mprof"><Avatar name={shown} src={s.avatar} /><div><strong style={{ fontSize: 18 }}>{shown}</strong><div className="sub">{roleTitle(s.team.role, s.team.roleName)} · {s.team.name}</div></div></div>
          <div className="flex" style={{ gap: 8, flexWrap: "wrap", margin: "8px 0 16px" }}>
            <label className="btn secondary sm" style={{ cursor: "pointer" }}>{photoBusy ? "Saving…" : s.avatar ? "Change photo" : "Add photo"}<input type="file" accept="image/jpeg,image/png" aria-label="Choose a profile photo" style={{ display: "none" }} disabled={photoBusy} onChange={(e) => { void photo(e.target.files?.[0]); e.target.value = ""; }} /></label>
            {s.avatar && <Btn kind="secondary" className="sm" busy={photoBusy} onClick={() => void removePhoto()}>Remove photo</Btn>}
            <span className="sub">JPG or PNG, up to 200 KB.</span>
          </div>
          <ErrorText>{photoErr}</ErrorText>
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
        <Card title="Language" sub="Menus, page titles and the main screen labels. Saved on your account, so it is the same on every device.">
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{(Object.keys(LANG_LABEL) as Lang[]).map((id) => <Btn key={id} kind={lang === id ? "primary" : "secondary"} onClick={() => void pickLang(id)}>{LANG_LABEL[id]}</Btn>)}</div>
          <ErrorText>{langErr}</ErrorText>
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
        <Card title="Delete account" sub="Removes your account for good, with any company you own and all its records.">
          <Link href="/delete-account" className="btn danger">Delete my account</Link>
        </Card>
      </div>
    </>
  );
}
