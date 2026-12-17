import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { FollowupRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { Collections, Enquiries, Tasks } from "../../lib/cf-followups";
import { Async, Chips, Screen } from "../../lib/ui";

type View = "collections" | "enquiries" | "tasks";

/** Who to call today: customers who owe (Collections), Enquiries, and your own Tasks. Same three views as web. */
export default function Followups() {
  const p = useLocalSearchParams<{ tab?: string }>();
  const [view, setView] = useState<View>(p.tab === "enquiries" ? "enquiries" : p.tab === "tasks" ? "tasks" : "collections");
  const list = useLoad(() => api.get<FollowupRow[]>("/followups"));
  return (
    <Screen title="Follow-ups" back="/menu" refresh={list} fab={view === "tasks" ? { label: "Add follow-up", href: "/followups/new" } : undefined}>
      <Chips value={view} onChange={setView} items={[{ value: "collections", label: "Collections" }, { value: "enquiries", label: "Enquiries" }, { value: "tasks", label: "Tasks" }]} />
      {view === "enquiries" ? <Enquiries /> : (
        <Async load={list}>{(rows) => view === "collections" ? <Collections followups={rows} reload={list.reload} /> : <Tasks followups={rows} reload={list.reload} />}</Async>
      )}
    </Screen>
  );
}
