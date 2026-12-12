"use client";
import { useRef } from "react";
import { PAPER_SIZES, paperOf, type Prefs } from "@dhagabook/shared";
import { Area, Btn, Card, Ico, PageHead, Sel, SkelBlock } from "../../components/ds";
import { SaveBar, ToggleRow, usePref } from "./ui";

const TEMPLATES: { id: Prefs["branding"]["template"]; label: string }[] = [{ id: "classic", label: "Classic" }, { id: "modern", label: "Modern (green header)" }];
const PAPER_LABEL = { A4: "A4", A5: "A5 (half page)", "3 inch": "3 inch receipt (counter printer)" } as const;

export function Branding() {
  const p = usePref("branding");
  const file = useRef<HTMLInputElement>(null);
  if (!p.v) return <Card><SkelBlock /></Card>;
  const v = p.v, off = !p.canEdit;
  const pick = (f?: File) => {
    if (!f || !f.type.startsWith("image/") || f.size > 250_000) return p.patch({}); // up to 250 KB; larger files would slow every invoice
    const r = new FileReader();
    r.onload = () => p.patch({ logo: String(r.result) });
    r.readAsDataURL(f);
  };
  return (
    <>
      <PageHead title="Logo and print look" sub="Your logo, footer note and paper size on printed bills" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="Logo">
        <div className="set-drop">
          {v.logo ? <img src={v.logo} alt="Your logo" style={{ maxHeight: 80, maxWidth: 240 }} /> : <span className="set-ic"><Ico n="image" /></span>}
          <span>{v.logo ? "Logo ready. Save to use it on bills." : "Drop logo here or choose a file"}</span>
          <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Logo file" onChange={(e) => pick(e.target.files?.[0])} />
          <span style={{ display: "flex", gap: 10 }}>
            <Btn kind="secondary" icon="upload" disabled={off} onClick={() => file.current?.click()}>Upload logo</Btn>
            {v.logo && <Btn kind="secondary" disabled={off} onClick={() => p.patch({ logo: null })}>Remove</Btn>}
          </span>
        </div>
      </Card>
      <Card title="Invoice look">
        <div className="set-g3" style={{ gridTemplateColumns: "repeat(2,minmax(0,1fr))" }}>
          {TEMPLATES.map((t) => <button key={t.id} type="button" className="set-opt" aria-pressed={(v.template === "modern" ? "modern" : "classic") === t.id} disabled={off} onClick={() => p.patch({ template: t.id })}><i aria-hidden="true" />{t.label}</button>)}
        </div>
        <ToggleRow title="Show UPI QR on unpaid invoices" sub="Customers can pay by scanning. Needs a UPI ID in Company details" on={v.showUpiQr} disabled={off} onChange={(x) => p.patch({ showUpiQr: x })} />
        <ToggleRow title="Show bank details" sub="Bank and UPI details at the bottom of an invoice" on={v.showTerms} disabled={off} onChange={(x) => p.patch({ showTerms: x })} />
      </Card>
      <Card title="Paper and footer">
        <div className="set-g2">
          <Sel label="Invoice, quotation and order paper" value={paperOf(v.invoicePaper)} disabled={off} onChange={(e) => p.patch({ invoicePaper: e.target.value })}>{PAPER_SIZES.map((x) => <option key={x} value={x}>{PAPER_LABEL[x]}</option>)}</Sel>
          <Sel label="Challan paper" value={paperOf(v.challanPaper) === "3 inch" ? "A5" : paperOf(v.challanPaper)} disabled={off} onChange={(e) => p.patch({ challanPaper: e.target.value })}>{(["A4", "A5"] as const).map((x) => <option key={x} value={x}>{PAPER_LABEL[x]}</option>)}</Sel>
        </div>
        <Area label="Footer note" rows={3} value={v.footerNote} disabled={off} onChange={(e) => p.patch({ footerNote: e.target.value })} hint="Printed at the bottom of every invoice, quotation, order and challan" />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} onCancel={() => window.location.reload()} />}
    </>
  );
}
