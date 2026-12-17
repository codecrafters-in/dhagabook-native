"use client";
import Link from "next/link";
import { useState } from "react";
import type { SalesDocItem } from "@dhagabook/shared";
import { CancelDialog } from "../../components/cancel-dialog";

import { DocList, type ListCfg } from "../../components/doc-list";
import { RowMenu, fmtDay, rs } from "../../components/sales-bits";
import { useSession } from "../session";

export default function CreditNotes() {
  const s = useSession();
  const [cancel, setCancel] = useState<{ doc: SalesDocItem; reload: () => void } | null>(null);
  const cfg: ListCfg = {
    kind: "credit_note", title: "Credit notes", sub: "Goods returned by customers", searchPh: "Search credit note", empty: "No credit notes yet. Use New credit note when goods come back.",
    newLabel: "New credit note", newHref: "/app/credit-notes/new", canCreate: s.can("sales", "create"), who: "customer",
    head: [{ label: "Credit note" }, { label: "Date" }, { label: "Customer" }, { label: "Against" }, { label: "Reason" }, { label: "Amount", right: true }],
    csv: ["Credit note", "Date", "Customer", "Against", "Reason", "Amount"], csvRow: (d) => [d.number, d.date, d.partyName, d.against ?? "", d.note, d.total],
    cells: (d) => <><td><Link className="num" href={`/app/credit-notes/${d.id}`}>{d.number}</Link></td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td>{d.againstId ? <Link href={`/app/invoices/${d.againstId}`}>{d.against}</Link> : d.against ?? ""}</td><td>{d.note}</td><td className="r">{rs(d.total)}</td></>,
  };
  return <><DocList cfg={cfg} renderMenu={(d, reload) => <RowMenu items={[{ label: "View credit note", href: `/app/credit-notes/${d.id}` }, { label: "Print", href: `/app/credit-notes/${d.id}?print=1` }, s.can("payments", "create") && { label: "Refund or adjust", href: "/app/payments/new" }, "-", d.status !== "cancelled" && s.can("sales", "delete") && { label: "Cancel credit note", danger: true, onClick: () => setCancel({ doc: d, reload }) }]} />} />
      {cancel && <CancelDialog doc={cancel.doc} label="credit note" onClose={() => setCancel(null)} onDone={cancel.reload} />}
    </>;
}
