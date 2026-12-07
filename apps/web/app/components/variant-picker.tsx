"use client";
import { useEffect, useRef, useState } from "react";
import type { MasterItem, SalesItem } from "@dhagabook/shared";
import { settings, sales } from "../lib/api";
import { useSession } from "../app/session";
import { Ico, Swatch } from "./ds";
import { useDebounced } from "./use-debounced";

/** "Indigo · 58 inch · CP-1042": colour, width and design code under the product name. */
export const itemSub = (i: { colour: string; size: string; designNo: string }) => [i.colour, i.size, i.designNo].filter(Boolean).join(" · ");

/** The "Add item" panel: search by name, code or scan, narrow by category, press a colour/width to add it. */
export function ItemPicker({ partyId, purchase, onPick, onClose }: { partyId?: string; purchase?: boolean; onPick: (i: SalesItem) => void; onClose: () => void }) {
  const s = useSession();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 200);
  const [cats, setCats] = useState<MasterItem[]>([]);
  const [cat, setCat] = useState("");
  const [found, setFound] = useState<SalesItem[] | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { void settings.masters(s.team.id, "categories").then((c) => setCats(c.slice(0, 5)), () => undefined); }, [s.team.id]);
  useEffect(() => {
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), partyId, c.signal, !!purchase, cat || undefined).then(setFound, () => undefined);
    return () => c.abort();
  }, [dq, cat, partyId, purchase, s.team.id]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node) && !(e.target as HTMLElement).closest("[data-picker-btn]")) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", away); document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); document.removeEventListener("keydown", esc); };
  }, [onClose]);
  return (
    <div className="fpop sl-ip" ref={ref} style={{ top: "calc(100% + 6px)", width: 480 }} role="dialog" aria-label="Add item">
      <label className="searchbox" style={{ width: "100%" }}><Ico n="search" size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search product, code or scan" aria-label="Search product, code or scan" /></label>
      <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, maxHeight: 320, overflow: "auto" }} role="listbox" aria-label="Items">
        {found === null ? <p className="empty">Loading…</p> : found.length === 0 ? <p className="empty">Nothing matches. Try the design number or colour.</p>
          : found.map((i) => (
            <button type="button" role="option" aria-selected={false} key={i.variantId} className="row" onClick={() => onPick(i)}>
              <Swatch hex={i.hex ?? "#DDD0B6"} size={44} />
              <span className="two"><strong>{i.name}</strong><small>{[i.colour, i.size].filter(Boolean).join(" · ")}</small></span>
              <span className={`pill ${i.stock > 0 ? "green" : "red"}`}>{i.stock.toLocaleString("en-IN")} m in stock</span>
            </button>))}
      </div>
    </div>
  );
}
