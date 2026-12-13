import { useEffect } from "react";

/**
 * While `dirty` is true the browser asks before the tab is closed or reloaded, and clicking a link inside the app asks too,
 * so a half-filled form is not lost by accident. Saving navigates in code (not by link), so it is never interrupted.
 */
export function useLeaveGuard(dirty: boolean) {
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    const click = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin || (url.pathname === window.location.pathname && url.search === window.location.search)) return;
      if (!window.confirm("You have not saved this yet. Leave this page and lose what you typed?")) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener("beforeunload", h);
    document.addEventListener("click", click, true);
    return () => { window.removeEventListener("beforeunload", h); document.removeEventListener("click", click, true); };
  }, [dirty]);
}
