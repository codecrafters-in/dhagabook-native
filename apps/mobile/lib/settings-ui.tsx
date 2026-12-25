import { useState, type ReactNode } from "react";
import type { Module, Prefs } from "@dhagabook/shared";
import { useAccess } from "./access";
import { api } from "./client";
import { friendlyError } from "./errors";
import { useLoad } from "./hooks";
import { Button, Note } from "./ui";

export type Msg = { bad: boolean; text: string } | null;
/** The parts every settings page is built from, so they all look and work the same: a line on top, cards, then what happened and Save. */
export const Intro = ({ children }: { children: ReactNode }) => <Note>{children}</Note>;
export const Told = ({ msg }: { msg: Msg }) => (msg ? <Note bad={msg.bad}>{msg.text}</Note> : null);

/** Whether this person may change it; when not, `SaveBar` says so in place of the button. */
export const useMayEdit = (m: Module = "settings"): boolean => useAccess().can(m, "edit");
export function SaveBar({ msg, busy, onSave, module }: { msg: Msg; busy: boolean; onSave: () => void; module?: Module }) {
  const may = useMayEdit(module);
  return <><Told msg={msg} />{may ? <Button label="Save changes" busy={busy} onPress={onSave} /> : <Note>You can look at this. Only the owner or a manager can change it.</Note>}</>;
}

/** One preference block: read it, change it on the screen, save it. */
export function usePref<K extends keyof Prefs>(section: K) {
  const load = useLoad(() => api.get<Prefs[K]>(`/prefs/${section}`), [section]), [draft, setDraft] = useState<Prefs[K] | null>(null), [busy, setBusy] = useState(false), [msg, setMsg] = useState<Msg>(null);
  const v = draft ?? load.data;
  const patch = (p: Partial<Prefs[K]>) => { if (v) { setMsg(null); setDraft({ ...v, ...p }); } };
  const save = async (next: Prefs[K] | null = v) => {
    if (!next) return false;
    setBusy(true); setMsg(null); setDraft(next);
    try { setDraft(await api.put<Prefs[K]>(`/prefs/${section}`, next)); setMsg({ bad: false, text: "Saved." }); return true; } catch (x) { setMsg({ bad: true, text: friendlyError(x) }); return false; } finally { setBusy(false); }
  };
  return { load, v, patch, save, busy, msg, setMsg, setDraft };
}
