"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Company, EWayBillDetail } from "@dhagabook/shared";
import { settings } from "../../../../lib/api";
import { gst } from "../../../../lib/ext-api";
import { Btn, SkelBlock } from "../../../../components/ds";
import { Err, errMsg } from "../../../_ext/ui";
import { useSession } from "../../../session";
import { EwayPaper, EwbSheet } from "../../eway-paper";

/** Print page: the browser's Print also saves a PDF. Default is the delivery challan (any status); ?kind=ewb is the e-way bill sheet, only once generated. */
export default function PrintEway() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [d, setD] = useState<EWayBillDetail | null>(null), [co, setCo] = useState<Company | null>(null), [err, setErr] = useState<string>();
  useEffect(() => {
    void (async () => {
      try { setD(await gst.ewayOne(s.team.id, id)); setCo(await settings.company(s.team.id).catch(() => null)); } catch (e) { setErr(errMsg(e)); }
    })();
  }, [s.team.id, id]);
  const q = () => new URLSearchParams(window.location.search), ewb = !!d && q().get("kind") === "ewb", blocked = !!d && ewb && d.status === "draft";
  useEffect(() => { if (d && !blocked && q().get("auto") === "1") { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [d, blocked]);
  if (err) return <Err>{err}</Err>;
  if (!d) return <SkelBlock />;
  if (blocked) return <p className="err" role="alert">Please generate the e-way bill to print it. You can still print the challan.</p>;
  return (
    <div className="print-root">
      <p className="no-print"><Btn onClick={() => window.print()} icon="print">Print / save as PDF</Btn></p>
      <div className="print-page">{ewb ? <EwbSheet d={d} /> : <EwayPaper d={d} co={co} />}</div>
    </div>
  );
}
