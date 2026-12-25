"use client";
import { roundQty } from "@dhagabook/shared";
import { useState } from "react";
import { sales } from "../lib/api";
import { Input, Tbl } from "./ds";
import { useSession } from "../app/session";

export interface CountLine { variantId: string; sku: string; name: string; sub: string; max: number }

/** Scan box plus the counted-so-far table. One scan adds one piece to the matching line; a wrong item or an extra piece is refused with a message. */
export function ScanCount({ lines, counts, onCount, noun, label, noTable }: { noTable?: boolean; lines: CountLine[]; counts: Record<string, number>; onCount: (variantId: string, n: number) => void; noun: string; label: string }) {
  const s = useSession();
  const [code, setCode] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; t: string }>();
  async function go() {
    const q = code.trim(); if (!q) return;
    setCode("");
    let l = lines.find((x) => x.sku.toLowerCase() === q.toLowerCase());
    if (!l) { const f = await sales.items(s.team.id, q).catch(() => []); const hit = f.find((i) => i.sku.toLowerCase() === q.toLowerCase()) ?? f[0]; l = hit && lines.find((x) => x.variantId === hit.variantId); }
    if (!l) return setMsg({ ok: false, t: `${q} is not on this ${noun}.` });
    const n = (counts[l.variantId] ?? 0) + 1;
    if (n > l.max) return setMsg({ ok: false, t: `${l.name}, ${l.sub}: already ${l.max} of ${l.max}. Nothing more to add.` });
    onCount(l.variantId, n);
    setMsg({ ok: true, t: `${l.name}, ${l.sub}: ${n} of ${l.max}` });
  }
  const done = lines.every((l) => (counts[l.variantId] ?? 0) >= l.max);
  return (
    <>
      <div className="sl-scan">
        <Input label={label} icon="scan" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } }} placeholder="Scan here, one scan counts one piece" />
        {msg && <p role="status" className={msg.ok ? "muted" : "err"} style={{ margin: 0 }}>{msg.t}</p>}
      </div>
      {!noTable && <Tbl min={420} head={[{ label: "Item" }, { label: "Counted", right: true }, { label: "Of", right: true }]}>
        {lines.map((l) => { const c = counts[l.variantId] ?? 0; return (
          <tr key={l.variantId}><td>{l.name}<br /><small className="muted">{l.sub}</small></td>
            <td className="r"><input aria-label={`Counted ${l.name} ${l.sub}`} type="number" min={0} step="any" inputMode="decimal" max={l.max} value={c} style={{ width: 72, minHeight: 40, textAlign: "end" }} onChange={(e) => onCount(l.variantId, Math.min(l.max, Math.max(0, roundQty(Number(e.target.value) || 0))))} /></td>
            <td className="r">{l.max}{c >= l.max ? " ✓" : ""}</td></tr>); })}
      </Tbl>}
      {!noTable && done && lines.length > 0 && <p className="muted" role="status" style={{ margin: 0 }}>Everything is counted.</p>}
    </>
  );
}
