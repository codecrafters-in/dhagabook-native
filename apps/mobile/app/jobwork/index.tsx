import { useState } from "react";
import type { JobWorkRow } from "@dhagabook/shared";
import { fmtQty } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad, useSlice } from "../../lib/hooks";
import { shortDate, todayIso } from "../../lib/format";
import { filterJobs, isLate, JOB_LABEL, JOB_TONE, type JobTab } from "../../lib/prod-logic";
import { Select } from "../../lib/ui-forms";
import { FilterSheet, ListScreen } from "../../lib/list";
import { Badge, Row, Txt, go, t } from "../../lib/ui";

const NOUN = ["job", "jobs"] as const;

/** Job work: fabric sent out for dyeing, printing or embroidery. */
export default function JobWork() {
  const today = todayIso();
  const [tab, setTab] = useState<JobTab>("with");
  const [q, setQ] = useState("");
  const [party, setParty] = useState("");
  const [work, setWork] = useState("");
  const [sheet, setSheet] = useState(false);
  const list = useLoad(() => api.get<JobWorkRow[]>("/job-works"));
  const all = list.data ?? [], late = all.filter((r) => isLate(r, today)).length;
  const { rows, pages } = useSlice(filterJobs(all, tab, q, today, party, work), [tab, q, party, work]);
  const names = (xs: string[]) => [...new Set(xs)].sort().map((p) => ({ value: p, label: p }));
  const active = [party, work].filter(Boolean).length;
  return (
    <ListScreen archive="job_work" title="Job work" add={{ label: "Send for job work", href: "/jobwork/new" }} load={list} pages={pages} noun={NOUN}
      search={{ value: q, onChange: setQ, placeholder: "Search job or party", onFilters: () => setSheet(true), active }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "with", label: "With party" }, { value: "late", label: `Overdue${late ? ` (${late})` : ""}` }, { value: "received", label: "Received" }, { value: "all", label: "All" }] }}
      tags={[...(party ? [{ label: party, clear: () => setParty("") }] : []), ...(work ? [{ label: work, clear: () => setWork("") }] : [])]}
      summary={<Row title="ITC-04 report" sub="Goods sent and received, for GST" onPress={() => go("/jobwork/itc04")} next />}
      empty={{ narrowed: all.length > 0, title: "No job work yet", hint: "Send fabric out for dyeing, printing or embroidery." }}
      sheets={(
        <FilterSheet visible={sheet} onClose={() => setSheet(false)} active={active} onClear={() => { setParty(""); setWork(""); }} pages={pages} busy={!list.data} noun={NOUN}>
          <Select label="Party" value={party} onChange={setParty} allowEmpty emptyLabel="All parties" placeholder="All parties" options={names(all.map((r) => r.party))} />
          <Select label="Work type" value={work} onChange={setWork} allowEmpty emptyLabel="All work types" placeholder="All work types" options={names(all.map((r) => r.workType))} />
        </FilterSheet>
      )}>
      {rows.map((r) => {
        const u = r.materialUnit || "m";
        return (
          <Row key={r.id} href={`/jobwork/${r.id}`} title={`${r.party} · ${r.workType}`}
            sub={`${r.number}${r.planNumber ? ` for ${r.planNumber}` : ""} · Sent ${fmtQty(r.sentM)} ${u} · With party ${fmtQty(r.balanceM)} ${u}${r.dueDate ? ` · Due ${shortDate(r.dueDate)}` : ""}`}
            right={<><Badge label={JOB_LABEL[r.status]} tone={JOB_TONE[r.status]} />{isLate(r, today) ? <Txt size={11} weight="700" tone={t.alert}>Overdue</Txt> : null}</>} />
        );
      })}
    </ListScreen>
  );
}
