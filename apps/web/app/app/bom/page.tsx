"use client";
import { ArchiveRows, useArchive } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { BomRow } from "@dhagabook/shared";
import { Btn, Card, Chip, Empty, PageHead, TabsBar, Tbl, ListSkel, ListToolbar } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { CheckAll, CheckRow, Err, ExportPrint, ReasonDialog, RowMenu, OpenName, openOnClick, errMsg, exportRows, rs, useLoad, useSelection } from "../_ext/ui";

type Tab = "active" | "inactive" | "all";

export default function Bom() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => production.boms(s.team.id), [s.team.id]);
  const [tab, setTab] = useState<Tab>("active"), [q, setQ] = useState("");
  const { sel, toggle, all, clear } = useSelection();
  const router = useRouter();
  const [drop, setDrop] = useState<BomRow | null>(null), [bulk, setBulk] = useState<BomRow[] | null>(null), [msg, setMsg] = useState<string>();
  /** Old links from Production or Job work (?new=<product>): the form is a page now. */
  useEffect(() => { const q = new URLSearchParams(window.location.search), id = q.get("new"); if (id) router.replace(`/app/bom/new?variant=${id}&label=${encodeURIComponent(q.get("label") ?? "")}&back=${q.get("back") ?? ""}`); }, [router]);
  const shown = useMemo(() => (data ?? []).filter((r) => (tab === "all" || (tab === "active") === r.active) && (!q || r.name.toLowerCase().includes(q.toLowerCase()))), [data, tab, q]);
  const picked = shown.filter((r) => sel.has(r.id));
  const setActive = (rows: BomRow[], active: boolean) => { setMsg(undefined); void Promise.all(rows.map((r) => production.setBom(s.team.id, r.id, { active }))).then(() => { clear(); void reload(); }, (e) => setMsg(errMsg(e))); };
  const arc = useArchive("bom", reload);
  return (
    <>
      <PageHead title="Bill of materials" sub="What goes into one batch of a finished item" primary={{ label: "New bill of materials", onClick: () => router.push("/app/bom/new"), hidden: !s.can("production", "create") }} />
      <Err>{error ?? msg}</Err>
      <TabsBar items={[{ id: "active", label: "Active" }, { id: "inactive", label: "Inactive" }, { id: "all", label: "All" }]} value={tab} onChange={(v) => setTab(v as Tab)} />
      <ListToolbar archive={arc} search={{ value: q, onChange: setQ, placeholder: "Search item" }} active={0}
        actions={picked.length > 0 ? (
          <>
            <b className="ltb-n">{picked.length} selected</b>
            {s.can("production", "edit") && picked.length === 1 && <Btn kind="secondary" onClick={() => router.push(`/app/bom/${picked[0]!.id}/edit`)}>Edit</Btn>}
            {s.can("production", "edit") && picked.some((r) => r.active) && <Btn kind="secondary" onClick={() => setActive(picked.filter((r) => r.active), false)}>Make inactive</Btn>}
            {s.can("production", "edit") && picked.some((r) => !r.active) && <Btn kind="secondary" onClick={() => setActive(picked.filter((r) => !r.active), true)}>Make active</Btn>}
            <Btn kind="secondary" onClick={() => exportRows("bom.csv", ["Item", "Makes", "Unit", "Components", "Cost per batch"], picked.map((r) => [r.name, r.outputQty, r.unit, r.lines.length, r.cost]))}>Download</Btn>
            {s.can("production", "delete") && <Btn kind="danger" onClick={() => setBulk(picked)}>Delete</Btn>}
            <Btn kind="secondary" onClick={clear}>Clear</Btn>
          </>
        ) : <ExportPrint onExport={() => exportRows("bom.csv", ["Item", "Makes", "Unit", "Components", "Cost per batch"], shown.map((r) => [r.name, r.outputQty, r.unit, r.lines.length, r.cost]))} />} />
      {arc.on ? <ArchiveRows a={arc} q={q} /> : <>
      {!data && !error ? <ListSkel cols={[4,24,10,24,14,10]} /> : shown.length === 0 ? <Card><Empty icon="layers" add={{ label: "Make a bill of materials", onClick: () => router.push("/app/bom/new"), hidden: !!q || !s.can("production", "create") }}>{q ? "Nothing matches this search." : "No bill of materials here yet."}</Empty></Card> : (
        <Tbl cards min={760} head={[{ label: <CheckAll ids={shown.map((r) => r.id)} sel={sel} all={all} />, w: 44 }, { label: "Item" }, { label: "Makes", right: true }, { label: "Components" }, { label: "Cost per batch", right: true }, { label: "Status" }, { label: <span className="sr">Actions</span>, w: 56 }]}>
          {shown.map((r) => (
            <tr key={r.id} className={`clk${sel.has(r.id) ? " sel" : ""}`} onClick={openOnClick(s.can("production", "edit") ? () => router.push(`/app/bom/${r.id}/edit`) : null)}>
              <td><CheckRow id={r.id} sel={sel} toggle={toggle} /></td><td className="b"><OpenName open={s.can("production", "edit") ? () => router.push(`/app/bom/${r.id}/edit`) : null}>{r.name}</OpenName></td><td className="r">{r.outputQty} {r.unit}</td>
              <td>{r.lines.length === 0 ? "None" : r.lines.slice(0, 3).map((l) => l.component).join(", ") + (r.lines.length > 3 ? ` +${r.lines.length - 3}` : "")}</td>
              <td className="r">{rs(r.cost)}</td><td><Chip tone={r.active ? "green" : "grey"}>{r.active ? "Active" : "Inactive"}</Chip>{r.makeBy === "jobwork" && <Chip tone="purple">Job work{r.jobParty ? `: ${r.jobParty}` : ""}</Chip>}</td>
              <td className="r">{s.can("production", "edit") && <RowMenu items={[{ label: "Edit", onClick: () => router.push(`/app/bom/${r.id}/edit`) }, ...(r.active && r.outputVariantId && s.can("production", "create") ? [r.makeBy === "jobwork" ? { label: "Start job work", onClick: () => router.push(`/app/job-work/new?variant=${r.outputVariantId}&label=${encodeURIComponent(r.name)}&bom=${r.id}`) } : { label: "Start production", onClick: () => router.push(`/app/production-plan/new?variant=${r.outputVariantId}&label=${encodeURIComponent(r.name)}`) }] : []), { label: r.active ? "Make inactive" : "Make active", onClick: () => void production.setBom(s.team.id, r.id, { active: !r.active }).then(reload) }, ...(s.can("production", "delete") ? [{ label: "Delete", danger: true, onClick: () => setDrop(r) }] : [])]} />}</td>
            </tr>
          ))}
        </Tbl>
      )}
      </>}
      {bulk && <ReasonDialog title={`Delete ${bulk.length} bill${bulk.length === 1 ? "" : "s"} of materials`} action="Delete" text={toArchive("", bulk.length > 1)} onClose={() => setBulk(null)}
        onConfirm={async (reason) => { const bad: string[] = []; for (const r of bulk) { try { await production.deleteBom(s.team.id, r.id, reason); } catch (e) { bad.push(`${r.name}: ${errMsg(e)}`); } } clear(); void reload(); if (bad.length) { setBulk(bulk.filter((r) => bad.some((x) => x.startsWith(`${r.name}:`)))); throw new Error(bad.join(" · ")); } setBulk(null); }} />}
      {drop && <ReasonDialog title={`Delete ${drop.name}`} action="Delete" text={toArchive()} onClose={() => setDrop(null)} onConfirm={async (reason) => { await production.deleteBom(s.team.id, drop.id, reason); setDrop(null); void reload(); }} />}
    </>
  );
}
