"use client";
import { Suspense, useEffect, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { Company, JobWorkRow, PartyDetail } from "@dhagabook/shared";
import { Btn, SkelBlock } from "../../../../components/ds";
import { fmtDay } from "../../../../components/sales-bits";
import { downloadBlob, paperToPdf } from "../../../../lib/pdf";
import { parties, settings } from "../../../../lib/api";
import { production } from "../../../../lib/ext-api";
import { useSession } from "../../../session";

/** Job work challan: what was sent to the job worker, to be signed on handover and on return. */
function Challan() {
  const { id } = useParams<{ id: string }>();
  const auto = useSearchParams().get("auto") === "1";
  const s = useSession();
  const [jw, setJw] = useState<JobWorkRow | null>(null), [co, setCo] = useState<Company | null>(null), [party, setParty] = useState<PartyDetail | null>(null), [missing, setMissing] = useState(false);
  useEffect(() => {
    void (async () => {
      setCo(await settings.company(s.team.id).catch(() => null));
      const j = (await production.jobWorks(s.team.id).catch(() => [])).find((x) => x.id === id);
      if (!j) { setMissing(true); return; }
      setJw(j); setParty(await parties.get(s.team.id, j.partyId).catch(() => null));
    })();
  }, [s.team.id, id]);
  useEffect(() => { if (jw && auto) { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [jw, auto]);
  if (missing) return <p className="err" role="alert">Job work not found.</p>;
  if (!jw) return <SkelBlock />;
  const material = jw.materialLabel || "Fabric";
  return (
    <div className="print-root">
      <p className="no-print" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Btn onClick={() => window.print()} icon="print">Print</Btn><Btn kind="secondary" icon="download" onClick={() => void paperToPdf([...document.querySelectorAll<HTMLElement>(".sl-inv")]).then((b) => downloadBlob(b, `${jw.number}.pdf`))}>Download PDF</Btn></p>
      <div className="print-page">
        <div className="sl-inv">
          <div className="top">
            <div className="col2"><strong>{co?.legalName || s.team.name}</strong><span>{[co?.address, co?.city, co?.state, co?.pincode].filter(Boolean).join(", ")}</span><span>{[co?.gstin && `GSTIN ${co.gstin}`, co?.phone && `Phone ${co.phone}`].filter(Boolean).join(" · ")}</span></div>
            <div className="col2 r"><strong>DELIVERY CHALLAN (JOB WORK)</strong><span>Challan no. {jw.challanNo || jw.number} · {fmtDay(jw.date, true)}</span><span>Job {jw.number}</span>{jw.dueDate && <span>Expected back by {fmtDay(jw.dueDate, true)}</span>}{jw.status === "cancelled" && <strong>CANCELLED</strong>}</div>
          </div>
          <div className="two2">
            <div className="col2"><span className="k">JOB WORKER</span><strong>{jw.party}</strong><span>{[party?.address, party?.city].filter(Boolean).join(", ")}</span><span>{[party?.gstin && `GSTIN ${party.gstin}`, party?.phone && `Phone ${party.phone}`].filter(Boolean).join(" · ")}</span></div>
            <div className="col2"><span className="k">WORK</span><strong>{jw.workType}</strong><span>Purpose: {jw.workType}, goods to be returned</span>{jw.vehicleNo && <span>Vehicle {jw.vehicleNo}</span>}{jw.note && <span>{jw.note}</span>}</div>
          </div>
          <div className="tw">
            <table className="tb" style={{ minWidth: 420 }}>
              <thead><tr><th>Item sent</th><th className="r">Qty sent ({jw.materialUnit || "m"})</th><th className="r">Received so far ({jw.materialUnit || "m"})</th><th>HSN</th><th className="r">Approx. value</th><th className="r">Balance with worker ({jw.materialUnit || "m"})</th></tr></thead>
              <tbody><tr><td>{material}</td><td className="r">{jw.sentM}</td><td className="r">{jw.receivedM}</td><td>{jw.hsn}</td><td className="r">{jw.value > 0 ? `₹${jw.value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : ""}</td><td className="r">{jw.balanceM}</td></tr>
                {jw.extraItems.map((x, i) => <tr key={i}><td>{x.item}</td><td className="r">{x.qty} {x.unit}</td><td className="r"></td><td>{x.hsn}</td><td className="r">{x.rate > 0 ? `₹${(x.qty * x.rate).toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : ""}</td><td className="r"></td></tr>)}</tbody>
            </table>
          </div>
          {jw.outputLabel && <p style={{ margin: "8px 0" }}>Finished item expected: <strong>{jw.outputLabel}</strong></p>}
          <p style={{ margin: "8px 0", fontSize: 12 }}>Goods sent for job work only; not for sale. Please return the finished pieces and any leftover material by the date above.</p>
          <div className="top" style={{ marginTop: 56 }}>
            <div className="col2"><span>______________________</span><span>Sent by (signature, date)</span></div>
            <div className="col2 r"><span>______________________</span><span>Received by job worker (signature, date)</span></div>
          </div>
        </div>
      </div>
    </div>
  );
}
export default function Page() { return <Suspense><Challan /></Suspense>; }
