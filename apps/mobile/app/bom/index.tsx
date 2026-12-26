import { useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { api } from "../../lib/client";
import { useLoad, useSlice } from "../../lib/hooks";
import { rupees } from "../../lib/format";
import { filterBoms, type BomTab } from "../../lib/prod-logic";
import { ListScreen } from "../../lib/list";
import { Row } from "../../lib/ui";

/** Bill of materials: what goes into one batch of a finished item. */
export default function BomList() {
  const [tab, setTab] = useState<BomTab>("active");
  const [q, setQ] = useState("");
  const list = useLoad(() => api.get<BomRow[]>("/boms"));
  const all = list.data ?? [];
  const { rows, pages } = useSlice(filterBoms(all, tab, q), [tab, q]);
  return (
    <ListScreen archive="bom" title="Bill of materials" add={{ label: "New bill of materials", href: "/bom/new" }} load={list} pages={pages} noun={["item", "items"]}
      search={{ value: q, onChange: setQ, placeholder: "Search item" }}
      chips={{ value: tab, onChange: setTab, items: [{ value: "active", label: "Active" }, { value: "inactive", label: "Inactive" }, { value: "all", label: "All" }] }}
      empty={{ narrowed: all.length > 0, title: "No bill of materials yet", hint: "List what goes into one batch of a finished item." }}>
      {rows.map((r) => <Row key={r.id} href={`/bom/${r.id}`} title={r.name}
        sub={`Makes ${r.outputQty} ${r.unit} · ${r.lines.length === 0 ? "No materials" : r.lines.slice(0, 3).map((l) => l.component).join(", ") + (r.lines.length > 3 ? ` +${r.lines.length - 3}` : "")}`}
        right={rupees(r.cost)} rightSub={!r.active ? "Inactive" : r.makeBy === "jobwork" ? "job work" : "per batch"} />)}
    </ListScreen>
  );
}
