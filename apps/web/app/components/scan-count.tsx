"use client";
import { useState } from "react";
import type { BundleInfo } from "@dhagabook/shared";
import { sales } from "../lib/api";
import { Input, Tbl } from "./ds";
import { useSession } from "../app/session";

export interface CountLine { variantId: string; sku: string; name: string; sub: string; max: number; designNo?: string; size?: string; colour?: string }
export interface CountPackage { code: string; items: { variantId: string; qty: number }[] }

/**
 * Scan box plus the counted-so-far table. One scan of a piece adds one to the matching line. A package code adds everything in that package, once;
 * a bundle code adds the pieces of the bundle. A wrong item or an extra piece is refused with a message.
 */
export function ScanCount({ lines, counts, setCounts, noun, label, noTable, packages, bundles }: {
  lines: CountLine[]; counts: Record<string, number>; setCounts: (c: Record<string, number>) => void; noun: string; label: string; noTable?: boolean; packages?: CountPackage[]; bundles?: BundleInfo[];
}) {
  const s = useSession();
  const [code, setCode] = useState(""); const [msg, setMsg] = useState<{ ok: boolean; t: string }>();
  const [seen, setSeen] = useState<string[]>([]);
  const fail = (t: string) => setMsg({ ok: false, t });
  /** Add pieces to the counts, or refuse the whole scan when any line would go over what is needed. */
  function add(adds: { variantId: string; qty: number }[], ok: string) {
    const next = { ...counts };
    for (const a of adds) {
      const l = lines.find((x) => x.variantId === a.variantId);
      if (!l) return fail(`That does not match this ${noun}.`);
      next[a.variantId] = (next[a.variantId] ?? 0) + a.qty;
      if (next[a.variantId]! > l.max) return fail(`${l.name}, ${l.sub}: only ${l.max} are needed on this ${noun}. Nothing was added.`);
    }
    setCounts(next); setMsg({ ok: true, t: ok });
  }
  async function go() {
    const q = code.trim(); if (!q) return;
    setCode("");
    const same = (a: string) => a.toLowerCase() === q.toLowerCase();
    const pk = packages?.find((p) => same(p.code));
    if (pk) { if (seen.includes(pk.code)) return fail(`Package ${pk.code} is already scanned.`); setSeen([...seen, pk.code]); return add(pk.items, `Package ${pk.code}: ${pk.items.reduce((a, i) => a + i.qty, 0)} pieces counted`); }
    const b = bundles?.find((x) => same(x.code));
    if (b) {
      const adds = b.items.map((i) => ({ variantId: lines.find((l) => l.designNo === b.designNo && l.size === i.size && (l.colour ?? "") === i.colour)?.variantId ?? "", qty: i.qty }));
      if (adds.some((a) => !a.variantId)) return fail(`Bundle ${b.name} does not fit this ${noun}.`);
      return add(adds, `Bundle ${b.name}: ${adds.reduce((a, i) => a + i.qty, 0)} pieces counted`);
    }
    let l = lines.find((x) => same(x.sku));
    if (!l) { const f = await sales.items(s.team.id, q).catch(() => []); const hit = f.find((i) => same(i.sku)) ?? f[0]; l = hit && lines.find((x) => x.variantId === hit.variantId); }
    if (!l) return fail(`${q} is not on this ${noun}.`);
    const n = (counts[l.variantId] ?? 0) + 1;
    if (n > l.max) return fail(`${l.name}, ${l.sub}: already ${l.max} of ${l.max}. Nothing more to add.`);
    setCounts({ ...counts, [l.variantId]: n });
    setMsg({ ok: true, t: `${l.name}, ${l.sub}: ${n} of ${l.max}` });
  }
  const done = lines.every((l) => (counts[l.variantId] ?? 0) >= l.max);
  return (
    <>
      <div className="sl-scan">
        <Input label={label} icon="scan" value={code} onChange={(e) => setCode(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void go(); } }} placeholder="Scan a piece, a package or a bundle" />
        {msg && <p role="status" className={msg.ok ? "muted" : "err"} style={{ margin: 0 }}>{msg.t}</p>}
      </div>
      {!noTable && <Tbl min={420} head={[{ label: "Item" }, { label: "Counted", right: true }, { label: "Of", right: true }]}>
        {lines.map((l) => { const c = counts[l.variantId] ?? 0; return (
          <tr key={l.variantId}><td>{l.name}<br /><small className="muted">{l.sub}</small></td>
            <td className="r"><input aria-label={`Counted ${l.name} ${l.sub}`} type="number" min={0} max={l.max} value={c} style={{ width: 72, minHeight: 40, textAlign: "end" }} onChange={(e) => setCounts({ ...counts, [l.variantId]: Math.min(l.max, Math.max(0, Math.floor(Number(e.target.value) || 0))) })} /></td>
            <td className="r">{l.max}{c >= l.max ? " ✓" : ""}</td></tr>); })}
      </Tbl>}
      {!noTable && done && lines.length > 0 && <p className="muted" role="status" style={{ margin: 0 }}>Everything is counted.</p>}
    </>
  );
}
