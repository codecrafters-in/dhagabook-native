"use client";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import type { Company, EWayBillRow, EWayPartABill } from "@dhagabook/shared";
import { settings } from "../../../../lib/api";
import { gst } from "../../../../lib/ext-api";
import { Btn, SkelBlock } from "../../../../components/ds";
import { Err, errMsg } from "../../../_ext/ui";
import { useSession } from "../../../session";
import { EwayPaper } from "../../eway-paper";

/** Print page: the browser's Print also saves a PDF. */
export default function PrintEway() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const [d, setD] = useState<{ b: EWayPartABill; row: EWayBillRow } | null>(null), [co, setCo] = useState<Company | null>(null), [err, setErr] = useState<string>();
  useEffect(() => {
    void (async () => {
      try {
        const [a, l] = await Promise.all([gst.ewayPartA(s.team.id, [id]), gst.eways(s.team.id)]);
        const row = l.rows.find((r) => r.id === id);
        if (!row || !a.billLists[0]) throw new Error("E-way bill not found");
        setD({ b: a.billLists[0], row }); setCo(await settings.company(s.team.id).catch(() => null));
      } catch (e) { setErr(errMsg(e)); }
    })();
  }, [s.team.id, id]);
  useEffect(() => { if (d && new URLSearchParams(window.location.search).get("auto") === "1") { const t = setTimeout(() => window.print(), 400); return () => clearTimeout(t); } }, [d]);
  if (err) return <Err>{err}</Err>;
  if (!d) return <SkelBlock />;
  return (
    <div className="print-root">
      <p className="no-print"><Btn onClick={() => window.print()} icon="print">Print / save as PDF</Btn></p>
      <div className="print-page"><EwayPaper b={d.b} row={d.row} co={co} /></div>
    </div>
  );
}
