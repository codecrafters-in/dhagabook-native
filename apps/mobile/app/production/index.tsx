import { useState } from "react";
import type { PlanRow, PlanSuggestion } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad, useSlice } from "../../lib/hooks";
import { shortDate } from "../../lib/format";
import { filterPlans, PLAN_LABEL, PLAN_TONE, type PlanTab } from "../../lib/prod-logic";
import { ListScreen, Stats } from "../../lib/list";
import { Badge, Card, Row, Txt, go, t } from "../../lib/ui";

const KPI = [["planned", "Planned"], ["in_progress", "Making"], ["done", "Done"]] as const;

/** Production: what to make, how much and by when. */
export default function Production() {
  const [tab, setTab] = useState<PlanTab>("open");
  const [q, setQ] = useState("");
  const plans = useLoad(() => api.get<PlanRow[]>("/production-plans"));
  const sug = useLoad(() => api.get<PlanSuggestion[]>("/production-suggestions").catch(() => [] as PlanSuggestion[]));
  const all = plans.data ?? [];
  const { rows, pages } = useSlice(filterPlans(all, tab, q), [tab, q]);
  return (
    <ListScreen archive="plan" title="Production" add={{ label: "New production", href: "/production/new" }} load={plans} pages={pages} noun={["order", "orders"]}
      search={{ value: q, onChange: setQ, placeholder: "Search order or item" }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "open", label: "Open" }, { value: "done", label: "Done" }, { value: "all", label: "All" }] }}
      summary={plans.data ? (
        <>
            <Stats items={KPI.map(([st, label]) => ({ label, value: String(all.filter((r) => r.status === st).length) }))} />
            {(sug.data?.length ?? 0) > 0 ? (
              <Card title="Suggested to make">
                <Txt size={12} tone={t.muted}>Products that are out of stock or low.</Txt>
                {sug.data!.map((x, i) => {
                  const short = x.components.filter((c) => c.short);
                  return <Row key={x.bomId} first={i === 0} title={x.item} sub={`${x.reason === "out" ? "Out of stock" : `Low: ${x.onHand} left, alert at ${x.alertBelow}`}${x.openQty > 0 ? ` · ${x.openQty} already being made` : ""} · ${short.length ? `Short of ${short.map((c) => c.name).join(", ")}` : x.components.length ? "Materials in stock" : "No materials listed"}`}
                    right={<><Txt size={13} weight="700">Make {x.suggestQty}</Txt><Txt size={13} weight="700" tone={t.primary}>Start</Txt></>}
                    onPress={() => go(`/production/new?bomId=${x.bomId}&variantId=${x.variantId}&item=${encodeURIComponent(x.item)}&qty=${x.suggestQty}`)} />;
                })}
              </Card>
            ) : null}
        </>
      ) : null}
      empty={{ narrowed: all.length > 0, title: "No production orders yet", hint: "Say what to make and by when." }}>
      {rows.map((r) => (
        <Row key={r.id} href={`/production/${r.id}`} title={r.item} sub={`${r.number} · Qty ${r.qty}${r.dueDate ? ` · Due ${shortDate(r.dueDate)}` : ""}${r.status === "done" && !r.stockPosted ? " · Stock not updated" : ""}`}
          right={<Badge label={PLAN_LABEL[r.status]} tone={PLAN_TONE[r.status]} />} />
      ))}
    </ListScreen>
  );
}
