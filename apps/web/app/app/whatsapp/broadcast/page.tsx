"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { WhatsappBroadcast } from "@dhagabook/shared";
import { whatsapp } from "../../../lib/api";
import { Chip, Empty, PageHead, SkelBlock } from "../../../components/ds";
import { fmtDay } from "../../../components/sales-bits";
import { BC_LABEL, BC_TONE, CountsBar } from "../../../components/wa-broadcast";
import { useSession } from "../../session";

export default function Broadcasts() {
  const tid = useSession().team.id;
  const [list, setList] = useState<WhatsappBroadcast[] | null>(null);
  useEffect(() => { void whatsapp.broadcasts(tid).then(setList, () => setList([])); }, [tid]);
  return (
    <>
      <PageHead crumbs={[{ href: "/app/whatsapp", label: "WhatsApp" }, { label: "Broadcasts" }]} title="Broadcasts" sub="Send one message to many customers, and see who got it" primary={{ label: "New broadcast", href: "/app/whatsapp/broadcast/new" }} />
      {!list ? <SkelBlock lines={5} /> : list.length === 0 ? <Empty icon="chat" add={{ label: "Make a broadcast", href: "/app/whatsapp/broadcast/new", hidden: false }}>No broadcast yet. Make one to tell your customers about new designs or an offer.</Empty> : (
        <ul className="bc-list" aria-label="Broadcasts">
          {list.map((b) => (
            <li key={b.id} className="wa-tcard">
              <div className="wa-thead"><Link href={`/app/whatsapp/broadcast/${b.id}`} style={{ fontWeight: 700 }}>{b.name}</Link><Chip tone={BC_TONE[b.status]}>{BC_LABEL[b.status]}</Chip><small className="muted">{b.templateName} · {b.total} customers · {fmtDay(b.createdAt.slice(0, 10))}</small></div>
              <CountsBar c={b.counts} total={b.total} />
            </li>))}
        </ul>)}
    </>
  );
}
