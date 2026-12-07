"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { ProductDetail, ProductListItem } from "@dhagabook/shared";
import { catalog } from "../lib/api";
import { useSession } from "../app/session";
import { useDebounced } from "./use-debounced";

export interface PickedVariant { id: string; sku: string; label: string }

/** Search a design, then press the size/colour you want. Used by every stock document. */
export function VariantPicker({ onPick }: { onPick: (v: PickedVariant) => void }) {
  const s = useSession();
  const id = useId();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const [found, setFound] = useState<ProductListItem[]>([]);
  const [prod, setProd] = useState<ProductDetail | null>(null);
  const ac = useRef<AbortController | null>(null);
  useEffect(() => {
    ac.current?.abort();
    if (!dq.trim()) { setFound([]); return; }
    const c = (ac.current = new AbortController());
    catalog.list(s.team.id, { q: dq.trim() }, c.signal).then((r) => setFound(r.items.slice(0, 8)), () => undefined);
    return () => c.abort();
  }, [dq, s.team.id]);
  return (
    <div className="combo">
      <label className="field" htmlFor={id}>Find a design</label>
      <input id={id} value={q} autoComplete="off" placeholder="Design number or name" onChange={(e) => { setQ(e.target.value); setProd(null); }}
        style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} />
      {!prod && found.length > 0 && <ul aria-label="Designs">{found.map((p) => <li key={p.id} role="option" aria-selected={false} onClick={() => catalog.get(s.team.id, p.id).then((d) => { setProd(d); setFound([]); })}><span>{p.designNo}</span><span className="muted">{p.name}</span></li>)}</ul>}
      {prod && (
        <div className="chips" style={{ marginTop: 8 }} role="group" aria-label={`Variants of ${prod.designNo}`}>
          {prod.variants.filter((v) => !v.archived).map((v) => <button key={v.id} type="button" className="chip" onClick={() => onPick({ id: v.id, sku: v.sku, label: `${prod.designNo} · ${v.size}${v.colour ? ` · ${v.colour}` : ""}` })}>{v.size}{v.colour ? ` ${v.colour}` : ""}</button>)}
        </div>
      )}
    </div>
  );
}
