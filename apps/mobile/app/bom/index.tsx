import { useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad } from "../../lib/hooks";
import { rupees } from "../../lib/format";
import { filterBoms, type BomTab } from "../../lib/prod-logic";
import { Async, Chips, Empty, Field, Row, Screen } from "../../lib/ui";

/** Bill of materials: what goes into one batch of a finished item. */
export default function BomList() {
  const [tab, setTab] = useState<BomTab>("active");
  const [q, setQ] = useState("");
  const list = useLoad(() => api.get<BomRow[]>("/boms"));
  const fab = { label: "New bill of materials", href: "/bom/new" };
  return (
    <Screen title="Bill of materials" back="/menu" fab={fab} refresh={list}>
      <Field value={q} onChangeText={setQ} placeholder="Search item" returnKeyType="search" />
      <Chips value={tab} onChange={setTab} items={[{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "all", label: "All" }]} />
      <Async load={list}>{(rows) => {
        const shown = filterBoms(rows, tab, q);
        return shown.length === 0 ? <Empty title="No bill of materials here yet" hint="List what goes into one batch of a finished item." action={q ? undefined : fab} /> : (
          <>{shown.map((r, i) => <Row key={r.id} first={i === 0} href={`/bom/${r.id}`} title={r.name}
            sub={`Makes ${r.outputQty} ${r.unit} · ${r.lines.length === 0 ? "No materials" : r.lines.slice(0, 3).map((l) => l.component).join(", ") + (r.lines.length > 3 ? ` +${r.lines.length - 3}` : "")}`}
            right={rupees(r.cost)} rightSub={!r.active ? "Inactive" : r.makeBy === "jobwork" ? "job work" : "per batch"} />)}</>
        );
      }}</Async>
    </Screen>
  );
}
