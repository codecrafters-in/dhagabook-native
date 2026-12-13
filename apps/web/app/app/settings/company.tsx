"use client";
import { useEffect, useState } from "react";
import { CompanySchema, GSTIN_MESSAGES, GST_STATES, gstinProblem, type Company as CompanyT } from "@dhagabook/shared";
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
    if (!c.legalName.trim()) return setSt({ busy: false, saved: false, error: "Enter the business name: it is printed on every invoice." });
    const ok = CompanySchema.safeParse(c);
    if (!ok.success) return setSt({ busy: false, saved: false, error: ok.error.issues[0]?.message ?? "Check the details" });
    setSt({ busy: true, saved: false });
    try { setC(await settings.saveCompany(s.team.id, ok.data)); setSt({ busy: false, saved: true }); } catch (e) { setSt({ busy: false, saved: false, error: errText(e) }); }
  };
  const y = new Date().getMonth() + 1 >= c.fyStartMonth ? new Date().getFullYear() : new Date().getFullYear() - 1;
  return (
    <>
      <PageHead title="Company details" sub="Shown on every invoice and challan" crumbs={[{ href: "/app/settings", label: "Settings" }]}>
        <LinkBtn kind="secondary" icon="eye" href="/app/settings/branding">Preview invoice</LinkBtn>
      </PageHead>
      <Card title="Business">
        <div className="set-g3">
          {f("legalName", "Business name")}{f("tradeName", "Trade name")}
          <Input label="GSTIN" value={c.gstin} maxLength={15} disabled={!canEdit} icon={c.gstin.length === 15 && !gstinProblem(c.gstin) ? "check" : undefined} error={c.gstin.length === 15 && gstinProblem(c.gstin) ? GSTIN_MESSAGES[gstinProblem(c.gstin)!] : undefined}
            onChange={(e) => {
              const g = e.target.value.toUpperCase();
              // A valid GSTIN carries the state and the PAN: fill them in so they cannot disagree.
              if (g.length === 15 && !gstinProblem(g)) set({ gstin: g, state: GST_STATES[g.slice(0, 2)] ?? c.state, pan: c.pan || g.slice(2, 12) });
              else set({ gstin: g });
            }} />
          {f("pan", "PAN", { maxLength: 10 })}{f("phone", "Phone", { type: "tel", inputMode: "tel" })}{f("email", "Email", { type: "email" })}
          <div className="span2"><Area label="Address" rows={4} value={c.address} disabled={!canEdit} onChange={(e) => set({ address: e.target.value })} /></div>
          {f("city", "City")}
          <Sel label="State" value={c.state} disabled={!canEdit} onChange={(e) => set({ state: e.target.value })}><option value="">Choose state</option>{[...new Set(Object.values(GST_STATES))].filter((n) => !n.includes("(old)") && n !== "Centre Jurisdiction").sort().map((n) => <option key={n}>{n}</option>)}</Sel>
          {f("pincode", "Pincode", { maxLength: 6, inputMode: "numeric" })}
        </div>
      </Card>
      <Card title="Bank for invoices" sub="Printed on the invoice with a UPI QR. If a bank account under Cash and bank is marked as the invoice bank, that one prints instead. Type the bank name if it is not in the list.">
        <div className="set-g3">
          <><Input label="Bank" list="bank-names" value={c.bankName} disabled={!canEdit} onChange={(e) => set({ bankName: e.target.value })} /><datalist id="bank-names">{BANKS.filter((b) => b !== "Other").map((b) => <option key={b} value={b} />)}</datalist></>
          {f("bankHolder", "Account holder")}{f("bankAccount", "Account number", { inputMode: "numeric" })}{f("bankIfsc", "IFSC", { maxLength: 11 })}{f("upiId", "UPI ID")}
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
