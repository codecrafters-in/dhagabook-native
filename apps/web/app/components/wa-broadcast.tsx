import type { WhatsappBroadcast, WhatsappBroadcastCounts } from "@dhagabook/shared";

export const BC_LABEL: Record<WhatsappBroadcast["status"], string> = { draft: "Draft", scheduled: "Scheduled", sending: "Sending", done: "Done", cancelled: "Cancelled" };
export const BC_TONE = { draft: "grey", scheduled: "blue", sending: "yellow", done: "green", cancelled: "grey" } as const;

/** One bar: read / delivered / sent / failed / waiting, with a readable legend (never colour alone). */
export function CountsBar({ c, total }: { c: WhatsappBroadcastCounts; total: number }) {
  const t = Math.max(1, total);
  const parts: [string, number, string][] = [["Read", c.read, "#0B5CAD"], ["Delivered", c.delivered, "#2E8B6E"], ["Sent", c.sent, "#8FB9A8"], ["Failed", c.failed, "#B42318"], ["Waiting", c.queued, "#E3B341"], ["Skipped", c.skipped, "#B9C3BE"]];
  return (
    <div>
      <div className="bc-bar" role="img" aria-label={parts.map(([l, n]) => `${l} ${n}`).join(", ")}>{parts.map(([l, n, col]) => n > 0 && <span key={l} style={{ width: `${(n / t) * 100}%`, background: col }} />)}</div>
      <ul className="bc-leg">{parts.filter(([, n]) => n > 0).map(([l, n, col]) => <li key={l}><i style={{ background: col }} />{l} <b>{n}</b></li>)}</ul>
    </div>
  );
}
