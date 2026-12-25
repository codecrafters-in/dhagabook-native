"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import type { ProductDetail } from "@dhagabook/shared";
import { catalog, settings } from "../../lib/api";
import { parseCsv } from "../../lib/csv";
import { downloadBlob, pagesToPdf } from "../../lib/pdf";
import { rs, unitShort } from "../../lib/catalog";
import { Btn, Card, Empty, Fld, Ico, Input, PageHead, SearchBox, Sel, TabsBar, Tbl, usePop } from "../../components/ds";
import { Barcode, Qr } from "../../components/catalog-codes";
import { Modal, Switch } from "../../components/catalog-ui";
import { ErrorText } from "../../components/ui";
import { useSession } from "../session";

type Mode = "barcode" | "qr";
type Item = { variantId: string; name: string; designNo: string; colour: string; size: string; sku: string; ean13: string; price: number; unit: string; gsm: string; count: number };
const SIZES: Record<Mode, string[]> = { barcode: ["50 x 25 mm", "38 x 38 mm", "75 x 50 mm"], qr: ["50 x 30 mm", "38 x 38 mm", "75 x 50 mm"] };
const PAPERS = [["A4 sheet, 3 across", 3], ["A4 sheet, 4 across", 4], ["A4 sheet, 2 across", 2], ["Roll, 1 across", 1]] as const;
const SHOW: Record<Mode, [string, boolean][]> = {
  barcode: [["Product name", true], ["Color", true], ["Width", true], ["Price per meter", true], ["Company name", true], ["Product code", false], ["GSM", false]],
  qr: [["Product name", true], ["Color", true], ["Width", true], ["Price per meter", true], ["Company name", true], ["Roll length", false], ["Godown", false]],
};
const TABS: Record<Mode, string[]> = { barcode: ["Product labels", "Shelf labels", "Price tags"], qr: ["Roll and bundle labels", "Product QR", "Shop payment QR"] };

function toItems(p: ProductDetail): Item[] {
  const gsm = p.extra.find((e) => /gsm|weight/i.test(e.name))?.value ?? "";
  return p.variants.filter((v) => !v.archived).map((v) => ({ variantId: v.id, name: p.name, designNo: p.designNo, colour: v.colour ?? "", size: v.size, sku: v.sku, ean13: v.ean13, price: v.mrp ?? p.mrp, unit: unitShort(p.unitName, p.unitCode), gsm, count: 1 }));
}

