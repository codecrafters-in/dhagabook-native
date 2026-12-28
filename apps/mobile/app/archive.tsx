import { useState } from "react";
import { View } from "react-native";
import type { ArchivePage } from "@dhagabook/shared";
import { ArchiveRows } from "../lib/archive-list";
import { SearchBar } from "../lib/ui-items";
import { Chips, Screen, Txt, t } from "../lib/ui";

/** Everything that was deleted or archived anywhere in the app. Bring it back, or delete it for good. */
export default function Archive() {
  const [q, setQ] = useState(""), [kind, setKind] = useState(""), [kinds, setKinds] = useState<ArchivePage["kinds"]>([]);
  return (
    <Screen title="Archive" top={<>
      <SearchBar value={q} onChange={setQ} placeholder="Search the Archive" />
      {kinds.length > 1 ? <View style={{ marginHorizontal: -16 }}><Chips inset={16} value={kind} onChange={setKind} items={[{ value: "", label: "All" }, ...kinds.map((k) => ({ value: k.kind, label: `${k.type} (${k.n})` }))]} /></View> : null}
    </>}>
      <Txt size={13} tone={t.muted}>Everything you delete comes here first. Bring it back any time, or delete it for good.</Txt>
      <ArchiveRows kinds={kind} q={q} onData={(d) => setKinds(d.kinds)} />
    </Screen>
  );
}
