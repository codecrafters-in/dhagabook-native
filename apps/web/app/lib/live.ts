import { useEffect } from "react";

/** Keeps a page fresh by itself: every few seconds while it is on the screen, and at once when it is opened again. One request at a time. */
export function useLive(load: () => Promise<unknown>, seconds: number) {
  useEffect(() => {
    let busy = false;
    const go = () => { if (busy || document.hidden) return; busy = true; void load().catch(() => undefined).finally(() => { busy = false; }); };
    const t = setInterval(go, seconds * 1000);
    document.addEventListener("visibilitychange", go); window.addEventListener("focus", go); window.addEventListener("online", go);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", go); window.removeEventListener("focus", go); window.removeEventListener("online", go); };
  }, [load, seconds]);
}
