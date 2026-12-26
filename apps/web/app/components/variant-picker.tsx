"use client";
import { useEffect, useRef, useState } from "react";
import { roundQty, type MasterItem, type SalesItem } from "@dhagabook/shared";
import { QtyInput } from "./qty-input";
import { imgSrc, sales, settings } from "../lib/api";
import { useSession } from "../app/session";
import { colourHex } from "../lib/colours";
import { Ico, Swatch, SkelBlock } from "./ds";
import { StockPill } from "./stock-quick";
import { useDebounced } from "./use-debounced";

/** "Indigo · 58 inch · CP-1042": colour, width and design code under the product name. */
export const itemSub = (i: { colour: string; size: string; designNo: string }) => [i.colour, i.size, i.designNo].filter(Boolean).join(" · ");

/** Type-to-add search that lives above the items table. Arrow keys and Enter add the highlighted item and jump to its quantity; a click adds and stays open. */
export function ItemSearch({ partyId, purchase, qtyOf, onPick, onNew, inputRef }: { /** Offers to make a product that is not there yet, with what was typed as its name. */ onNew?: (typed: string) => void; partyId?: string; purchase?: boolean; qtyOf: (variantId: string) => number; onPick: (i: SalesItem, byKey: boolean) => void; inputRef: React.RefObject<HTMLInputElement | null> }) {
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
  const make = () => { if (!onNew) return; setOpen(false); onNew(q.trim()); setQ(""); };
  const key = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(list.length - 1, h + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(0, h - 1)); }
    else if (e.key === "Enter") { e.preventDefault(); const i = list[hi]; if (open && i) pick(i, true); else if (open && found && q.trim() === dq.trim() && /[^\d\s-]/.test(q)) make(); }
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
            {found === null ? <SkelBlock lines={3} /> : list.length === 0 ? <p className="empty">{q.trim() ? `"${q.trim()}" is not in your products yet.` : "No products yet."}</p>
              : list.map((i, n) => {
                const head = `${i.name}|${i.designNo}`; const showHead = head !== last; last = head; const added = qtyOf(i.variantId);
                return (
                  <div key={i.variantId} style={{ display: "contents" }}>
                    {showHead && <div className="grp" aria-hidden="true"><strong>{i.name}</strong>{i.designNo && <span>{i.designNo}</span>}</div>}
                    <button type="button" role="option" aria-selected={n === hi} data-hi={n === hi ? "1" : "0"} className={`row${n === hi ? " hi" : ""}`} onMouseMove={() => setHi(n)} onClick={() => pick(i, false)}>
                      <Thumb src={i.thumbUrl} hex={i.hex} name={i.colour} size={32} />
                      <span className="two"><strong>{[i.colour, i.size].filter(Boolean).join(" · ") || i.name}</strong><small>{i.name}{i.designNo ? ` · ${i.designNo}` : ""}</small></span>
                      <span className="rt">{i.rate > 0 ? `₹${i.rate.toLocaleString("en-IN")}` : "No price yet"}</span>
                      {!i.service && <span className={`pill ${i.stock > 0 ? "green" : "red"}`}>{have(i.stock, i.unit)}</span>}
                      {added > 0 && <span className="pill blue">{added} added</span>}
                    </button>
                  </div>);
              })}
          </div>
          {onNew && <button type="button" className="ip-new" onClick={make}><Ico n="plus" size={16} />{q.trim() ? `Add "${q.trim()}" as a new item` : "New item"}</button>}
          <span className="muted" style={{ fontSize: 12 }}>↑ ↓ to move, Enter to add and set the quantity, click to add several, Esc to close.</span>
        </div>)}
    </div>
  );
}