export function LabelStudio({ mode }: { mode: Mode }) {
  const s = useSession();
  const tid = s.team.id;
  const [tab, setTab] = useState(0);
  const [items, setItems] = useState<Item[]>([]);
  const [size, setSize] = useState(SIZES[mode][0]!), [paper, setPaper] = useState<string>(mode === "qr" ? "Roll, 1 across" : "A4 sheet, 3 across"), [code, setCode] = useState<"CODE128" | "EAN13">("CODE128");
  const [show, setShow] = useState(Object.fromEntries(SHOW[mode]));
  const [start, setStart] = useState(1);
  const [company, setCompany] = useState(s.team.name);
  const [picker, setPicker] = useState(false), [err, setErr] = useState<string>();
  const printer = usePop();
  const printRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { void settings.company(tid).then((c) => c.legalName && setCompany(c.legalName), () => undefined); }, [tid]);
  useEffect(() => {
    const qs = new URLSearchParams(window.location.search);
    const ids = (qs.get("products") ?? "").split(",").filter(Boolean);
    if (ids.length) void Promise.all(ids.map((id) => catalog.get(tid, id))).then((ps) => setItems(ps.flatMap(toItems)), () => setErr("Could not load those products."));
  }, [tid]);

  const [w, h] = (size.match(/\d+/g) ?? ["50", "25"]).map(Number) as [number, number];
  const across = PAPERS.find(([n]) => n === paper)![1];
  const roll = paper.startsWith("Roll");
  const perSheet = roll ? 0 : across * Math.max(1, Math.floor(277 / h));
  const total = items.reduce((n, i) => n + i.count, 0);
  const sheets = roll ? 1 : Math.max(1, Math.ceil((total + start - 1) / perSheet));
  const first = items[0];
  const set = (id: string, count: number) => setItems((l) => l.map((i) => (i.variantId === id ? { ...i, count: Math.max(0, Math.min(999, count)) } : i)));
  const flat = useMemo(() => items.flatMap((i) => Array.from({ length: i.count }, () => i)), [items]);
  // The printed pages: A4 sheets with the label grid, or one label per page for a roll.
  const pageMm: [number, number] = roll ? [w, h] : [210, 297];
  const pages = useMemo(() => {
    const slots: (Item | null)[] = roll ? flat : [...Array.from({ length: start - 1 }, () => null), ...flat];
    const per = roll ? 1 : Math.max(1, perSheet);
    return Array.from({ length: Math.ceil(slots.length / per) }, (_, n) => slots.slice(n * per, n * per + per));
  }, [flat, roll, start, perSheet]);
  const download = async () => {
    if (!printRef.current) return;
    setBusy(true); setErr(undefined);
    try { downloadBlob(await pagesToPdf([...printRef.current.querySelectorAll<HTMLElement>(".lbl-page")], pageMm), `${mode === "qr" ? "qr" : "barcode"}-labels.pdf`); }
    catch { setErr("Could not make the PDF. Try Send to printer instead."); }
    finally { setBusy(false); }
  };
  const value = (i: Item) => (mode === "qr" || code === "EAN13" ? (mode === "qr" ? i.sku : i.ean13) : i.sku);
  const cell = (i: Item, key: string | number) => (
    <div key={key} className={`lblc lay${tab}`} style={{ width: `${w}mm`, height: `${h}mm` }}>
      <div className="lbl-top"><div className="lbl-t">{show["Product name"] && <strong>{i.name}</strong>}<span>{[show["Product code"] && i.designNo, show["Color"] && i.colour, show["Width"] && i.size, show["GSM"] && i.gsm && `${i.gsm} GSM`].filter(Boolean).join(" · ")}</span></div>{show["Price per meter"] && <strong>{rs(i.price)}{i.unit ? `/${i.unit}` : ""}</strong>}</div>
      <div className="lbl-code">{mode === "qr" ? <Qr code={value(i)} size={Math.max(40, h * 2)} /> : tab === 0 && <Barcode code={value(i)} format={code === "EAN13" ? "EAN13" : "CODE128"} height={Math.max(14, h)} width={1} fontSize={9} />}{mode === "qr" && <div className="lbl-roll">{show["Roll length"] && <span>{i.sku}</span>}</div>}</div>
      {show["Company name"] && <span className="lbl-co">{company}</span>}
    </div>
  );
  const importList = async (f: File) => {
    setErr(undefined);
    const rows = parseCsv(await f.text()).filter((r) => r[0]);
    const have = new Map(items.map((i) => [i.sku.toLowerCase(), i]));
    const found: Item[] = [];
    for (const [sku, n] of rows) {
      const q = (await catalog.list(tid, { q: sku!, limit: "5" })).items;
      for (const p of q) for (const it of toItems(await catalog.get(tid, p.id))) if (it.sku.toLowerCase() === sku!.toLowerCase() || it.ean13 === sku) found.push({ ...it, count: Number(n) || 1 });
    }
    if (!found.length) return setErr("No product matched the SKUs or barcodes in that file. Use one per row: sku,labels.");
    setItems((l) => [...l.filter((i) => !found.some((x) => x.variantId === i.variantId)), ...found]);
    void have;
  };

  if (mode === "qr" && tab === 2) return <ShopQr tab={tab} setTab={setTab} company={company} tid={tid} />;
  return (
    <>
      <PageHead title={mode === "qr" ? "QR labels" : "Barcode labels"} sub={mode === "qr" ? "Each roll or bundle gets a QR. Scan it to see length, color and stock." : "Print stickers for products, colors and sizes"}>
        <Link className="btn secondary" href={mode === "qr" ? "/app/barcode-labels" : "/app/qr-labels"}>{mode === "qr" ? "Barcode labels" : "QR labels"}</Link>
        <Btn kind="secondary" busy={busy} onClick={() => void download()} disabled={!total}>Download PDF</Btn>
        <div className="fwrap" ref={printer.ref}>
          <Btn icon="print" aria-expanded={printer.open} onClick={() => printer.setOpen(!printer.open)} disabled={!total}>Send to printer</Btn>
          {printer.open && (
            <div className="pop r" role="dialog" aria-label="Choose printer" style={{ minWidth: 300 }}>
              <span className="ph2">PRINT</span>
              <button type="button" className="pi" onClick={() => { printer.setOpen(false); window.print(); }}>Print labels, {size}</button>
              <button type="button" className="pi" onClick={() => { printer.setOpen(false); window.print(); }}>Print on an A4 sheet</button>
              <button type="button" className="pi" onClick={() => { printer.setOpen(false); void download(); }}>Save as PDF</button>
            </div>
          )}
        </div>
      </PageHead>
      <TabsBar items={TABS[mode].map((l, i) => ({ id: String(i), label: l }))} value={String(tab)} onChange={(v) => setTab(Number(v))} />
      <ErrorText>{err}</ErrorText>
      <div className="lbl-grid">
        <div className="lbl-col">
          <Card title="1. What to print">
            <div className="ph-a">
              <Btn kind="secondary" onClick={() => setPicker(true)}>Pick products</Btn>
              <label className="btn secondary">Import list<input type="file" accept=".csv,text/csv" hidden aria-label="Import list" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importList(f); }} /></label>
            </div>
            {items.length === 0 ? <Empty>Pick products to print labels for.</Empty> : (
              <Tbl min={420} head={[{ label: "Product and color" }, { label: "Width" }, { label: mode === "qr" ? "Labels" : "Labels", right: true, w: 110 }, { label: <span className="sr">Remove</span>, w: 48 }]}
                foot={<tfoot><tr><td>Total</td><td /><td className="r">{total}{mode === "qr" ? " rolls" : ""}</td><td /></tr></tfoot>}>
                {items.map((i) => (
                  <tr key={i.variantId}><td><b>{i.name}{i.colour ? `, ${i.colour}` : ""}</b></td><td>{i.size}</td>
                    <td className="r"><input className="plin" style={{ width: 70 }} type="number" min={0} max={999} aria-label={`Labels for ${i.name} ${i.colour} ${i.size}`} value={i.count} onChange={(e) => set(i.variantId, Number(e.target.value) || 0)} /></td>
                    <td><button type="button" className="iconbtn" aria-label={`Remove ${i.name} ${i.colour} ${i.size}`} onClick={() => setItems((l) => l.filter((x) => x.variantId !== i.variantId))}><Ico n="close" size={18} /></button></td></tr>
                ))}
              </Tbl>
            )}
          </Card>
          <Card title="2. Label design">
            <div className="fgrid">
              <Sel label="Label size" hint="Sheet or roll" value={size} onChange={(e) => setSize(e.target.value)}>{SIZES[mode].map((x) => <option key={x}>{x}</option>)}</Sel>
              <Sel label="Paper" value={paper} onChange={(e) => setPaper(e.target.value)}>{PAPERS.map(([n]) => <option key={n}>{n}</option>)}</Sel>
              {mode === "barcode" ? <Sel label="Barcode type" value={code} onChange={(e) => setCode(e.target.value as "CODE128" | "EAN13")}><option value="CODE128">Code 128</option><option value="EAN13">EAN-13</option></Sel> : <Fld label="Code"><input readOnly aria-label="Code" value="QR code" /></Fld>}
              <Fld label="Copies per item"><input readOnly aria-label="Copies per item" value="As listed" /></Fld>
            </div>
            <strong>Show on label</strong>
            <div className="lbl-show">{SHOW[mode].map(([k]) => <label key={k} className="chk"><input type="checkbox" checked={!!show[k]} aria-label={k} onChange={(e) => setShow({ ...show, [k]: e.target.checked })} />{k}</label>)}</div>
          </Card>
        </div>
        <div className="lbl-col">
          <Card title="Label preview"><div className="lbl-prev">{first ? cell(first, "p") : <Empty>Nothing picked yet.</Empty>}</div></Card>
          <Card title="Sheet preview">
            <div className="sheet" style={{ gridTemplateColumns: `repeat(${Math.min(across, 3)}, minmax(0,1fr))` }}>
              {Array.from({ length: Math.min(roll ? 3 : 9, perSheet || 3) }, (_, k) => <div key={k} className="sheet-c" data-used={k + 1 < start || undefined}><span>{k + 1 < start ? "used" : flat[k - (start - 1)] ? "label" : "empty"}</span></div>)}
            </div>
            <span className="sub">{roll ? `${total} labels on a roll.` : `${total} labels fill ${sheets} sheet${sheets === 1 ? "" : "s"}. Start at label ${start} on the first sheet to reuse a part-used sheet.`}</span>
            <div className="fgrid"><Input label="Start at label" type="number" min={1} max={Math.max(1, perSheet)} disabled={roll} value={start} onChange={(e) => setStart(Math.max(1, Math.min(perSheet || 1, Number(e.target.value) || 1)))} /><Fld label="Sheets"><input readOnly aria-label="Sheets" value={sheets} /></Fld></div>
          </Card>
        </div>
      </div>
      <style>{`@media print{@page{size:${pageMm[0]}mm ${pageMm[1]}mm;margin:0}}`}</style>
      <div className="lbl-print" aria-hidden="true" ref={printRef}>
        {pages.map((pg, n) => (
          <div key={n} className="lbl-page" style={{ width: `${pageMm[0]}mm`, height: `${pageMm[1]}mm`, paddingTop: roll ? 0 : "10mm", gridTemplateColumns: `repeat(${roll ? 1 : across}, ${w}mm)`, gridAutoRows: `${h}mm` }}>
            {pg.map((i, k) => (i ? cell(i, k) : <div key={k} style={{ width: `${w}mm`, height: `${h}mm` }} />))}
          </div>
        ))}
      </div>
      {picker && <Picker tid={tid} onClose={() => setPicker(false)} onAdd={(add) => { setItems((l) => [...l.filter((x) => !add.some((a) => a.variantId === x.variantId)), ...add]); setPicker(false); }} />}
    </>
  );
}

