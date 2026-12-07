"use client";
/** Small pieces shared by the profile / notifications / subscription / WhatsApp / online-store pages. */
function Tog({ on, label }: { on?: boolean; label: string }) {
  return <span className={`mtog${on ? " on" : ""}`} role="switch" aria-checked={!!on} aria-disabled="true" aria-label={label} />;
}
export function TogRow({ title, sub, on }: { title: string; sub?: string; on?: boolean }) {
  return <div className="mrow"><span className="two"><strong>{title}</strong>{sub && <small>{sub}</small>}</span><Tog on={on} label={title} /></div>;
}
