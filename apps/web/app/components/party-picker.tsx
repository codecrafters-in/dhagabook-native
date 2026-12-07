"use client";
import { useEffect, useId, useRef, useState } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { parties } from "../lib/api";
import { useSession } from "../app/session";
import { useDebounced } from "./use-debounced";

/** The party picker every document uses: type, wait a moment, choose. Arrow keys and Enter work; stale searches are cancelled. */
export function PartyPicker({ label, kind, onPick }: { label: string; kind?: string; onPick: (p: PartyListItem) => void }) {
  const s = useSession();
  const id = useId();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 250);
  const [list, setList] = useState<PartyListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const ac = useRef<AbortController | null>(null);

  useEffect(() => {
    ac.current?.abort();
    if (!dq.trim()) { setList([]); return; }
    const c = (ac.current = new AbortController());
    parties.search(s.team.id, dq.trim(), kind, c.signal).then((r) => { setList(r); setI(0); setOpen(true); }, () => undefined);
    return () => c.abort();
  }, [dq, kind, s.team.id]);

  const choose = (p: PartyListItem) => { onPick(p); setQ(""); setList([]); setOpen(false); };
  return (
    <div className="combo">
      <label className="field" htmlFor={id}>{label}</label>
      <input id={id} role="combobox" aria-expanded={open && list.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" value={q} placeholder="Name, phone or GSTIN"
        style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }}
        onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setI((x) => Math.min(x + 1, list.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
          else if (e.key === "Enter" && open && list[i]) { e.preventDefault(); choose(list[i]!); }
          else if (e.key === "Escape") setOpen(false);
        }} />
      {open && list.length > 0 && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {list.map((p, n) => <li key={p.id} role="option" aria-selected={n === i} onMouseDown={(e) => { e.preventDefault(); choose(p); }}><span>{p.name}</span><span className="muted">{p.phone || p.city}</span></li>)}
        </ul>
      )}
    </div>
  );
}