function Picker({ tid, onClose, onAdd }: { tid: string; onClose: () => void; onAdd: (i: Item[]) => void }) {
  const [q, setQ] = useState("");
  const [list, setList] = useState<{ id: string; name: string; designNo: string }[]>([]);
  const [chosen, setChosen] = useState<Record<string, ProductDetail>>({});
  useEffect(() => { const t = setTimeout(() => void catalog.list(tid, { q, limit: "20" }).then((p) => setList(p.items)), 250); return () => clearTimeout(t); }, [q, tid]);
  const toggle = async (id: string) => setChosen(chosen[id] ? Object.fromEntries(Object.entries(chosen).filter(([k]) => k !== id)) : { ...chosen, [id]: await catalog.get(tid, id) });
  return (
    <Modal title="Pick products" onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn disabled={!Object.keys(chosen).length} onClick={() => onAdd(Object.values(chosen).flatMap(toItems))}>Add all colors and widths</Btn></>}>
      <SearchBox value={q} onChange={setQ} placeholder="Search name, code or barcode" />
      <div className="pick">{list.map((p) => <label key={p.id} className="pickrow"><input type="checkbox" checked={!!chosen[p.id]} onChange={() => void toggle(p.id)} aria-label={`${p.designNo} ${p.name}`} /><span className="pn">{p.name}</span><span className="pc">{p.designNo}</span></label>)}{list.length === 0 && <Empty>No products found.</Empty>}</div>
    </Modal>
  );
}

