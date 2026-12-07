"use client";
import { useRef } from "react";
import type { Prefs } from "@dhagabook/shared";
import { Area, Btn, Card, Ico, Input, PageHead } from "../../components/ds";
import { SaveBar, ToggleRow, usePref } from "./ui";

const TEMPLATES: { id: Prefs["branding"]["template"]; label: string }[] = [{ id: "classic", label: "Classic" }, { id: "modern", label: "Modern" }, { id: "simple", label: "Simple" }, { id: "photos", label: "With photos" }];

export function Branding() {
  const p = usePref("branding");
  const file = useRef<HTMLInputElement>(null);
  if (!p.v) return <Card><p className="muted">Loading…</p></Card>;
  const v = p.v, off = !p.canEdit;
  const pick = (f?: File) => {
    if (!f || !f.type.startsWith("image/") || f.size > 250_000) return p.patch({}); // up to 250 KB; larger files would slow every invoice
    const r = new FileReader();
    r.onload = () => p.patch({ logo: String(r.result) });
    r.readAsDataURL(f);
  };
  return (
    <>
      <PageHead title="Logo and print look" sub="Choose how invoices, challans and labels look" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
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
      <Card title="Invoice template">
        <div className="set-g3" style={{ gridTemplateColumns: "repeat(4,minmax(0,1fr))" }}>
          {TEMPLATES.map((t) => <button key={t.id} type="button" className="set-opt" aria-pressed={v.template === t.id} disabled={off} onClick={() => p.patch({ template: t.id })}><i aria-hidden="true" />{t.label}</button>)}
        </div>
        <ToggleRow title="Show product photos on invoice" sub="Small photo next to each item" on={v.showPhotos} disabled={off} onChange={(x) => p.patch({ showPhotos: x })} />
        <ToggleRow title="Show UPI QR on invoice" sub="Customers can pay by scanning" on={v.showUpiQr} disabled={off} onChange={(x) => p.patch({ showUpiQr: x })} />
        <ToggleRow title="Show terms and bank details" sub="At the bottom of the page" on={v.showTerms} disabled={off} onChange={(x) => p.patch({ showTerms: x })} />
      </Card>
      <Card title="Print size">
        <div className="set-g2">
          <Input label="Invoice paper" value={v.invoicePaper} disabled={off} onChange={(e) => p.patch({ invoicePaper: e.target.value })} />
          <Input label="Challan paper" value={v.challanPaper} disabled={off} onChange={(e) => p.patch({ challanPaper: e.target.value })} />
          <Input label="Thermal receipt" value={v.thermal} disabled={off} onChange={(e) => p.patch({ thermal: e.target.value })} />
          <Input label="Label size" value={v.labelSize} disabled={off} onChange={(e) => p.patch({ labelSize: e.target.value })} />
        </div>
        <Area label="Invoice footer note" rows={3} value={v.footerNote} disabled={off} onChange={(e) => p.patch({ footerNote: e.target.value })} />
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} onCancel={() => window.location.reload()} />}
    </>
  );
}
