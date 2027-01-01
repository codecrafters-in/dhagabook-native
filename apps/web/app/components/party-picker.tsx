"use client";
import { partyWord } from "@dhagabook/shared";
import { useEffect, useId, useRef, useState } from "react";
import type { PartyListItem } from "@dhagabook/shared";
import { parties } from "../lib/api";
import { useSession } from "../app/session";
import { Ico } from "./ds";
import { NewParty } from "./new-party";
import { useDebounced } from "./use-debounced";

/** The party box every document uses, in the design's style: a select-looking field you can type into. Arrow keys and Enter work; stale searches are cancelled. */
export function PartyPicker({ label, kind, value, hint, onPick, disabled }: { label: string; kind?: string; value?: string; hint?: string; onPick: (p: PartyListItem) => void; disabled?: boolean }) {
  const s = useSession();
  const id = useId();
  const [q, setQ] = useState<string | null>(null);
  const dq = useDebounced(q ?? "", 200);
  const [list, setList] = useState<PartyListItem[]>([]);
  const [open, setOpen] = useState(false);
  const [i, setI] = useState(0);
  const ac = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    ac.current?.abort();
    const c = (ac.current = new AbortController());
    (dq.trim() ? parties.search(s.team.id, dq.trim(), kind, c.signal) : parties.list(s.team.id, { kind }, c.signal).then((p) => p.items.slice(0, 10))).then((r) => { setList(r); setI(0); }, () => undefined);
    return () => c.abort();
  }, [dq, kind, s.team.id, open]);

  const choose = (p: PartyListItem) => { onPick(p); setQ(null); setOpen(false); };
  // Not in the list: add them right here, with phone and GSTIN, instead of leaving the bill.
  const typed = (q ?? "").trim(), who = kind === "customer" || kind === "vendor" ? kind : null;
  const canAdd = !!who && s.can("parties", "create") && !list.some((p) => p.name.toLowerCase() === typed.toLowerCase());
  const [adding, setAdding] = useState<string | null>(null);
  return (
    <div className="sl-pick">
      <label className="fld" htmlFor={id}>{label}
        <span className="box"><input id={id} role="combobox" aria-expanded={open && list.length > 0} aria-controls={`${id}-list`} aria-autocomplete="list" autoComplete="off" disabled={disabled}
          value={q ?? value ?? ""} placeholder="Name, phone or GSTIN"
          onFocus={() => { if (!value) setOpen(true); }} onClick={() => setOpen(true)} onBlur={() => setTimeout(() => { setOpen(false); setQ(null); }, 150)}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setI((x) => Math.max(0, Math.min(x + 1, list.length - 1))); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setI((x) => Math.max(x - 1, 0)); }
            else if (e.key === "Enter" && open && list[i]) { e.preventDefault(); choose(list[i]!); }
            else if (e.key === "Enter" && open && canAdd && typed) { e.preventDefault(); setAdding(typed); setOpen(false); }
            else if (e.key === "Escape") setOpen(false);
          }} /><Ico n="chevron" size={16} className="box-i" /></span>
        {hint && <span className="hint">{hint}</span>}
      </label>
      {open && (list.length > 0 || canAdd) && (
        <ul id={`${id}-list`} className="res" role="listbox" aria-label={`${label} results`}>
          {list.map((p, n) => <li key={p.id} role="option" aria-selected={n === i} onMouseDown={(e) => { e.preventDefault(); choose(p); }}><span>{p.name}</span><small>{p.phone || p.city}</small></li>)}
          {canAdd && <li role="option" aria-selected={false} className="res-add" onMouseDown={(e) => { e.preventDefault(); setAdding(typed); setOpen(false); }}><span>{typed ? `+ Add “${typed}” as a new ${partyWord(who!)}` : `+ Add a new ${partyWord(who!)}`}</span></li>}
        </ul>
      )}
      {adding !== null && who && <NewParty kind={who} typed={adding} onClose={() => setAdding(null)} onDone={(p) => { setAdding(null); choose(p); }} />}
    </div>
  );
}
