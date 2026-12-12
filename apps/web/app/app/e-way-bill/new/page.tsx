"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Btn, Card, LinkBtn, PageHead, SkelBlock } from "../../../components/ds";
import { sales } from "../../../lib/api";
import { gst } from "../../../lib/ext-api";
import { Err, errMsg } from "../../_ext/ui";
import { useSession } from "../../session";

/** Entry from an invoice's menu: /app/e-way-bill/new?doc=<invoice id>. Opening the page changes nothing; the e-way bill is made only when the button is pressed (an invoice has one bill, so a second press opens the first). */
export default function NewEway() {
  const s = useSession(), router = useRouter(), [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState<string | null | undefined>(undefined), [inv, setInv] = useState<{ number: string; partyName: string } | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("doc");
    if (!id) { router.replace("/app/e-way-bill"); return; }
    setDoc(id);
    sales.get(s.team.id, id).then((d) => setInv({ number: d.number, partyName: d.partyName }), (e) => setErr(errMsg(e)));
  }, [s.team.id, router]);
  const make = async () => { if (!doc) return; setBusy(true); setErr(undefined); try { const r = await gst.createEway(s.team.id, doc); router.replace(`/app/e-way-bill/${r.id}`); } catch (e) { setErr(errMsg(e)); setBusy(false); } };
  if (!doc) return <SkelBlock />;
  return (
    <>
      <PageHead title="New e-way bill" sub={inv ? `Invoice ${inv.number} · ${inv.partyName}` : "Invoice"} crumbs={[{ href: "/app/e-way-bill", label: "e-Way bills" }]} />
      <Err>{err}</Err>
      <Card>
        <p>This makes a pending e-way bill from the invoice, filled with the party, transporter and goods. You then check it, download the JSON for the portal and mark it generated.</p>
        <div style={{ display: "flex", gap: 10 }}><Btn busy={busy} disabled={!inv} onClick={() => void make()}>Create e-way bill</Btn><LinkBtn kind="secondary" href={`/app/invoices/${doc}`}>Back to the invoice</LinkBtn></div>
        <p className="sub"><Link href="/app/e-way-bill">All e-way bills</Link></p>
      </Card>
    </>
  );
}
