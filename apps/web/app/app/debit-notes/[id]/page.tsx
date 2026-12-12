"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { SalesDoc } from "@dhagabook/shared";
import { ApiError } from "../../../lib/api";
import { debitNotes } from "../../../lib/api-purchase";
import { Btn, Card, Chip, Kpi, PageHead, Tbl, SkelBlock } from "../../../components/ds";
import { useSession } from "../../session";
import { CancelDialog } from "../../../components/cancel-dialog";
import { fmtDay, rupee } from "../../purchase-orders/bits";

export default function DebitNoteView() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [d, setD] = useState<SalesDoc | null>(null);
  const [error, setError] = useState<string>(), [cancel, setCancel] = useState(false);
  const load = () => void debitNotes.get(s.team.id, id).then(setD, (e) => setError(e instanceof ApiError ? e.message : "Could not load the debit note."));
  useEffect(load, [s.team.id, id]);
  if (!d) return error ? <p className="err" role="alert">{error}</p> : <SkelBlock />;
  return (
    <>
      <PageHead title={d.number} sub={`${d.partyName} · ${fmtDay(d.date)}`} crumbs={[{ href: "/app/debit-notes", label: "Debit notes" }, { label: d.number }]}>
        {d.status === "cancelled" ? <Chip tone="red">Cancelled</Chip> : s.can("purchase", "delete") && <Btn kind="danger" onClick={() => setCancel(true)}>Cancel debit note</Btn>}
      </PageHead>
      {cancel && <CancelDialog doc={d} label="debit note" onClose={() => setCancel(false)} onDone={load} />}
      <div className="grid3">
        <Kpi tone="red" label="Amount" value={rupee(d.total)} note={d.tax ? `incl. tax ${rupee(d.tax)}` : undefined} />
        <Kpi tone="blue" label="Against" value={d.parentId ? <Link href={`/app/vendor-bills/${d.parentId}`}>{d.against ?? "Bill"}</Link> : "-"} />
        <Kpi tone="orange" label="Reason" value={d.note || "-"} />
      </div>
      <Card title="Items returned">
        <div style={{ marginTop: 12 }}>
          <Tbl min={560} head={[{ label: "Item" }, { label: "Qty", right: true }, { label: "Rate", right: true }, { label: "Tax %", right: true }, { label: "Amount", right: true }]}>
            {d.lines.map((l) => <tr key={l.id}><td>{l.label}</td><td className="r">{l.qty}</td><td className="r">{rupee(l.rate)}</td><td className="r">{l.taxPct}</td><td className="r">{rupee(l.taxable)}</td></tr>)}
          </Tbl>
        </div>
      </Card>
    </>
  );
}
