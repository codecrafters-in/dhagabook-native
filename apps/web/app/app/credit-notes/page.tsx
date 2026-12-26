"use client";
import { putAway } from "../../components/archive-list";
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
    kind: "credit_note", title: "Sale returns", sub: "Goods returned by customers", searchPh: "Search sale return", empty: "No sale returns here yet. Make one when goods come back.",
    newLabel: "New sale return", newHref: "/app/credit-notes/new", canCreate: s.can("sales", "create"), who: "customer",
    head: [{ label: "Sale return" }, { label: "Date" }, { label: "Customer" }, { label: "Against" }, { label: "Reason" }, { label: "Amount", right: true }],
    csv: ["Sale return", "Date", "Customer", "Against", "Reason", "Amount"], csvRow: (d) => [d.number, d.date, d.partyName, d.against ?? "", d.note, d.total],
    cells: (d) => <><td><Link className="num" href={`/app/credit-notes/${d.id}`}>{d.number}</Link></td><td>{fmtDay(d.date)}</td><td><Link href={`/app/parties/${d.partyId}`}>{d.partyName}</Link></td><td>{d.againstId ? <Link href={`/app/invoices/${d.againstId}`}>{d.against}</Link> : d.against ?? ""}</td><td>{d.note}</td><td className="r">{rs(d.total)}</td></>,
  };
  return <><DocList cfg={cfg} renderMenu={(d, reload) => <RowMenu items={[{ label: "View sale return", href: `/app/credit-notes/${d.id}` }, { label: "Print", href: `/app/credit-notes/${d.id}?print=1` }, s.can("payments", "create") && { label: "Refund or adjust", href: "/app/payments/new" }, s.can("sales", "delete") && { label: "Archive", onClick: () => putAway(s.team.id, "credit_note", d.id, reload) }, "-", d.status !== "cancelled" && s.can("sales", "delete") && { label: "Cancel sale return", danger: true, onClick: () => setCancel({ doc: d, reload }) }]} />} />
      {cancel && <CancelDialog doc={cancel.doc} label="sale return" onClose={() => setCancel(null)} onDone={cancel.reload} />}
    </>;
}
