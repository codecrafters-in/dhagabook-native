import { planLines, type TeamSummary } from "@dhagabook/shared";

/** Above every page when the free or paid time is ending (owner) or has ended (everyone). */
export function PlanBar({ team }: { team: TeamSummary }) {
  const x = planLines(team);
  if (!x || !team.plan) return null;
  return (
    <div role="status" className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", background: x.bad ? "#FADDE1" : "#FFF1DC", color: "var(--color-text)", borderRadius: 12, padding: "12px 16px", marginBottom: 16 }}>
      <div><strong>{x.title}</strong><div style={{ fontSize: 14 }}>{x.text}</div></div>
      {team.role === "owner" && team.plan.url && <a className="btn sm" style={{ color: "#fff" }} href={team.plan.url} target="_blank" rel="noopener noreferrer">Renew</a>}
    </div>
  );
}
