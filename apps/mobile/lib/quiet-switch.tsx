import { useState } from "react";
import { Pressable, View } from "react-native";
import { router, type Href } from "expo-router";
import type { BooksState } from "@dhagabook/shared";
import { refreshAccess, useAccess } from "./access";
import { patchCart } from "./cart";
import { api } from "./client";
import { friendlyError } from "./errors";
import { codeProblem } from "./quiet-switch-logic";
import { SheetFrame } from "./ui-forms";
import { Button, Note, PasswordField, Txt, t } from "./ui";

/**
 * The owner's switch for the cash book (CH), the same one as on the web (there: hold the logo). Here: hold your own photo in the side menu for two
 * seconds. The code is asked every time, and the change is for the whole team. Nothing is deleted.
 */
export function useQuietSwitch(onDone: () => void) {
  const owner = useAccess().role === "owner";
  const [ask, setAsk] = useState<BooksState | null>(null), [f, setF] = useState({ code: "", again: "", next: "" });
  const [change, setChange] = useState(false), [err, setErr] = useState(""), [busy, setBusy] = useState(false);
  const open = async () => { try { const b = await api.get<BooksState>("/books"); if (b.locked) return; setF({ code: "", again: "", next: "" }); setChange(false); setErr(""); setAsk(b); } catch { /* offline: nothing opens, as on web */ } };
  const save = async () => {
    if (!ask || busy) return;
    const bad = codeProblem({ hasCode: ask.hasCode, change, ...f });
    if (bad) return setErr(bad);
    setBusy(true); setErr("");
    try {
      const r = await api.put<BooksState>("/books", !ask.hasCode ? { chEnabled: !ask.chEnabled, newCode: f.code } : change ? { code: f.code, newCode: f.next } : { chEnabled: !ask.chEnabled, code: f.code });
      if (r.error) return setErr(r.error);
      setAsk(null);
      if (change) return;
      if (!r.chEnabled) patchCart({ chBook: false, chPercent: "" });
      await refreshAccess(); onDone();
      if (router.canDismiss()) router.dismissAll(); // pages opened before the change are read again
      router.replace("/home" as Href);
    } catch (x) { setErr(friendlyError(x)); } finally { setBusy(false); }
  };
  const sheet = (
    <SheetFrame visible={!!ask} title={ask?.hasCode ? (change ? "Change code" : "Enter code") : "Set a code"} onClose={() => setAsk(null)}
      footer={<View style={{ gap: 8 }}>{err ? <Note bad>{err}</Note> : null}<Button label="OK" busy={busy} onPress={() => void save()} /></View>}>
      <PasswordField label={ask?.hasCode ? (change ? "Current code" : "Code") : "New code"} value={f.code} onChangeText={(code) => setF({ ...f, code })} maxLength={40} autoComplete="off" />
      {ask && !ask.hasCode ? <PasswordField label="Type it again" value={f.again} onChangeText={(again) => setF({ ...f, again })} maxLength={40} autoComplete="off" /> : null}
      {change ? <PasswordField label="New code" value={f.next} onChangeText={(next) => setF({ ...f, next })} maxLength={40} autoComplete="off" /> : null}
      {ask?.hasCode && !change ? <Pressable accessibilityRole="button" onPress={() => { setChange(true); setErr(""); }} style={{ minHeight: 44, justifyContent: "center" }}><Txt size={14} weight="600" tone={t.primary}>Change code</Txt></Pressable> : null}
    </SheetFrame>
  );
  return { hold: owner ? () => void open() : undefined, sheet };
}
