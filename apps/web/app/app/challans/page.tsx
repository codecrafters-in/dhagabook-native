"use client";
import { ArchiveFold } from "../../components/archive-list";
import Link from "next/link";
import { Card, Chip, Empty, PageHead, Tbl, ListSkel } from "../../components/ds";
import { challans } from "../../lib/api";
import { useSession } from "../session";
import { Err, dmy, rs, useLoad } from "../_ext/ui";

export default function Challans() {
  const s = useSession();
  const { data, error, reload } = useLoad(() => challans.list(s.team.id), [s.team.id]);
  const rows = (data ?? []).filter((r) => !r.archived);
  return (
    <>
      <PageHead title="Delivery challans" sub="Goods sent with a challan, before or without a bill">{null}</PageHead>
      <Err>{error}</Err>
      {!data && !error ? <ListSkel cols={[14,12,26,16,10,12,10]} /> : rows.length === 0 ? <Card><Empty>No challans yet. Open a sales order or bill and choose Make delivery challan.</Empty></Card> : (
        <Card>
          <Tbl cards min={640} head={[{ label: "Challan" }, { label: "Date" }, { label: "Party" }, { label: "Against" }, { label: "Quantity", right: true }, { label: "LR no" }, { label: "Status" }]}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="b"><Link href={`/app/challans/${r.id}`}>{r.number}</Link></td><td>{dmy(r.date)}</td><td><Link href={`/app/parties/${r.partyId}`}>{r.partyName}</Link></td>
                <td>{r.docId ? <Link href={`/app/sales-orders/${r.docId}`}>{r.docNumber}</Link> : "Nothing"}</td><td className="r">{rs(r.qty).replace("₹", "")}</td><td>{r.lrNo}</td>
                <td>{r.status === "cancelled" ? <Chip tone="red">Cancelled</Chip> : <Chip tone="green">Sent</Chip>}</td>
              </tr>
            ))}
          </Tbl>
        </Card>
      )}
      <ArchiveFold kinds="challan" reload={reload} />
    </>
  );
}
