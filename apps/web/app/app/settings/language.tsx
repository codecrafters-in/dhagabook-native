"use client";
import { APP_LANGUAGES } from "@dhagabook/shared";
import { Card, Input, PageHead } from "../../components/ds";
import { useI18n } from "../../lib/i18n";
import { SaveBar, usePref } from "./ui";

const SHIPPED = ["en", "hi", "gu"]; // languages the app screens are translated into so far

export function Language() {
  const p = usePref("language");
  const { setLang } = useI18n();
  if (!p.v) return <Card><p className="muted">Loading…</p></Card>;
  const v = p.v, off = !p.canEdit;
  return (
    <>
      <PageHead title="Language" sub="Choose the language for menus and printed bills" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="App language">
        <div className="set-lang">
          {APP_LANGUAGES.map(([code, name]) => (
            <button key={code} type="button" aria-pressed={v.appLanguage === code} disabled={off} onClick={() => { p.patch({ appLanguage: code }); if (SHIPPED.includes(code)) setLang(code as "en"); }}>{name}</button>
          ))}
        </div>
        {!SHIPPED.includes(v.appLanguage) && <p className="sub" style={{ margin: 0 }}>Menus for this language are not translated yet. They stay in English.</p>}
      </Card>
      <Card title="Printed bill language">
        <div className="set-g2">
          <Input label="Invoice language" value={v.invoiceLanguage} disabled={off} onChange={(e) => p.patch({ invoiceLanguage: e.target.value })} />
          <Input label="Show item name also in" value={v.itemNameAlso} disabled={off} onChange={(e) => p.patch({ itemNameAlso: e.target.value })} />
        </div>
      </Card>
      {!off && <SaveBar busy={p.busy} saved={p.saved} error={p.error} onSave={() => void p.save()} />}
    </>
  );
}
