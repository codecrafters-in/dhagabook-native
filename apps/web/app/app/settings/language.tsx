"use client";
import { Card, PageHead } from "../../components/ds";

/** English is the only language the screens and printed bills are written in. Other languages are not offered until they are fully translated. */
export function Language() {
  return (
    <>
      <PageHead title="Language" sub="The language of menus and printed bills" crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      <Card title="App language">
        <div className="set-lang"><button type="button" aria-pressed="true" disabled>English</button></div>
        <p className="sub" style={{ margin: 0 }}>English is the only language for now. Other languages will be added once every screen and printed bill is fully translated, so nothing shows half in English.</p>
      </Card>
    </>
  );
}
