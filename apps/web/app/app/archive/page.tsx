"use client";
import { useEffect, useState } from "react";
import type { ArchivePage } from "@dhagabook/shared";
import { ArchiveRows } from "../../components/archive-list";
import { PageHead, SearchBox } from "../../components/ds";

const nothing = () => undefined;

/** Everything that was deleted or archived anywhere in the app. Bring it back, or delete it for good. */
export default function Archive() {
  const [q, setQ] = useState(""), [kind, setKind] = useState(""), [d, setD] = useState<ArchivePage | null>(null);
  useEffect(() => { const k = new URLSearchParams(window.location.search).get("kind"); if (k) setKind(k); }, []);
  return (
    <>
      <PageHead title="Archive" sub="Everything you delete comes here first. Bring it back any time, or delete it for good." />
      <SearchBox value={q} onChange={setQ} placeholder="Search the Archive" />
      {(d?.kinds.length ?? 0) > 1 && <div className="pills" role="group" aria-label="Kind">
        <button type="button" aria-pressed={!kind} onClick={() => setKind("")}>All</button>
        {d!.kinds.map((k) => <button type="button" key={k.kind} aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>{k.type} ({k.n})</button>)}
      </div>}
      <ArchiveRows a={{ kinds: kind, changed: nothing }} q={q} onData={setD} />
    </>
  );
}
