"use client";
import { useEffect, useState } from "react";
import { CompanySchema, GST_STATES, type Company as CompanyT } from "@dhagabook/shared";
import { Area, Btn, Card, Fld, Input, LinkBtn, PageHead, Sel, SkelBlock } from "../../components/ds";
import { useSession } from "../session";
import { sx } from "./api";
import { errText, SaveBar } from "./ui";
import { settings } from "../../lib/api";

const BANKS = ["State Bank of India", "HDFC Bank", "ICICI Bank", "Axis Bank", "Bank of Baroda", "Punjab National Bank", "Kotak Mahindra Bank", "Canara Bank", "Union Bank of India", "IDFC First Bank", "Other"];
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function Company() {
  const s = useSession();
  const [c, setC] = useState<CompanyT | null>(null);
  const [st, setSt] = useState<{ busy: boolean; saved: boolean; error?: string }>({ busy: false, saved: false });
  const canEdit = s.can("settings", "edit");
  // A team that never saved its details starts with the team name instead of an empty form.
  const load = () => { void sx.company(s.team.id).then((x) => setC(x.legalName ? x : { ...x, legalName: s.team.name })); };
  useEffect(load, [s.team.id]);
  if (!c) return <Card><SkelBlock /></Card>;
  const set = (p: Partial<CompanyT>) => { setSt({ busy: false, saved: false }); setC({ ...c, ...p }); };
  const f = (k: keyof CompanyT, label: string, extra: object = {}) => <Input label={label} value={String(c[k])} disabled={!canEdit} onChange={(e) => set({ [k]: e.target.value })} {...extra} />;
  const save = async () => {
    const ok = CompanySchema.safeParse(c);
    if (!ok.success) return setSt({ busy: false, saved: false, error: ok.error.issues[0]?.message ?? "Check the details" });
    setSt({ busy: true, saved: false });
    try { setC(await settings.saveCompany(s.team.id, ok.data)); setSt({ busy: false, saved: true }); } catch (e) { setSt({ busy: false, saved: false, error: errText(e) }); }
  };
  const y = new Date().getMonth() + 1 >= c.fyStartMonth ? new Date().getFullYear() : new Date().getFullYear() - 1;
  const banks = BANKS.includes(c.bankName) || !c.bankName ? BANKS : [c.bankName, ...BANKS];
  return (
    <>
      <PageHead title="Company details" sub="Shown on every invoice and challan" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        <LinkBtn kind="secondary" icon="eye" href="/app/settings/branding">Preview invoice</LinkBtn>
      </PageHead>
      <Card title="Business">
        <div className="set-g3">
          {f("legalName", "Business name")}{f("tradeName", "Trade name")}
          <Input label="GSTIN" value={c.gstin} maxLength={15} disabled={!canEdit} icon={c.gstin.length === 15 ? "check" : undefined} onChange={(e) => set({ gstin: e.target.value.toUpperCase() })} />
          {f("pan", "PAN", { maxLength: 10 })}{f("phone", "Phone")}{f("email", "Email", { type: "email" })}
          <div className="span2"><Area label="Address" rows={4} value={c.address} disabled={!canEdit} onChange={(e) => set({ address: e.target.value })} /></div>
          {f("city", "City")}
          <Sel label="State" value={c.state} disabled={!canEdit} onChange={(e) => set({ state: e.target.value })}><option value="">Choose state</option>{[...new Set(Object.values(GST_STATES))].sort().map((n) => <option key={n}>{n}</option>)}</Sel>
          {f("pincode", "Pincode", { maxLength: 6, inputMode: "numeric" })}
        </div>
      </Card>
      <Card title="Bank for invoices" sub="Printed on the invoice with a UPI QR">
        <div className="set-g3">
          <Sel label="Bank" value={c.bankName} disabled={!canEdit} onChange={(e) => set({ bankName: e.target.value })}><option value="">Choose bank</option>{banks.map((b) => <option key={b}>{b}</option>)}</Sel>
          {f("bankHolder", "Account holder")}{f("bankAccount", "Account number")}{f("bankIfsc", "IFSC", { maxLength: 11 })}{f("upiId", "UPI ID")}
        </div>
      </Card>
      <Card title="Financial year">
        <div className="set-g2">
          <Sel label="Year starts" value={c.fyStartMonth} disabled={!canEdit} onChange={(e) => set({ fyStartMonth: Number(e.target.value) })}>
            {MON.map((m, i) => <option key={m} value={i + 1}>{`01 ${m} ${y}`}</option>)}
          </Sel>
          <Fld label="Books locked till" icon="lock"><input type="date" aria-label="Books locked till" value={c.booksLockedTill} disabled={!canEdit} onChange={(e) => set({ booksLockedTill: e.target.value })} /></Fld>
        </div>
      </Card>
      {canEdit ? <SaveBar {...st} onSave={() => void save()} onCancel={() => { setSt({ busy: false, saved: false }); load(); }} /> : <Btn kind="secondary" disabled>View only</Btn>}
    </>
  );
}
