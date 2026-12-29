import { useState } from "react";
import { useLocalSearchParams } from "expo-router";
import type { FollowupRow } from "@dhagabook/shared";
import { useAccess } from "../../lib/access";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { Collections, Enquiries, Tasks } from "../../lib/cf-followups";
import { Async, Chips, Field, Screen } from "../../lib/ui";

type View = "collections" | "enquiries" | "tasks";

/** Who to call today: customers who owe (Collections), Enquiries, and your own Tasks. Same three views as web. */
export default function Followups() {
  const p = useLocalSearchParams<{ tab?: string }>();
  const dues = useAccess().can("reports", "view"); // who owes what comes from the reports
  const [pick, setView] = useState<View>(p.tab === "enquiries" ? "enquiries" : p.tab === "tasks" ? "tasks" : "collections"), view = pick === "collections" && !dues ? "enquiries" : pick;
  const [q, setQ] = useState("");
  const list = useLoad(() => api.get<FollowupRow[]>("/followups"));
  return (
    <Screen title="Follow-ups" refresh={list} fab={view === "tasks" ? { label: "Add follow-up", href: "/followups/new" } : undefined} top={<>
      <Chips value={view} onChange={(v) => { setView(v); setQ(""); }} items={[...(dues ? [{ value: "collections" as const, label: "Collections" }] : []), { value: "enquiries", label: "Enquiries" }, { value: "tasks", label: "Tasks" }]} />
      <Field value={q} onChangeText={setQ} placeholder={view === "collections" ? "Search customer" : view === "tasks" ? "Search party or about" : "Search name or phone"} returnKeyType="search" />
    </>}>
      {view === "enquiries" ? <Enquiries q={q} /> : (
        <Async load={list}>{(rows) => view === "collections" ? <Collections q={q} followups={rows} reload={list.reload} /> : <Tasks q={q} followups={rows} reload={list.reload} />}</Async>
      )}
    </Screen>
  );
}
