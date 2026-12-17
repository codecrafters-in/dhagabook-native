// The pages visited inside the app, so a "Customers" breadcrumb can take you back to the page you came from
// (an order, an invoice, a report) instead of always to the list. Browser Back and Forward keep it in step.
let trail: string[] = [];
let popped = false;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { popped = true; });

/** Call whenever the path changes. */
export function noteVisit(path: string): void {
  if (popped) {
    popped = false;
    const i = trail.lastIndexOf(path);
    if (i >= 0) trail = trail.slice(0, i + 1); else trail.push(path);
    return;
  }
  if (trail[trail.length - 1] !== path) trail.push(path);
  if (trail.length > 60) trail = trail.slice(-60);
}

/** The page visited just before `current`, or null when this is where the visit started. */
export function cameFrom(current: string): string | null {
  return trail.length >= 2 && trail[trail.length - 1] === current ? trail[trail.length - 2]! : null;
}
