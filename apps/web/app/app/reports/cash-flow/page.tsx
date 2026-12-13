"use client";
import { useEffect, useState } from "react";
import type { CashFlow, CashFlowLine } from "@dhagabook/shared";
import { ApiError, reports } from "../../../lib/api";
import { useReportPeriod } from "../../../components/report-period";
import { Btn, Card, PageHead, Sel, SkelBlock } from "../../../components/ds";
import { rs } from "../../../components/sales-bits";
import { longDate } from "../../parties/_c/fmt";
import { useSession } from "../../session";

/** Cash and bank in and out for a period, grouped into operating, investing and financing. The closing figure is checked against the account balances. */
export default function CashFlowPage() {
  const s = useSession();
  const period = useReportPeriod(), [book, setBook] = useState("gst");
  const [c, setC] = useState<CashFlow | null>(null), [error, setError] = useState<string>();
  const [from, to] = period.range; // strings: stable between renders
  useEffect(() => { setC(null); if (!period.ready) return; void reports.cashFlow(s.team.id, from, to, book).then((r) => { setC(r); setError(undefined); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load the report.")); }, [s.team.id, book, period.ready, from, to]);
  const Section = ({ title, lines, total }: { title: string; lines: CashFlowLine[]; total: number }) => (
    <>
      {lines.map((l) => <div className="tr" key={l.label}><span>{l.label}</span><span>{rs(l.amount)}</span></div>)}
      <div className="tr"><strong>{title}</strong><strong>{rs(total)}</strong></div>
    </>
  );
  const tie = c && c.ledgerBalance !== null ? Math.abs(c.ledgerBalance - c.closing) < 0.005 : null;
  return (
    <>
      <PageHead title="Cash flow" sub="Cash and bank in and out, for the period you choose" crumbs={[{ href: "/app/reports", label: "Reports" }, { label: "Cash flow" }]}>
        <Btn kind="secondary" icon="print" onClick={() => window.print()}>Print</Btn>
      </PageHead>
      <div className="pr-filters">
        {period.picker}
        {s.team.ch && <Sel aria-label="Book" value={book} onChange={(e) => setBook(e.target.value)}><option value="gst">GST</option><option value="ch">CH</option><option value="both">Both</option></Sel>}
      </div>
      {error && <p className="err" role="alert">{error}</p>}
      {!c && !error && <SkelBlock lines={8} />}
      {c && (
        <>
          <p className="sub" style={{ margin: "0 0 8px" }}>{longDate(c.from)} to {longDate(c.to)}</p>
          <div className="pr-split2">
            <Card title="Cash and bank at the start">
              <div className="sl-rows"><div className="tr"><strong>Opening balance</strong><strong>{rs(c.opening)}</strong></div></div>
            </Card>
            <Card title="Closing">
              <div className="sl-rows">
                <div className="tr"><strong>Closing balance</strong><strong>{rs(c.closing)}</strong></div>
                {c.ledgerBalance !== null && <div className="tr"><span>Account balances today</span><span>{rs(c.ledgerBalance)}{tie === false ? " (does not match)" : ""}</span></div>}
              </div>
            </Card>
          </div>
          <div className="pr-split2" style={{ marginTop: 12 }}>
            <Card title="Operating">
              <div className="sl-rows"><Section title="Net cash from operations" lines={c.operating} total={c.operatingTotal} /></div>
            </Card>
            <div>
              <Card title="Investing">
                <div className="sl-rows"><Section title="Net cash from investing" lines={c.investing} total={c.investingTotal} /></div>
              </Card>
              <div style={{ height: 12 }} />
              <Card title="Financing">
                <div className="sl-rows"><Section title="Net cash from financing" lines={c.financing} total={c.financingTotal} /></div>
              </Card>
            </div>
          </div>
          <p className="hint">Money in and out of the cash and bank accounts only. Capital and loans are not recorded separately in the books, so they are not shown here. GST paid to the government from the GST payment record is not in the accounts, so it is not in these figures either.</p>
        </>
      )}
    </>
  );
}
