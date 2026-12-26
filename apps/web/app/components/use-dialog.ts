import { useEffect, useRef, type RefObject } from "react";

const CAN_FOCUS = "a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])";

/**
 * Keyboard and focus of a dialog: focus goes to its first field once, Tab stays inside, Escape closes, and focus goes back afterwards.
 * It runs once per opening. The caller's onClose is a new function on every keystroke; running again then would pull the cursor out of the box being typed in.
 */
export function useDialog(ref: RefObject<HTMLElement | null>, onClose: () => void, first: () => HTMLElement | null | undefined) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null, box = ref.current;
    first()?.focus();
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") close.current(); };
    const tab = (e: KeyboardEvent) => {
      if (e.key !== "Tab" || e.defaultPrevented) return;
      const all = [...box!.querySelectorAll<HTMLElement>(CAN_FOCUS)].filter((x) => x.getClientRects().length), end = e.shiftKey ? all[0] : all.at(-1);
      if (document.activeElement === end) { e.preventDefault(); (e.shiftKey ? all.at(-1) : all[0])?.focus(); }
    };
    document.addEventListener("keydown", esc); box?.addEventListener("keydown", tab);
    return () => { document.removeEventListener("keydown", esc); box?.removeEventListener("keydown", tab); prev?.focus?.(); };
  }, []);
}
