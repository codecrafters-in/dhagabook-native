import { useState } from "react";
import type { JobWorkRow } from "@dhagabook/shared";
import { fmtQty } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { shortDate, todayIso } from "../../lib/format";
import { filterJobs, isLate, JOB_LABEL, JOB_TONE, type JobTab } from "../../lib/prod-logic";
import { Select } from "../../lib/ui-forms";
import { Async, Badge, Button, Chips, Empty, Field, Row, Screen, Txt, go, t } from "../../lib/ui";

/** Job work: fabric sent out for dyeing, printing or embroidery. */
export default function JobWork() {
  const today = todayIso();
  const [tab, setTab] = useState<JobTab>("with");
  const [q, setQ] = useState("");
  const [party, setParty] = useState("");
  const [work, setWork] = useState("");
  const [more, setMore] = useState(false);
  const list = useLoad(() => api.get<JobWorkRow[]>("/job-works"));
  const fab = { label: "Send for job work", href: "/jobwork/new" };
  return (
    <Screen title="Job work" back="/menu" fab={fab} refresh={list}>
      <Async load={list}>{(rows) => {
        const late = rows.filter((r) => isLate(r, today)).length;
        const shown = filterJobs(rows, tab, q, today, party, work);
        const parties = [...new Set(rows.map((r) => r.party))].sort();
        const works = [...new Set(rows.map((r) => r.workType))].sort();
        return (
          <>
            <Field value={q} onChangeText={setQ} placeholder="Search job or party" returnKeyType="search" />
            <Chips value={tab} onChange={setTab} items={[{ value: "with", label: "With party" }, { value: "late", label: `Overdue${late ? ` (${late})` : ""}` }, { value: "received", label: "Received" }, { value: "all", label: "All" }]} />
            <Button kind="ghost" label="ITC-04 report" onPress={() => go("/jobwork/itc04")} />
            <Button kind="ghost" label={more || party || work ? "Hide filters" : "Filters"} onPress={() => setMore(!more)} />
            {more || party || work ? (
              <>
                <Select label="Party" value={party} onChange={setParty} allowEmpty emptyLabel="All parties" placeholder="All parties" options={parties.map((p) => ({ value: p, label: p }))} />
                <Select label="Work type" value={work} onChange={setWork} allowEmpty emptyLabel="All work types" placeholder="All work types" options={works.map((p) => ({ value: p, label: p }))} />
              </>
            ) : null}
            {shown.length === 0 ? <Empty title="No job work here yet" hint="Send fabric out for dyeing, printing or embroidery." action={q || party || work ? undefined : fab} /> : shown.map((r, i) => {
              const u = r.materialUnit || "m";
              return (
                <Row key={r.id} first={i === 0} href={`/jobwork/${r.id}`} title={`${r.party} · ${r.workType}`}
                  sub={`${r.number} · Sent ${fmtQty(r.sentM)} ${u} · With party ${fmtQty(r.balanceM)} ${u}${r.dueDate ? ` · Due ${shortDate(r.dueDate)}` : ""}`}
                  right={<><Badge label={JOB_LABEL[r.status]} tone={JOB_TONE[r.status]} />{isLate(r, today) ? <Txt size={11} weight="700" tone={t.alert}>Overdue</Txt> : null}</>} />
              );
            })}
          </>
        );
      }}</Async>
    </Screen>
  );
}
