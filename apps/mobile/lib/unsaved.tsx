import { useEffect, useRef, useState } from "react";
import { useNavigation, usePreventRemove } from "expo-router";
import { Sheet } from "./ui-sales";
import { Button, Txt, t } from "./ui";

/** Going back from an edit with changes asks first. `leave` goes on after a save without asking. Put `sheet` on the screen. */
export function useUnsaved(dirty: boolean) {
  const nav = useNavigation();
  const [off, setOff] = useState(false), [asked, setAsked] = useState(false);
  const next = useRef<(() => void) | null>(null);
  usePreventRemove(dirty && !off, ({ data }) => { next.current = () => nav.dispatch(data.action); setAsked(true); });
  useEffect(() => { if (off) { next.current?.(); next.current = null; } }, [off]);
  const leave = (then: () => void) => { next.current = then; setAsked(false); setOff(true); };
  const sheet = (
    <Sheet visible={asked} onClose={() => setAsked(false)}>
      <Txt size={18} weight="700">Leave without saving?</Txt>
      <Txt tone={t.muted}>The changes you made here are not saved yet.</Txt>
      <Button label="Keep editing" onPress={() => setAsked(false)} />
      <Button kind="danger" label="Leave without saving" onPress={() => { const go = next.current; if (go) leave(go); }} />
    </Sheet>
  );
  return { leave, sheet };
}