/** "12 pcs": how much is in stock, in the unit the item is sold in. */
const have = (n: number, unit?: string) => `${n.toLocaleString("en-IN")}${unit ? ` ${unit}` : " in stock"}`;
const STEP = 1;
/** A colour or product photo, round and small; falls back to the colour swatch when there is no photo. */
export function Thumb({ src, hex, size, name }: { src: string | null; hex: string | null; size: number; name?: string | null }) {
  return src ? <img src={imgSrc(src)} alt="" width={size} height={size} loading="lazy" className="ib-img" style={{ width: size, height: size }} /> : <Swatch hex={(hex === "#2E8B7A" ? colourHex(name) : null) ?? hex ?? colourHex(name) ?? "#DDD0B6"} size={size} />;
}
/** Full product list for picking: press Add on a row, then use minus and plus (or type) to set the quantity. Changes apply to the document straight away. */
export function ItemBrowser({ partyId, purchase, qtyOf, onSet, onNew, onClose }: { onNew?: (typed: string) => void; partyId?: string; purchase?: boolean; qtyOf: (variantId: string) => number; onSet: (item: SalesItem, qty: number) => void; onClose: () => void }) {
  const s = useSession();
  const [q, setQ] = useState(""); const dq = useDebounced(q, 200);
  const [cats, setCats] = useState<MasterItem[]>([]);
  const [cat, setCat] = useState("");
  const [found, setFound] = useState<SalesItem[] | null>(null);
  const [, bump] = useState(0);
  const [pop, setPop] = useState<{ key: string; colour: string } | null>(null);
  useEffect(() => { void settings.masters(s.team.id, "categories").then((c) => setCats(c.slice(0, 8)), () => undefined); }, [s.team.id]);
  useEffect(() => {
    const c = new AbortController();
    sales.items(s.team.id, dq.trim(), partyId, c.signal, !!purchase, cat || undefined).then(setFound, () => undefined);
    return () => c.abort();
  }, [dq, cat, partyId, purchase, s.team.id]);
  useEffect(() => { const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { if (pop) setPop(null); else onClose(); } }; document.addEventListener("keydown", esc); return () => document.removeEventListener("keydown", esc); }, [onClose, pop]);
  const set = (i: SalesItem, n: number) => { onSet(i, Math.max(0, roundQty(n))); setTimeout(() => bump((x) => x + 1), 0); };
  const byDesign = new Map<string, SalesItem[]>();
  for (const i of found ?? []) { const k = `${i.name}|${i.designNo}`; byDesign.set(k, [...(byDesign.get(k) ?? []), i]); }
  const ctl = (i: SalesItem) => {
    const n = qtyOf(i.variantId); const nm = `${i.name} ${i.colour} ${i.size}`;
    return n === 0 ? <button type="button" className="btn soft ib-add" aria-label={`Add ${nm}`} onClick={() => set(i, STEP)}><Ico n="plus" size={16} />Add</button> : (
      <span className="ib-step">
        <button type="button" aria-label={`Less ${nm}`} onClick={() => set(i, n - STEP)}>−</button>
        <QtyInput aria-label={`Quantity of ${nm}`} value={n} onChange={(q) => set(i, q)} />
        <button type="button" aria-label={`More ${nm}`} onClick={() => set(i, n + STEP)}>+</button>
      </span>);
  };
  const chosen = (found ?? []).filter((i) => qtyOf(i.variantId) > 0);
  return (
    <div className="mdl-bg" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="mdl ib" role="dialog" aria-modal="true" aria-label="Choose products">
        <div className="mdl-h"><h2>Choose products</h2><button type="button" className="iconbtn" aria-label="Close" onClick={onClose}><Ico n="close" /></button></div>
        <div className="ib-top">
          <label className="searchbox" style={{ width: "100%" }}><Ico n="search" size={18} /><input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name, design no or colour" aria-label="Search products" /></label>
          <div className="pills" role="group" aria-label="Category"><button type="button" aria-pressed={cat === ""} onClick={() => setCat("")}>All</button>{cats.map((c) => <button type="button" key={c.id} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>{c.name}</button>)}</div>
        </div>
        <div className="ib-body">
          {found === null ? <SkelBlock lines={3} /> : byDesign.size === 0 ? <p className="empty">{q.trim() ? `"${q.trim()}" is not in your products yet.` : "No products yet."}</p>
            : [...byDesign.entries()].map(([k, rows]) => {
              const colours = [...new Set(rows.map((i) => i.colour).filter(Boolean))], sizes = [...new Set(rows.map((i) => i.size).filter(Boolean))];
              const nOf = (i: SalesItem) => qtyOf(i.variantId);
              const added = rows.filter((i) => nOf(i) > 0); const m = added.reduce((a, i) => a + nOf(i), 0);
              const stockSum = rows.reduce((a, i) => a + i.stock, 0), unit = rows[0]!.unit;
              const sub = [colours.length ? `${colours.length} colour${colours.length > 1 ? "s" : ""}` : "", sizes.length ? `${sizes.length} size${sizes.length > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ");
              return (
                <button type="button" key={k} className={`ib-prod${added.length ? " on" : ""}`} aria-label={`${rows[0]!.name}, choose colour and size`} onClick={() => setPop({ key: k, colour: (added[0] ?? rows[0]!).colour })}>
                  <span className="ib-sw">{rows.find((i) => i.thumbUrl) ? <Thumb src={rows.find((i) => i.thumbUrl)!.thumbUrl} hex={null} size={44} /> : (colours.length ? colours : [""]).slice(0, 4).map((c) => <Swatch key={c} hex={rows.find((i) => i.colour === c)?.hex ?? colourHex(c) ?? "#DDD0B6"} size={22} />)}</span>
                  <span className="two"><strong>{rows[0]!.name}</strong><small>{[rows[0]!.designNo, sub].filter(Boolean).join(" · ")}</small></span>
                  {added.length > 0 && <span className="pill blue">{added.length} added · {m}{unit ? ` ${unit}` : ""}</span>}
                  {!rows[0]!.service && <span className={`pill ${stockSum > 0 ? "green" : "red"}`}>{have(stockSum, unit)}</span>}
                  <Ico n="chevron" size={18} />
                </button>);
            })}
        </div>
        <div className="mdl-f"><span className="muted" style={{ marginInlineEnd: "auto", alignSelf: "center" }}>{chosen.length ? `${chosen.length} item${chosen.length > 1 ? "s" : ""} added` : `Press Add on a row. Plus and minus change it by 1, or type a number.`}</span>{onNew && <button type="button" className="btn ghost" onClick={() => onNew(q.trim())}>New item</button>}<button type="button" className="btn" onClick={onClose}>Done</button></div>
      </div>
      {pop && (() => {
        const rows = byDesign.get(pop.key) ?? []; const colours = [...new Set(rows.map((i) => i.colour).filter(Boolean))];
        const mine = rows.filter((i) => i.colour === pop.colour);
        const miss = mine.filter((i) => qtyOf(i.variantId) === 0);
        const others = [...new Set(mine.filter((i) => qtyOf(i.variantId) > 0).map((i) => i.size))].map((z) => ({ z, items: rows.filter((i) => i.size === z && i.colour !== pop.colour && qtyOf(i.variantId) === 0) })).filter((x) => x.items.length > 0);
        return (
          <div className="mdl-bg ib-pop" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) setPop(null); }}>
            <div className="mdl" role="dialog" aria-modal="true" aria-label={`${rows[0]?.name ?? "Product"}, ${pop.colour || "colour"} and size`} style={{ width: 460 }}>
              <div className="mdl-h"><h2>{rows[0]?.name}</h2><button type="button" className="iconbtn" aria-label="Close colour and size" onClick={() => setPop(null)}><Ico n="close" /></button></div>
              <div className="mdl-b">
                {colours.length > 0 && <div className="ib-chips" role="group" aria-label="Colour">{colours.map((c) => <button type="button" key={c} className={`ib-chip${c === pop.colour ? " on" : ""}`} aria-pressed={c === pop.colour} onClick={() => setPop({ key: pop.key, colour: c })}><Thumb src={rows.find((i) => i.colour === c && i.colourImage)?.thumbUrl ?? null} hex={rows.find((i) => i.colour === c)?.hex ?? null} name={c} size={28} />{c}</button>)}</div>}
                {mine[0]?.thumbUrl && <div className="ib-prev"><Thumb src={mine[0].thumbUrl} hex={null} size={96} /><span>{mine[0].colourImage ? `${pop.colour} photo` : "Product photo"}</span></div>}
                <div className="ib-sizes">
                  {mine.map((i) => (
                    <div className="ib-r" key={i.variantId}>
                      <span className="two"><strong>{i.size || i.colour || "Quantity"}</strong><small>{i.rate > 0 ? `₹${i.rate.toLocaleString("en-IN")}` : ""}</small></span>
                      {!i.service && <StockPill variantId={i.variantId} label={`${i.name} ${i.colour} ${i.size}`} stock={i.stock} unit={i.unit ? ` ${i.unit}` : ""} onChange={(n) => setFound((f) => (f ?? []).map((x) => (x.variantId === i.variantId ? { ...x, stock: n } : x)))} />}
                      {ctl(i)}
                    </div>))}
                </div>
                {(miss.length > 1 || others.length > 0) && (
                  <div className="ib-sg" aria-label="Suggestions"><span>Also add:</span>
                    {miss.length > 1 && <button type="button" onClick={() => miss.forEach((i) => set(i, 1))}>+ All sizes of {pop.colour || "this colour"}</button>}
                    {others.slice(0, 3).map((x) => <button type="button" key={x.z} onClick={() => x.items.forEach((i) => set(i, 1))}>+ {x.z} in all other colours</button>)}
                  </div>)}
              </div>
              <div className="mdl-f"><button type="button" className="btn" onClick={() => setPop(null)}>Done</button></div>
            </div>
          </div>);
      })()}
    </div>
  );
}
