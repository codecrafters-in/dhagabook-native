"use client";
import { useEffect, useRef, useState } from "react";
import type { MasterItem, SalesItem } from "@dhagabook/shared";
import { settings, sales } from "../lib/api";
import { useSession } from "../app/session";
import { Ico, Swatch } from "./ds";
import { useDebounced } from "./use-debounced";

/** "Indigo · 58 inch · CP-1042": colour, width and design code under the product name. */
export const itemSub = (i: { colour: string; size: string; designNo: string }) => [i.colour, i.size, i.designNo].filter(Boolean).join(" · ");

/** Type-to-add search that lives above the items table. Arrow keys and Enter add the highlighted item and jump to its quantity; a click adds and stays open. */
export function ItemSearch({ partyId, purchase, qtyOf, onPick, inputRef }: { partyId?: string; purchase?: boolean; qtyOf: (variantId: string) => number; onPick: (i: SalesItem, byKey: boolean) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
  const s = useSession();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 150);
  const [cats, setCats] = useState<MasterItem[]>([]);
  const [cat, setCat] = useState("");
  const [found, setFound] = useState<SalesItem[] | null>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { void settings.masters(s.team.id, "categories").then((c) => setCats(c.slice(0, 5)), () => undefined); }, [s.team.id]);
  useEffect(() => {
    if (!open) return;
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), partyId, c.signal, !!purchase, cat || undefined).then((r) => { setFound(r); setHi(0); }, () => undefined);
    return () => c.abort();
  }, [dq, cat, partyId, purchase, s.team.id, open]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, []);
  useEffect(() => { box.current?.querySelector("[data-hi='1']")?.scrollIntoView({ block: "nearest" }); }, [hi, found]);
  const list = found ?? [];
  const pick = (i: SalesItem, byKey: boolean) => { onPick(i, byKey); if (byKey) { setOpen(false); setQ(""); } };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(list.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const i = list[hi]; if (open && i) pick(i, true); }
    else if (e.key === "Escape") setOpen(false);
  };
  let last = "";
  return (
    <div className="sl-is" ref={box}>
      <label className="searchbox" style={{ width: "100%" }}>
        <Ico n="search" size={18} />
        <input ref={inputRef} role="combobox" aria-expanded={open} aria-controls="item-list" aria-label="Add item" value={q} autoComplete="off" onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onKeyDown={key}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }} placeholder="Add item: type name, design no, colour or scan a barcode, then press Enter" />
      </label>
      {open && (
        <div className="fpop sl-ip" style={{ top: "calc(100% + 6px)", width: "min(720px, calc(100vw - 48px))" }}>
          <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
          <div id="item-list" role="listbox" aria-label="Items" style={{ display: "flex", flexDirection: "column", gap: 4, maxHeight: 360, overflow: "auto" }}>
            {found === null ? <p className="empty">Loading…</p> : list.length === 0 ? <p className="empty">Nothing matches. Try the design number or colour.</p>
              : list.map((i, n) => {
                const head = `${i.name}|${i.designNo}`; const showHead = head !== last; last = head; const added = qtyOf(i.variantId);
                return (
                  <div key={i.variantId} style={{ display: "contents" }}>
                    {showHead && <div className="grp" aria-hidden="true"><strong>{i.name}</strong>{i.designNo && <span>{i.designNo}</span>}</div>}
                    <button type="button" role="option" aria-selected={n === hi} data-hi={n === hi ? "1" : "0"} className={`row${n === hi ? " hi" : ""}`} onMouseMove={() => setHi(n)} onClick={() => pick(i, false)}>
                      <Swatch hex={i.hex ?? "#DDD0B6"} size={32} />
                      <span className="two"><strong>{[i.colour, i.size].filter(Boolean).join(" · ") || i.name}</strong><small>{i.name}{i.designNo ? ` · ${i.designNo}` : ""}</small></span>
                      <span className="rt">{i.rate > 0 ? `₹${i.rate.toLocaleString("en-IN")}` : ""}</span>
                      <span className={`pill ${i.stock > 0 ? "green" : "red"}`}>{i.stock.toLocaleString("en-IN")} m</span>
                      {added > 0 && <span className="pill blue">{added} added</span>}
                    </button>
                  </div>);
              })}
          </div>
          <span className="muted" style={{ fontSize: 12 }}>↑ ↓ to move, Enter to add and set the quantity, click to add several, Esc to close.</span>
        </div>)}
    </div>
  );
}
