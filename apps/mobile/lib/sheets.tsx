import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Modal, Platform, Pressable, View } from "react-native";
import { friendlyError } from "./errors";
import { Button, Field, Note, Txt, t } from "./ui";

function Sheet({ visible, onClose, children }: { visible: boolean; onClose: () => void; children: React.ReactNode }) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={{ flex: 1, justifyContent: "flex-end" }}>
        <Pressable accessibilityLabel="Close" onPress={onClose} style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" }} />
        <View style={{ backgroundColor: t.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 28, gap: 12, maxWidth: 520, width: "100%", alignSelf: "center" }}>{children}</View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

/** "Are you sure?" sheet for anything that cannot be undone. Runs `onConfirm`, shows its error in plain words, closes on success. */
export function ConfirmSheet({ visible, title, message, confirmLabel, danger = true, reason, onConfirm, onClose }: {
  visible: boolean; title: string; message?: string; confirmLabel: string; danger?: boolean;
  /** Ask why: `required` makes the button wait for at least 3 characters (what the API wants for bills and payments). */
  reason?: { label?: string; required?: boolean };
  onConfirm: (reason: string) => Promise<void>; onClose: () => void;
}) {
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { if (visible) { setWhy(""); setError(""); setBusy(false); } }, [visible]);
  const need = !!reason?.required && why.trim().length < 3;
  async function run() {
    setBusy(true); setError("");
    try { await onConfirm(why.trim()); onClose(); } catch (x) { setError(friendlyError(x)); } finally { setBusy(false); }
  }
  return (
    <Sheet visible={visible} onClose={busy ? () => undefined : onClose}>
      <Txt size={18} weight="700">{title}</Txt>
      {message ? <Txt tone={t.muted}>{message}</Txt> : null}
      {reason ? <Field label={reason.label ?? "Reason"} value={why} onChangeText={setWhy} autoCapitalize="sentences" placeholder={reason.required ? "At least 3 letters" : "Optional"} /> : null}
      {error ? <Note bad>{error}</Note> : null}
      <Button kind={danger ? "danger" : "primary"} label={confirmLabel} onPress={() => void run()} busy={busy} disabled={need} />
      <Button kind="ghost" label="Keep it" onPress={onClose} disabled={busy} />
    </Sheet>
  );
}

export interface SheetAction { label: string; onPress: () => void; danger?: boolean }

/** A list of actions in a bottom sheet (the "More" menu on a detail screen). */
export function ActionSheet({ visible, title, actions, onClose }: { visible: boolean; title?: string; actions: SheetAction[]; onClose: () => void }) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      {title ? <Txt size={13} weight="600" tone={t.muted}>{title}</Txt> : null}
      {actions.map((a) => <Button key={a.label} kind={a.danger ? "danger" : "ghost"} label={a.label} onPress={() => { onClose(); a.onPress(); }} />)}
      <Button kind="ghost" label="Close" onPress={onClose} />
    </Sheet>
  );
}

/** Message-only sheet (for example "this party has documents"). */
export function InfoSheet({ visible, title, message, onClose, action }: { visible: boolean; title: string; message: string; onClose: () => void; action?: { label: string; onPress: () => void } }) {
  return (
    <Sheet visible={visible} onClose={onClose}>
      <Txt size={18} weight="700">{title}</Txt>
      <Txt tone={t.muted}>{message}</Txt>
      {action ? <Button label={action.label} onPress={() => { onClose(); action.onPress(); }} /> : null}
      <Button kind="ghost" label="OK" onPress={onClose} />
    </Sheet>
  );
}