function ShopQr({ tab, setTab, company, tid }: { tab: number; setTab: (n: number) => void; company: string; tid: string }) {
  const key = `dhagabook.shopqr.${tid}`;
  const [f, setF] = useState({ upi: "", size: "A5", title: "Scan to pay", show: "Company name and phone", gst: true });
  useEffect(() => { try { const v = JSON.parse(localStorage.getItem(key) ?? "null"); if (v) setF(v); } catch { /* none saved */ } }, [key]);
  const printRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const mm: [number, number] = f.size === "A4" ? [210, 297] : f.size === "A6" ? [105, 148] : [148, 210];
  const qrPx = Math.round(mm[0] * 0.6 * 3.78);
  const download = async () => {
    if (!printRef.current) return;
    setBusy(true); setErr(undefined);
    try { downloadBlob(await pagesToPdf([...printRef.current.querySelectorAll<HTMLElement>(".lbl-page")], mm), "shop-payment-qr.pdf"); } catch { setErr("Could not make the PDF. Try Print instead."); } finally { setBusy(false); }
  };
  const poster = (size: number) => (
    <div className="poster">
      <strong>{f.title}</strong>{f.upi ? <Qr code={`upi://pay?pa=${f.upi}&pn=${encodeURIComponent(company)}`} size={size} /> : <Empty>Type your UPI ID to see the code.</Empty>}
      {f.show !== "Nothing" && <strong>{company}</strong>}<span>{[f.upi, f.gst && "Ask for a GST bill"].filter(Boolean).join(" · ")}</span>
    </div>
  );
  const upd = (p: Partial<typeof f>) => { const n = { ...f, ...p }; setF(n); localStorage.setItem(key, JSON.stringify(n)); };
  return (
    <>
      <PageHead title="QR labels" sub="Posters and stickers that customers scan">
        <Btn kind="secondary" busy={busy} onClick={() => void download()} disabled={!f.upi}>Download PDF</Btn><Btn onClick={() => window.print()} disabled={!f.upi}>Print</Btn>
      </PageHead>
      <TabsBar items={TABS.qr.map((l, i) => ({ id: String(i), label: l }))} value={String(tab)} onChange={(v) => setTab(Number(v))} />
      <ErrorText>{err}</ErrorText>
      <style>{`@media print{@page{size:${mm[0]}mm ${mm[1]}mm;margin:0}}`}</style>
      <div className="lbl-print" aria-hidden="true" ref={printRef}><div className="lbl-page poster-page" style={{ width: `${mm[0]}mm`, height: `${mm[1]}mm` }}>{poster(qrPx)}</div></div>
      <div className="lbl-grid">
        <Card title="Pay at counter poster">
          <div className="fgrid">
            <Input label="UPI ID" value={f.upi} placeholder="name@bank" onChange={(e) => upd({ upi: e.target.value.trim() })} />
            <Sel label="Poster size" value={f.size} onChange={(e) => upd({ size: e.target.value })}><option>A5</option><option>A4</option><option>A6</option></Sel>
            <Input label="Title" value={f.title} maxLength={40} onChange={(e) => upd({ title: e.target.value })} />
            <Sel label="Show" value={f.show} onChange={(e) => upd({ show: e.target.value })}><option>Company name and phone</option><option>Company name</option><option>Nothing</option></Sel>
          </div>
          <div className="mrow"><span className="two"><strong>Add GST bill reminder</strong><small>Shows &quot;Ask for a GST bill&quot; under the code</small></span><Switch checked={f.gst} onChange={(v) => upd({ gst: v })} label="Add GST bill reminder" /></div>
        </Card>
        <Card title="Preview">{poster(160)}</Card>
      </div>
    </>
  );
}
