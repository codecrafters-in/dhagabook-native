"use client";
import { codeOf, saveNew, standardSize } from "../../lib/new-product";
import { toArchive } from "../../lib/archive-words";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { roundQty, type CategoryRow, type ImageInfo, type MasterItem, type OptionGroup, type ProductDetail, type ProductMoveRow, type VariantInfo } from "@dhagabook/shared";
import { ApiError, archive, catalog, settings, stock } from "../../lib/api";
import { digits, qtyDigits, plural, qtyText, rs, unitShort } from "../../lib/catalog";
import { Btn, Card, DropSel, Empty, Ico, Input, LinkBtn, PageHead, Swatch, TabsBar, Tbl, ListSkel } from "../../components/ds";
import { Barcode, Qr } from "../../components/catalog-codes";
import { Modal } from "../../components/catalog-ui";
import { colourHex } from "../../lib/colours";
import { Photo } from "../../components/photo";
import { PartyPicker } from "../../components/party-picker";
import { StockPill } from "../../components/stock-quick";
import { ErrorText, Notice, Skeleton } from "../../components/ui";
import { useSession } from "../session";
import { FilterMenu } from "../../components/sales-bits";

const TABS = [["general", "General"], ["colors", "Colors and sizes"], ["pricing", "Pricing"], ["photos", "Photos"], ["extra", "Extra details"], ["codes", "Barcode and QR"], ["moves", "Movements"]] as const;
const SLOTS = [["front", "Front"], ["back", "Back"], ["draped", "Draped"], ["label", "Label"]] as const;
type Tab = (typeof TABS)[number][0];
type Extra = { name: string; value: string };
type Masters = { cats: CategoryRow[]; units: MasterItem[]; taxes: MasterItem[]; sizes: MasterItem[]; colours: MasterItem[]; godowns: MasterItem[]; groups: OptionGroup[]; vendors: { id: string; name: string }[] };
const EMPTY_M: Masters = { cats: [], units: [], taxes: [], sizes: [], colours: [], godowns: [], groups: [], vendors: [] };
const unitWord = (short: string, name: string) => (short === "m" ? "meter" : (name || short || "unit").toLowerCase());

type Form = { name: string; designNo: string; categoryId: string; unitId: string; bigger: string; hsn: string; taxRateId: string; vendorId: string; isService: boolean; trackStock: boolean; taxKind: "taxable" | "nil" | "exempt" | "non_gst"; slabLimit: string; slabPct: string; wholesale: string; retail: string; cost: string; lowest: string; alertBelow: string; reorderTo: string; extra: Extra[] };
const blank: Form = { name: "", designNo: "", categoryId: "", unitId: "", bigger: "", hsn: "", taxRateId: "", vendorId: "", isService: false, trackStock: true, taxKind: "taxable", slabLimit: "", slabPct: "", wholesale: "", retail: "", cost: "", lowest: "", alertBelow: "", reorderTo: "", extra: [] };

function fromProduct(p: ProductDetail): Form {
  return {
    name: p.name, designNo: p.designNo, categoryId: p.categoryId ?? "", unitId: p.unitId ?? "", hsn: p.hsn, taxRateId: p.taxRateId ?? "", vendorId: p.vendorId ?? "", isService: p.isService, trackStock: p.trackStock !== false, taxKind: p.taxKind ?? "taxable", slabLimit: p.slabLimit != null ? String(p.slabLimit) : "", slabPct: p.slabPct != null ? String(p.slabPct) : "",
    bigger: p.biggerUnitName ? `1 ${p.biggerUnitName} = ${p.biggerUnitQty} ${unitShort(p.unitName, p.unitCode)}`.trim() : "",
    wholesale: String(p.priceWholesale || ""), retail: String(p.mrp || ""), cost: String(p.cost || ""), lowest: String(p.priceLowest || ""),
    alertBelow: String(p.alertBelow || ""), reorderTo: String(p.reorderTo || ""), extra: p.extra,
  };
}

/** Two ways to add a photo: take one with the camera, or pick from the gallery. */
function PhotoPick({ onFiles, multiple, label = "", gallery }: { onFiles: (f: File[]) => void; multiple?: boolean; label?: string; gallery?: string }) {
  const pick = (e: React.ChangeEvent<HTMLInputElement>) => { const f = [...(e.target.files ?? [])]; e.target.value = ""; if (f.length) onFiles(f); };
  return (
    <div className="ph-pick">
      <label className="btn soft"><Ico n="camera" size={18} />Take photo<input type="file" accept="image/*" capture="environment" hidden aria-label={`Take ${label}photo`} onChange={pick} /></label>
      <label className="btn soft"><Ico n="image" size={18} />From gallery<input type="file" accept="image/*" multiple={multiple} hidden aria-label={gallery ?? `Choose ${label}photos from gallery`} onChange={pick} /></label>
    </div>
  );
}

/** "1 thaan = 90 m" -> { name: "thaan", qty: 90 }. Empty means no bigger unit. */
function parseBigger(v: string): { name: string; qty: number } | null | undefined {
  if (!v.trim()) return null;
  const m = /^\s*1\s+([^=]+?)\s*=\s*([\d.]+)\s*[A-Za-z]*\s*$/.exec(v);
  return m ? { name: m[1]!.trim(), qty: Number(m[2]) } : undefined;
}

/** Every stock movement of the product, all colours and sizes together, with the balance after each and a link to the invoice, bill or transfer that caused it. */
function Movements({ tid, id, unit }: { tid: string; id: string; unit: string }) {
  const [rows, setRows] = useState<ProductMoveRow[] | null>(null), [godowns, setGodowns] = useState<MasterItem[]>([]), [g, setG] = useState("");
  useEffect(() => { void settings.masters(tid, "godowns").then(setGodowns, () => undefined); }, [tid]);
  useEffect(() => { setRows(null); void stock.productMoves(tid, id, g).then(setRows, () => setRows([])); }, [tid, id, g]);
  return (
    <Card title="Stock movements" sub="Newest first. Balance is what was left of that colour and size right after the movement." action={<span className="pop-end"><FilterMenu label="All godowns" value={g || "all"} options={[{ id: "all", label: "All godowns" }, ...godowns.map((x) => ({ id: x.id, label: x.name }))]} onChange={(v) => setG(v === "all" ? "" : v)} /></span>}>
      {!rows ? <ListSkel cols={[12,24,14,22,10,10]} /> : rows.length === 0 ? <Empty>No movements yet.</Empty> : (
        <Tbl min={760} head={[{ label: "Date" }, { label: "Item" }, { label: "Godown" }, { label: "What happened" }, { label: `Change${unit ? ` (${unit})` : ""}`, right: true }, { label: "Balance", right: true }, { label: "By" }]}>
          {rows.map((m) => <tr key={m.id}><td>{new Date(m.at).toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" })}</td><td>{m.item}</td><td>{m.godown}</td>
            <td style={{ textTransform: "capitalize" }}>{m.kind.replace("_", " ")}{m.docNo && <> · {m.docHref ? <Link href={m.docHref}>{m.docNo}</Link> : m.docNo}</>}{m.note && <small style={{ display: "block", color: "var(--mut)", fontWeight: 400 }}>{m.note}</small>}</td>
            <td className="r">{m.qty > 0 ? "+" : ""}{qtyText(m.qty, "")}</td><td className="r">{qtyText(m.balance, "")}</td><td>{m.by}</td></tr>)}
        </Tbl>)}
    </Card>
  );
}

export function ProductForm({ id, copyFrom }: { id?: string; copyFrom?: string | null }) {
  const s = useSession();
  const r = useRouter();
  const tid = s.team.id;
  const [p, setP] = useState<ProductDetail | null>(null);
  const [m, setM] = useState<Masters>(EMPTY_M);
  const [f, setF] = useState<Form>(blank);
  const [vendorName, setVendorName] = useState("");
  useEffect(() => { if (p) setVendorName(p.vendorName ?? ""); }, [p]);
  const [tab, setTab] = useState<Tab>("general");
  const [newSizes, setNewSizes] = useState<string[]>([]), [newColours, setNewColours] = useState<string[]>([]);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const [openVals, setOpenVals] = useState<Record<string, string>>({}), [openGodown, setOpenGodown] = useState(""); // opening stock typed per color and width ("colorId|widthId")
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<"attrs" | null>(null), [newModal, setNewModal] = useState(false);
  const [sel, setSel] = useState<string>();
  const [pending, setPending] = useState<File[]>([]);
  const pendingUrls = useMemo(() => pending.map((f) => URL.createObjectURL(f)), [pending]);
  useEffect(() => () => pendingUrls.forEach((u) => URL.revokeObjectURL(u)), [pendingUrls]);
  const [lists, setLists] = useState<{ id: string; name: string; priceCode: string; price: number | null }[]>([]);
  const canEdit = id ? s.can("products", "edit") : s.can("products", "create");
  const canCreate = s.can("products", "create"), canDelete = s.can("products", "delete");

  const load = useCallback(async () => {
    if (!id && copyFrom) {
      // Duplicate: same basics, prices, colours and widths; the design number is left empty and nothing is copied that is stock or photos.
      const d = await catalog.get(tid, copyFrom);
      setF({ ...fromProduct(d), designNo: "", name: `${d.name} copy` });
      setNewColours([...new Set(d.variants.map((v) => v.colourId).filter((x): x is string => !!x))]); setNewSizes([...new Set(d.variants.map((v) => v.sizeId))]);
      return;
    }
    if (!id) return;
    const d = await catalog.get(tid, id);
    setP(d); setF(fromProduct(d));
  }, [tid, id, copyFrom]);
  useEffect(() => {
    void load().catch((e) => setError(e instanceof ApiError ? e.message : "Could not load this product."));
    const safe = <T,>(x: Promise<T>, d: T) => x.catch(() => d);
    void Promise.all([
      safe(catalog.categories(tid), [] as CategoryRow[]), safe(settings.masters(tid, "units"), []), safe(settings.masters(tid, "taxes"), []), safe(settings.masters(tid, "sizes"), []),
      safe(settings.masters(tid, "colours"), []), safe(settings.masters(tid, "godowns"), []), safe(catalog.optionGroups(tid), [] as OptionGroup[]),
      s.can("parties", "view") ? safe(catalog.vendors(tid).then((v) => v.items), []) : Promise.resolve([]),
    ]).then(([cats, units, taxes, sizes, colours, godowns, groups, vendors]) => setM({ cats, units, taxes, sizes, colours, godowns, groups, vendors }));
  }, [load, tid, s]);
  useEffect(() => { if (id) void catalog.productPricelists(tid, id).then(setLists, () => undefined); }, [tid, id, p?.id]);

  const unit = useMemo(() => m.units.find((u) => u.id === f.unitId), [m.units, f.unitId]);
  const short = unitShort(unit?.name ?? p?.unitName, (unit?.code as string | undefined) ?? p?.unitCode);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((o) => ({ ...o, [k]: v }));
  const run = async (fn: () => Promise<unknown>, ok?: string) => {
    setError(undefined); setDone(undefined); setBusy(true);
    try { await fn(); if (id) await load(); if (ok) setDone(ok); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server."); } finally { setBusy(false); }
  };

  /** Make a width or colour of your own right here; it joins the masters and is picked for this product. */
  const addCustom = async (kind: "sizes" | "colours", name: string, hex: string) => {
    const have = m[kind].find((x) => x.name.toLowerCase() === name.toLowerCase());
    const item = have ?? (await settings.addMaster(tid, kind, kind === "colours" ? { name, hex } : { name }));
    if (!have) setM((o) => ({ ...o, [kind]: [...o[kind], item] }));
    if (kind === "sizes") setNewSizes((o) => (o.includes(item.id) ? o : [...o, item.id])); else setNewColours((o) => (o.includes(item.id) ? o : [...o, item.id]));
  };
  const body = () => {
    const big = parseBigger(f.bigger);
    if (big === undefined) throw new ApiError(400, "Write the bigger unit like: 1 thaan = 90 m");
    return {
      name: f.name, designNo: f.designNo.trim() || codeOf(f.name), categoryId: f.categoryId || null, unitId: f.unitId || null, taxRateId: f.taxRateId || null, hsn: f.hsn, vendorId: f.vendorId || null,
      isService: f.isService, trackStock: f.trackStock, taxKind: f.taxKind, slabLimit: f.slabLimit ? Number(f.slabLimit) : null, slabPct: f.slabLimit && f.slabPct ? Number(f.slabPct) : null,
      priceWholesale: Number(f.wholesale) || 0, mrp: Number(f.retail) || 0, cost: Number(f.cost) || 0, priceLowest: Number(f.lowest) || 0,
      biggerUnitName: big?.name ?? "", biggerUnitQty: big?.qty ?? 0, alertBelow: roundQty(Number(f.alertBelow)) || 0, reorderTo: roundQty(Number(f.reorderTo)) || 0,
      extra: f.extra.filter((e) => e.name.trim()),
    };
  };
  const counted = f.trackStock && !f.isService;
  const again = useRef(false);
  const save = (another = false) => run(async () => {
    again.current = another;
    const b = body();
    if (id) { await catalog.update(tid, id, b); return; }
    let sizeIds = newSizes;
    if (!sizeIds.length) sizeIds = [await standardSize(tid, m.sizes)]; // most products have no size, so they get a plain "Standard" one
    const created = await saveNew(tid, { ...b, sizeIds, colourIds: newColours }, !!f.designNo.trim());
    const hasW = newSizes.length > 0;
    const open = !counted ? [] : (created.variants ?? []).map((v: { id: string; colourId?: string | null; sizeId?: string }) => ({ variantId: v.id, qty: roundQty(Number(openVals[`${v.colourId ?? ""}|${hasW ? v.sizeId ?? "" : ""}`]) || 0) })).filter((l: { qty: number }) => l.qty > 0);
    if (open.length) {   // opening stock typed in the color and width grid, so the first bill does not fail with "not enough stock"
      const g = openGodown || m.godowns[0]?.id;
      if (g) await stock.post(tid, "adjust", { godownId: g, reason: "Opening stock", note: "Opening stock", lines: open }).catch((e: unknown) => { throw new ApiError(400, `The product was made, but the opening stock was not saved (${e instanceof ApiError ? e.message : "try again from Stock"}).`); });
    }
    for (const [n, file] of pending.slice(0, SLOTS.length).entries()) await catalog.uploadImage(tid, created.id, file, SLOTS[n]![0]).catch(() => undefined);
    if (again.current) { window.location.assign("/app/products/new"); return; }
    r.push(`/app/products/${created.id}`);
  }, id ? "Saved." : undefined);

  /** Make a category or a unit of your own right here; it joins the lists and is picked for this product. */
  const addCategory = async (name: string) => {
    const have = m.cats.find((x) => x.name.toLowerCase() === name.toLowerCase() && !x.parentId);
    const c = have ?? (await catalog.createCategory(tid, { name }));
    if (!have) setM((o) => ({ ...o, cats: [...o.cats, c] }));
    pickCategory(c.id);
  };
  const addUnit = async (name: string) => {
    const have = m.units.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const u = have ?? (await settings.addMaster(tid, "units", { name, code: name.slice(0, 10) }));
    if (!have) setM((o) => ({ ...o, units: [...o.units, u] }));
    set("unitId", u.id);
  };
  const pickCategory = (cid: string) => {
    const c = m.cats.find((x) => x.id === cid);
    setF((o) => ({ ...o, categoryId: cid, hsn: o.hsn || c?.defaultHsn || "", taxRateId: o.taxRateId || c?.defaultTaxRateId || "" }));
  };

  if (id && !p) return error ? <ErrorText>{error}</ErrorText> : <div aria-busy="true"><Skeleton w={220} h={32} /><div style={{ height: 16 }} /><Skeleton h={260} /></div>;
  const stockTotal = p?.stock ?? 0;
  const catLabel = (c: CategoryRow) => (c.parentId ? `${m.cats.find((x) => x.id === c.parentId)?.name ?? ""} / ${c.name}` : c.name);

  const photos = (
    <Card className="pd-photos">
      {id ? <PhotoBlock p={p!} sel={sel} setSel={setSel} canEdit={canEdit} tid={tid} run={run} /> : (
        <div>
          <div className="pd-main">{pendingUrls[0] ? <Photo src={pendingUrls[0]} lqip={null} alt="Selected photo" ratio="3 / 2" /> : <div className="pd-nophoto"><Ico n="image" size={32} /><span>No photo yet</span></div>}</div>
          {pendingUrls.length > 1 && <div className="pd-thumbs">{pendingUrls.slice(1).map((u, n) => <Photo key={u} src={u} lqip={null} alt={`Photo ${n + 2}`} ratio="3 / 2" />)}</div>}
          <PhotoPick multiple onFiles={(fl) => setPending((o) => [...o, ...fl].slice(0, SLOTS.length))} />
          {pending.length > 0 && <Btn kind="danger" block onClick={() => setPending([])}>Remove photos</Btn>}
          <span className="sub">Photos are saved with the product.</span>
        </div>
      )}
    </Card>
  );
  const basics = (
    <Card title="Basics">
      <div className="fgrid">
        <Input label="Name" value={f.name} disabled={!canEdit} maxLength={120} onChange={(e) => set("name", e.target.value)} />
        <Input label="Product code" hint="Leave empty to make one from the name" value={f.designNo} disabled={!canEdit} maxLength={40} onChange={(e) => set("designNo", e.target.value)} />
        <DropSel label="Category" addLabel="Search or type a new category" onAdd={canEdit ? addCategory : undefined} value={f.categoryId} disabled={!canEdit} onChange={pickCategory} options={[{ id: "", label: "None" }, ...m.cats.map((c) => ({ id: c.id, label: catLabel(c) }))]} />
        <DropSel label="Main unit" addLabel="Search or type a new unit" onAdd={canEdit ? addUnit : undefined} value={f.unitId} disabled={!canEdit} onChange={(v) => set("unitId", v)} options={[{ id: "", label: "None" }, ...m.units.map((u) => ({ id: u.id, label: u.name }))]} />
        <Input label="Bigger unit" value={f.bigger} disabled={!canEdit} placeholder="1 thaan = 90 m" onChange={(e) => set("bigger", e.target.value)} />
        <Input label="HSN code" hint="4, 6 or 8 digits, for example 5208" value={f.hsn} disabled={!canEdit} inputMode="numeric" maxLength={8} onChange={(e) => set("hsn", e.target.value.replace(/\D/g, ""))} />
        <DropSel label="GST rate" hint={!f.taxRateId && !f.isService ? "No GST rate: bills will charge no tax on this product." : undefined} value={f.taxRateId} disabled={!canEdit} onChange={(v) => set("taxRateId", v)} options={[{ id: "", label: "None" }, ...m.taxes.map((t) => ({ id: t.id, label: t.rate !== undefined ? `${t.rate}%` : t.name }))]} />
        <Input label="Higher GST rate above this price (optional)" hint="For example 2500 here and 18 on the right: pieces sold above Rs 2,500 are taxed at 18%" type="number" min={0} step="any" inputMode="decimal" value={f.slabLimit} disabled={!canEdit} onChange={(e) => set("slabLimit", e.target.value)} />
        <Input label="Higher GST rate %" type="number" min={0} max={100} step="any" inputMode="decimal" value={f.slabPct} disabled={!canEdit || !f.slabLimit} onChange={(e) => set("slabPct", e.target.value)} />
        <DropSel label="On GST returns" hint="Pick Nil rated, Exempt or Not GST only for goods that carry no tax" value={f.taxKind} disabled={!canEdit} onChange={(v) => set("taxKind", v as Form["taxKind"])} options={[{ id: "taxable", label: "Taxable (normal)" }, { id: "nil", label: "Nil rated (0%)" }, { id: "exempt", label: "Exempt" }, { id: "non_gst", label: "Not under GST" }]} />
        {!f.isService && <label className="chk" style={{ gridColumn: "1 / -1" }}><input type="checkbox" checked={f.trackStock} disabled={!canEdit} onChange={(e) => set("trackStock", e.target.checked)} />Track stock: every sale and purchase changes the count. Off: just sell, nothing is counted</label>}
        {!id && counted && newSizes.length === 0 && newColours.length === 0 && <Input label={`Stock today${short ? ` (${short})` : ""}`} inputMode="decimal" value={openVals["|"] ?? ""} disabled={!canEdit} placeholder="0" onChange={(e) => setOpenVals({ ...openVals, "|": qtyDigits(e.target.value) })} />}
        <label className="chk" style={{ gridColumn: "1 / -1" }}><input type="checkbox" checked={f.isService} disabled={!canEdit} onChange={(e) => set("isService", e.target.checked)} />This is a service or charge (freight, packing, stitching)</label>
      </div>
    </Card>
  );
  const money = (k: "wholesale" | "retail" | "cost" | "lowest", label: string, hint?: string) => <Input label={label} hint={hint} inputMode="decimal" disabled={!canEdit} value={f[k] ? `₹${f[k]}` : ""} placeholder="₹0" onChange={(e) => set(k, digits(e.target.value.replace("₹", "")))} />;
  const prices = (
    <Card title={`Prices per ${unitWord(short, unit?.name ?? p?.unitName ?? "")}`}>
      <div className="fgrid c3">{money("wholesale", "Sale price")}{money("retail", "Retail (MRP)", "Bills use this price. Leave it empty to use the sale price.")}{money("cost", "Purchase cost")}{money("lowest", "Lowest allowed")}</div>
      <div className="fgrid" style={{ marginTop: 12 }}>
        <PartyPicker label="Usual supplier (who you buy this from)" kind="vendor" value={vendorName} disabled={!canEdit} hint={f.vendorId ? undefined : "Who you usually buy this from."} onPick={(v) => { set("vendorId", v.id); setVendorName(v.name); }} />
        {f.vendorId && canEdit && <p style={{ margin: 0, alignSelf: "end" }}><Btn kind="secondary" onClick={() => { set("vendorId", ""); setVendorName(""); }}>Remove supplier</Btn></p>}
      </div>
    </Card>
  );
  const matrix = id ? <Matrix p={p!} counted={counted} short={short} canCreate={canCreate} godowns={m.godowns} tid={tid} onStock={() => void run(async () => undefined)} onAdd={() => setModal("attrs")} /> : (
    <Card title="Colors and sizes" sub="Pick the widths and colors this product comes in. Each one gets its own stock, SKU and barcode."
      action={canEdit ? <Btn kind="soft" icon="plus" onClick={() => setNewModal(true)}>{newSizes.length || newColours.length ? "Change colors and widths" : "Add colors and widths"}</Btn> : undefined}>
      {newSizes.length === 0 && newColours.length === 0
        ? <Empty>No colors or widths yet. Press Add colors and widths to start.</Empty>
        : <>
          {counted ? <NewStock onOpen={() => setNewModal(true)} colours={newColours.length ? m.colours.filter((c) => newColours.includes(c.id)).map((c) => ({ id: c.id, name: c.name, hex: (c.hex as string | null) ?? null })) : [{ id: "", name: "All", hex: null }]} widths={m.sizes.filter((x) => newSizes.includes(x.id)).map((x) => ({ id: x.id, name: x.name }))} vals={openVals} unitName={unitWord(short, unit?.name ?? "")} disabled={!canEdit} /> : null}
          <p className="sub" style={{ margin: 0 }}>{newSizes.length ? `This creates ${plural(newSizes.length * Math.max(1, newColours.length), "variant")} (${plural(newSizes.length, "width")} × ${plural(Math.max(1, newColours.length), "color")}).` : "Pick at least one width."}</p>
        </>}
      {newModal && (
        <Modal title="Add colors and widths" width={760} onClose={() => setNewModal(false)} foot={<Btn onClick={() => setNewModal(false)}>Done</Btn>}>
          <Chips label="Widths" items={m.sizes} picked={newSizes} onChange={setNewSizes} onAdd={(n) => addCustom("sizes", n, "")} />
          <Chips label="Colors (optional)" items={m.colours} picked={newColours} onChange={setNewColours} swatch onAdd={(n, h) => addCustom("colours", n, h)} />
          {counted && (newSizes.length > 0 || newColours.length > 0) && <OpeningGrid colours={newColours.length ? m.colours.filter((c) => newColours.includes(c.id)).map((c) => ({ id: c.id, name: c.name, hex: (c.hex as string | null) ?? null })) : [{ id: "", name: "All", hex: null }]} widths={m.sizes.filter((x) => newSizes.includes(x.id)).map((x) => ({ id: x.id, name: x.name }))} vals={openVals} setVals={setOpenVals} godowns={m.godowns} godown={openGodown} setGodown={setOpenGodown} unitName={unitWord(short, unit?.name ?? "")} disabled={!canEdit} />}
        </Modal>)}
    </Card>
  );
  const extra = <ExtraCard f={f} set={set} groups={m.groups} canEdit={canEdit} tid={tid} />;
  const alerts = (
    <Card title="Alerts">
      <div className="fgrid">
        <Input label="Alert below" inputMode="decimal" disabled={!canEdit} value={f.alertBelow ? `${f.alertBelow}${short ? ` ${short}` : ""}` : ""} placeholder={`0${short ? ` ${short}` : ""}`} onChange={(e) => set("alertBelow", qtyDigits(e.target.value))} />
        <Input label="Reorder to" inputMode="decimal" disabled={!canEdit} value={f.reorderTo ? `${f.reorderTo}${short ? ` ${short}` : ""}` : ""} placeholder={`0${short ? ` ${short}` : ""}`} onChange={(e) => set("reorderTo", qtyDigits(e.target.value))} />
      </div>
    </Card>
  );

  return (
    <>
      <PageHead crumbs={[{ href: "/app/products", label: "Products" }, { label: id ? p!.name : "New product" }]} title={id ? p!.name : "Add product"}
        sub={id ? [p!.designNo, p!.categoryName, counted ? `${qtyText(stockTotal, short)} in stock` : ""].filter(Boolean).join(" · ") : "Fill the basics, pick widths and colors, then save"} primary={{ label: "Save", icon: "check", onClick: () => void save(), busy, noFab: true, hidden: !canEdit }}
        more={[
          { label: "Print labels", icon: "barcode", href: `/app/barcode-labels?products=${id}`, keep: true, hidden: !id },
          { label: "Discard", href: "/app/products", keep: true },
          { label: "Save and add another", onClick: () => void save(true), keep: true, hidden: !(canEdit && !id), disabled: busy },
        ]} />
      {canEdit && <div className="pf-bar"><LinkBtn kind="secondary" href="/app/products">Discard</LinkBtn>{!id && <Btn kind="secondary" busy={busy} onClick={() => void save(true)}>Save and add another</Btn>}<Btn busy={busy} onClick={() => void save()}>Save</Btn></div>}
      <ErrorText>{error}</ErrorText>
      <Notice>{done}</Notice>
      <TabsBar items={TABS.filter(([i]) => i !== "moves" || counted).map(([i, l]) => ({ id: i, label: l }))} value={tab} onChange={(v) => setTab(v as Tab)} />
      {tab === "general" && (
        <>
          <div className="pd-top"><div className="pd-col">{photos}{prices}{matrix}</div><div className="pd-col">{basics}{extra}{counted && alerts}</div></div>
          {id && p?.archived && <Notice>This product is in the Archive: it is hidden from sales, purchase and scanning. Restore it to use it again.</Notice>}
          {id && (canEdit || canDelete) && (
            <p style={{ margin: 0, display: "flex", gap: 8, flexWrap: "wrap" }}>
              {p?.archived
                ? <>
                  {canEdit && <Btn onClick={() => void run(() => archive.restore(tid, "product", id), "Restored. This product is back in your list.")}>Restore product</Btn>}
                  {canDelete && <Btn kind="secondary" onClick={() => { if (confirm("Delete this product for good? It cannot be brought back. Bills that already have it keep showing its name.")) void run(async () => { await archive.remove(tid, "product", id); r.replace("/app/archive"); }); }}>Delete for good</Btn>}
                </>
                : canDelete && <Btn kind="danger" onClick={() => { if (confirm(`Delete ${p!.name}? ${toArchive()}`)) void run(async () => { await catalog.remove(tid, id); r.replace("/app/products"); }); }}>Delete product</Btn>}
            </p>)}
        </>
      )}
      {tab === "colors" && <>{matrix}{id && <VariantList p={p!} canDelete={canDelete} tid={tid} run={run} />}</>}
      {tab === "pricing" && <><div className="pd-two">{prices}</div>{id && <ListPrices base={[{ k: "wholesale", label: "Sale price" }, { k: "retail", label: "Retail (MRP)" }].map((b) => ({ ...b, value: f[b.k as "wholesale" | "retail"] }))} setBase={(k, v) => set(k as "wholesale" | "retail", v)} tid={tid} id={id} lists={lists} reload={() => catalog.productPricelists(tid, id).then(setLists)} canEdit={canEdit} canCreate={canCreate} />}</>}
      {tab === "photos" && (id ? <PhotoSlots p={p!} canEdit={canEdit} tid={tid} run={run} /> : photos)}
      {tab === "extra" && <div className="pd-two">{extra}</div>}
      {tab === "moves" && (id ? <Movements tid={tid} id={id} unit="" /> : <Card><Empty>Movements appear after the product is saved.</Empty></Card>)}
      {tab === "codes" && (id ? <Codes p={p!} /> : <Card><Empty>Barcodes are made when the product is saved.</Empty></Card>)}
      {modal === "attrs" && p && <AddAttributes p={p} m={m} tid={tid} canStock={s.can("stock", "create")} onClose={() => setModal(null)} onDone={async (msg) => { setModal(null); await load(); setDone(msg); }} />}
    </>
  );
}

/** New product: the picked colors and widths show as the same table a saved product has; touch it anywhere to type the stock in the grid. */
function NewStock({ onOpen, colours, widths, vals, unitName, disabled }: { onOpen: () => void; colours: { id: string; name: string; hex: string | null }[]; widths: { id: string; name: string }[]; vals: Record<string, string>; unitName: string; disabled?: boolean }) {
  const cols = widths.length ? widths : [{ id: "", name: "Stock" }];
  const n = (c: string, w: string) => Number(vals[`${c}|${w}`]) || 0;
  const total = colours.reduce((a, c) => a + cols.reduce((b, w) => b + n(c.id, w.id), 0), 0);
  return (
    <>
      <div className={disabled ? undefined : "mx-touch"} role={disabled ? undefined : "button"} tabIndex={disabled ? undefined : 0} title="Touch anywhere to add stock" aria-label="Add stock for each color and width" onClick={() => !disabled && onOpen()} onKeyDown={(e) => { if (!disabled && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); onOpen(); } }}>
        <div className="bs-wrap"><table className="tb bs-tb">
          <thead><tr><th>Color</th>{cols.map((w) => <th key={w.id} className="r">{w.name}</th>)}{cols.length > 1 && <th className="r">Total</th>}</tr></thead>
          <tbody>{colours.map((c) => (
            <tr key={c.id}><td><span className="cellp">{c.id && <Swatch hex={c.hex ?? "#DCE8E1"} size={28} />}<b>{c.name}</b></span></td>
              {cols.map((w) => <td key={w.id} className="r">{n(c.id, w.id) ? n(c.id, w.id).toLocaleString("en-IN") : <span className="muted">0</span>}</td>)}
              {cols.length > 1 && <td className="r"><b>{cols.reduce((b, w) => b + n(c.id, w.id), 0).toLocaleString("en-IN")}</b></td>}</tr>))}
          </tbody>
        </table></div>
      </div>
      <p className="sub" style={{ margin: 0 }}>{total > 0 ? `Stock ${total.toLocaleString("en-IN")} ${unitName}. ` : ""}{disabled ? "" : "Touch the table to change colors, widths or stock."}</p>
    </>
  );
}

/** Enter goes to the next stock box, like Tab, but past the Fill row links. */
const nextBox = (e: React.KeyboardEvent<HTMLInputElement>) => {
  if (e.key !== "Enter") return;
  e.preventDefault();
  const all = [...(e.currentTarget.closest("table")?.querySelectorAll<HTMLInputElement>(".bs-in") ?? [])];
  all[all.indexOf(e.currentTarget) + 1]?.focus();
};

/** New product: as soon as colors and widths are picked, a grid asks for the stock of each one right here (or one number for all). */
function OpeningGrid({ colours, widths, vals, setVals, godowns, godown, setGodown, unitName, disabled }: { colours: { id: string; name: string; hex: string | null }[]; widths: { id: string; name: string }[]; vals: Record<string, string>; setVals: (v: Record<string, string>) => void; godowns: MasterItem[]; godown: string; setGodown: (v: string) => void; unitName: string; disabled?: boolean }) {
  const [all, setAll] = useState("");
  const cols = widths.length ? widths : [{ id: "", name: "Stock" }];
  const key = (c: string, w: string) => `${c}|${w}`;
  const put = (cs: typeof colours, q: string) => { if (!(Number(q) > 0)) return; const o = { ...vals }; for (const c of cs) for (const w of cols) o[key(c.id, w.id)] = q; setVals(o); };
  const fill = (cs: typeof colours) => put(cs, qtyDigits(all));
  /** The first number typed in a row; Fill row copies it along the row. */
  const lead = (c: string) => cols.map((w) => vals[key(c, w.id)] ?? "").find((v) => Number(v) > 0) ?? "";
  const total = colours.reduce((a, c) => a + cols.reduce((b, w) => b + (Number(vals[key(c.id, w.id)]) || 0), 0), 0);
  return (
    <div className="og">
      <div className="og-h"><strong>Stock you have today ({unitName})</strong>
        <span className="sub">Type the stock of each one, or one number for all. Leave empty to add stock later.</span></div>
      <div className="bs-fill">
        <Input label="Same number for all" inputMode="decimal" disabled={disabled} value={all} placeholder="For example 50" onChange={(e) => setAll(qtyDigits(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fill(colours); } }} />
        <Btn kind="soft" disabled={disabled} onClick={() => fill(colours)}>Fill all</Btn>
        <Btn kind="secondary" disabled={disabled} onClick={() => setVals({})}>Clear</Btn>
      </div>
      {godowns.length > 1 && <DropSel label="In which godown" value={godown || (godowns[0]?.id ?? "")} onChange={setGodown} options={godowns.map((g) => ({ id: g.id, label: g.name }))} />}
      <div className="bs-wrap"><table className="tb bs-tb">
        <thead><tr><th>Color</th>{cols.map((w) => <th key={w.id} className="r">{w.name}</th>)}<th className="r"><span className="sr">Fill row</span></th></tr></thead>
        <tbody>{colours.map((c) => (
          <tr key={c.id}>
            <td><span className="cellp">{c.id && <Swatch hex={c.hex ?? "#DCE8E1"} size={28} />}<b>{c.name}</b></span></td>
            {cols.map((w) => <td key={w.id} className="r"><input className="bs-in" disabled={disabled} onFocus={(e) => e.currentTarget.select()} onKeyDown={nextBox} inputMode="decimal" aria-label={`${c.name} ${w.name} stock`} placeholder="0" value={vals[key(c.id, w.id)] ?? ""} onChange={(e) => setVals({ ...vals, [key(c.id, w.id)]: qtyDigits(e.target.value) })} /></td>)}
            <td className="r">{cols.length > 1 && <button type="button" className="lnk" disabled={disabled || !(lead(c.id) || Number(all) > 0)} aria-label={`Fill the ${c.name} row with ${lead(c.id) || all || "one number"}`} onClick={() => put([c], lead(c.id) || qtyDigits(all))}>Fill row</button>}</td>
          </tr>))}
        </tbody>
      </table></div>
      {total > 0 && <span className="sub">Total {total.toLocaleString("en-IN")} {unitName}</span>}
    </div>
  );
}

/** Add stock to every color and width in one go: type each number in the grid, or give one number and press Fill all. One stock entry is made. */
function BulkStock({ focusId, tid, p, shown, widths, colours, godowns, short, unitName, onClose, onDone }: { focusId: string | null; tid: string; p: ProductDetail; shown: VariantInfo[]; widths: [string, string][]; colours: [string, { name: string; hex: string | null }][]; godowns: MasterItem[]; short: string; unitName: string; onClose: () => void; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({}), [all, setAll] = useState(""), [g, setG] = useState(godowns[0]?.id ?? ""), [newG, setNewG] = useState("Main godown");
  const [mode, setMode] = useState<"add" | "remove">("add"), [why, setWhy] = useState("Counting correction");
  const rm = mode === "remove";
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const cellOf = (c: string, w: string) => shown.find((v) => (v.colourId ?? "") === c && v.sizeId === w);
  const n = (id: string) => roundQty(Number(vals[id]) || 0);
  const total = shown.reduce((a, v) => a + n(v.id), 0), filled = shown.filter((v) => n(v.id) > 0).length;
  const fillAll = () => { const q = qtyDigits(all); if (!(Number(q) > 0)) return setErr("Type the number to fill first."); setErr(undefined); setVals(Object.fromEntries(shown.map((v) => [v.id, q]))); };
  const fillRow = (c: string) => { const q = qtyDigits(all); if (!(Number(q) > 0)) return setErr("Type the number to fill first."); setErr(undefined); setVals((o) => ({ ...o, ...Object.fromEntries(shown.filter((v) => (v.colourId ?? "") === c).map((v) => [v.id, q])) })); };
  const save = async () => {
    const lines = shown.filter((v) => n(v.id) > 0).map((v) => ({ variantId: v.id, qty: n(v.id) }));
    if (!lines.length) return setErr(rm ? "Type how much to remove from at least one color and width." : "Type the stock for at least one color and width.");
    if (rm) { const over = shown.find((v) => n(v.id) > Math.max(0, v.stock)); if (over) return setErr(`Only ${qtyText(Math.max(0, over.stock), short)} of ${[over.colour, over.size].filter((x) => x && !isStd(x)).join(" ") || p.name} is in stock, so you cannot remove ${qtyText(n(over.id), short)}.`); }
    setBusy(true); setErr(undefined);
    try {
      let gid = g;
      if (!gid) gid = (await settings.addMaster(tid, "godowns", { name: newG.trim() || "Main godown" })).id;
      await stock.post(tid, "adjust", rm ? { godownId: gid, reason: why, note: `Stock removed from ${p.name}`, lines: lines.map((l) => ({ ...l, qty: -l.qty })) } : { godownId: gid, reason: "Opening stock", note: `Stock added for ${p.name}`, lines });
      onDone();
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not add the stock."); setBusy(false); }
  };
  return (
    <Modal title={`${rm ? "Remove" : "Add"} stock, ${p.name}`} width={760} onClose={onClose} foot={<><span className="muted" style={{ marginInlineEnd: "auto", alignSelf: "center" }}>{filled ? `${rm ? "Remove " : ""}${total.toLocaleString("en-IN")} ${short === "m" ? "m" : unitName} across ${filled}` : "Nothing typed yet"}</span><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn kind={rm ? "danger" : undefined} busy={busy} disabled={!filled} onClick={() => void save()}>{rm ? "Remove stock" : "Add stock"}</Btn></>}>
      <TabsBar value={mode} onChange={(v) => { setMode(v as "add" | "remove"); setVals({}); setErr(undefined); }} items={[{ id: "add", label: "Add stock" }, { id: "remove", label: "Remove stock" }]} />
      <div className="bs-fill">
        <Input label={`Same number for every color and width (${unitName})`} inputMode="decimal" value={all} placeholder="For example 50" onChange={(e) => setAll(qtyDigits(e.target.value))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); fillAll(); } }} />
        <Btn kind="soft" onClick={fillAll}>Fill all</Btn>
        <Btn kind="secondary" onClick={() => { setVals({}); setErr(undefined); }}>Clear</Btn>
      </div>
      {rm && <DropSel label="Why is it removed?" value={why} onChange={setWhy} options={["Counting correction", "Damage", "Sample given", "Other"].map((x) => ({ id: x, label: x }))} />}
      {godowns.length > 1 && <DropSel label="Godown" value={g} onChange={setG} options={godowns.map((x) => ({ id: x.id, label: x.name }))} />}
      {godowns.length === 0 && <Input label="Godown (first time)" value={newG} maxLength={60} onChange={(e) => setNewG(e.target.value)} />}
      <div className="bs-wrap"><table className="tb bs-tb">
        <thead><tr><th>Color</th>{widths.map(([w, label]) => <th key={w} className="r">{isStd(label) && widths.length === 1 ? (rm ? "Stock to remove" : "Stock to add") : label}</th>)}<th className="r"><span className="sr">Fill row</span></th></tr></thead>
        <tbody>{colours.map(([c, info]) => (
          <tr key={c}>
            <td><span className="cellp"><Swatch hex={info.hex ?? "#DCE8E1"} size={28} /><b>{info.name}</b></span></td>
            {widths.map(([w, label]) => { const v = cellOf(c, w); return <td key={w} className="r">{v ? <input className="bs-in" autoFocus={v.id === focusId} onFocus={(e) => e.currentTarget.select()} inputMode="decimal" aria-label={`${info.name} ${label} stock to ${rm ? "remove" : "add"}`} placeholder={rm ? `of ${qtyText(Math.max(0, v.stock), short)}` : "0"} value={vals[v.id] ?? ""} onChange={(e) => setVals((o) => ({ ...o, [v.id]: qtyDigits(e.target.value) }))} /> : "–"}</td>; })}
            <td className="r"><button type="button" className="lnk" onClick={() => fillRow(c)} aria-label={`Fill ${info.name} with the number above`}>Fill row</button></td>
          </tr>))}
        </tbody>
      </table></div>
      <p className="sub" style={{ margin: 0 }}>Leave a box empty to add nothing there. {rm ? "The numbers are taken off the stock you have. You cannot remove more than is in stock." : "The numbers are added to the stock you already have."}</p>
      {err && <p className="err" role="alert">{err}</p>}
    </Modal>
  );
}

const isStd = (n: string | null | undefined) => (n ?? "").trim().toLowerCase() === "standard";
/** When a real color or width is added, the plain "No color" / "Standard" placeholder variants with no stock are archived so they stop showing up on bills and lists. */
async function dropPlaceholders(tid: string, variants: VariantInfo[]): Promise<void> {
  const live = variants.filter((v) => !v.archived);
  const realC = live.some((v) => v.colourId), realW = live.some((v) => !isStd(v.size));
  for (const v of live) if (v.stock === 0 && ((realC && !v.colourId) || (realW && isStd(v.size)))) await catalog.updateVariant(tid, v.id, { archived: true }).catch(() => undefined);
}

export function Chips({ label, items, picked, onChange, swatch, onAdd }: { label: string; items: MasterItem[]; picked: string[]; onChange: (v: string[]) => void; swatch?: boolean; onAdd?: (name: string, hex: string) => Promise<void> }) {
  const [adding, setAdding] = useState(false), [name, setName] = useState(""), [hex, setHex] = useState("#2E8B7A"), [touched, setTouched] = useState(false), [busy, setBusy] = useState(false), [err, setErr] = useState<string>();
  const add = async () => {
    if (!name.trim() || !onAdd || busy) return;
    setBusy(true); setErr(undefined);
    try { await onAdd(name.trim(), hex); setName(""); setAdding(false); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not add it."); } finally { setBusy(false); }
  };
  return (
    <fieldset className="chipset"><legend>{label}</legend>
      <div className="chips2">
        {items.map((i) => <button key={i.id} type="button" className="chip2" aria-pressed={picked.includes(i.id)} onClick={() => onChange(picked.includes(i.id) ? picked.filter((x) => x !== i.id) : [...picked, i.id])}>{swatch && <Swatch hex={(i.hex as string | null) ?? "#DCE8E1"} size={16} />}{i.name}</button>)}
        {onAdd && !adding && <button type="button" className="chip2 add" onClick={() => setAdding(true)}>Add another</button>}
      </div>
      {onAdd && adding && (
        <div className="chip-add" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget) && document.hasFocus()) void add(); }}>
          <input aria-label={`New ${swatch ? "colour" : "width"} name`} value={name} maxLength={60} autoFocus placeholder={swatch ? "Colour name, e.g. Peacock green" : "Width or size, e.g. 52 inch"} onChange={(e) => { setName(e.target.value); const g = swatch && !touched ? colourHex(e.target.value) : null; if (g) setHex(g); }} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
          {swatch && <input type="color" aria-label="Colour chip" value={hex} onChange={(e) => { setHex(e.target.value); setTouched(true); }} />}
          <Btn busy={busy} disabled={!name.trim()} onClick={() => void add()}>Add</Btn>
          <Btn kind="secondary" onClick={() => setAdding(false)}>Cancel</Btn>
          {err && <span className="err" role="alert">{err}</span>}
        </div>)}
    </fieldset>
  );
}

/** Colour x width stock grid with Low badges and totals, exactly as in the design. */
function Matrix({ p, counted, short, canCreate, godowns, tid, onStock, onAdd }: { p: ProductDetail; counted: boolean; short: string; canCreate: boolean; godowns: MasterItem[]; tid: string; onStock: () => void; onAdd: () => void }) {
  const vs = p.variants.filter((v) => !v.archived);
  const stockOf = (f: (v: VariantInfo) => boolean) => vs.filter(f).reduce((n, v) => n + v.stock, 0);
  // The plain "Standard" width and the "No color" row are only placeholders: they are hidden once a real width or color exists and they hold no stock.
  const realW = vs.some((v) => !isStd(v.size)), realC = vs.some((v) => v.colourId);
  const hideW = (v: VariantInfo) => realW && isStd(v.size) && stockOf((x) => x.sizeId === v.sizeId) === 0;
  const hideC = (v: VariantInfo) => realC && !v.colourId && stockOf((x) => !x.colourId) === 0;
  const shown = vs.filter((v) => !hideW(v) && !hideC(v));
  const widths = [...new Map(shown.map((v) => [v.sizeId, v.size])).entries()];
  const colours = [...new Map(shown.map((v) => [v.colourId ?? "", { name: v.colour ?? "No color", hex: v.colourHex }])).entries()];
  const onlyStd = widths.length === 1 && isStd(widths[0]![1]); // nothing but the placeholder: call the column plain "Stock"
  const cell = (c: string, w: string): VariantInfo | undefined => vs.find((v) => (v.colourId ?? "") === c && v.sizeId === w);
  const s = useSession(), [bulk, setBulk] = useState<string | null | false>(false), canStock = s.can("stock", "create");
  const unitName = short === "m" ? "meters" : (p.unitName ?? short).toLowerCase();
  if (!counted) return (
    <Card title="Colors and sizes" sub="The stock of this product is not counted. Turn on Track stock to count it.">
      {canCreate && <div className="ph-a"><Btn kind="soft" icon="plus" onClick={onAdd}>Add colors and widths</Btn></div>}
      {realW || realC ? <div className="chips2">{shown.map((v) => <span key={v.id} className="chip2">{v.colour && <Swatch hex={v.colourHex ?? "#DCE8E1"} size={16} />}{[v.colour, isStd(v.size) ? "" : v.size].filter(Boolean).join(" · ")}</span>)}</div> : null}
    </Card>);
  const total = (list: VariantInfo[]) => list.reduce((n, v) => n + v.stock, 0);
  const low = (v: VariantInfo) => p.alertBelow > 0 && v.stock < p.alertBelow;
  return (
    <Card title={`Colors and sizes, stock in ${unitName}`} sub={p.stock > 0 ? `Every color and width has its own stock. Total ${qtyText(p.stock, short)} in ${p.godowns.join(" and ")}.` : "Every color and width has its own stock. No stock yet."}>
      {canCreate && <div className="ph-a"><Btn kind="soft" icon="plus" onClick={onAdd}>Add colors and widths</Btn></div>}
      {vs.length === 0 ? <Empty>No colors or widths yet.</Empty> : (
        <div className={canStock ? "mx-touch" : undefined} title={canStock ? "Touch anywhere to add stock" : undefined} onClick={(e) => { if (!canStock || shown.length === 0) return; setBulk((e.target as HTMLElement).closest<HTMLElement>("[data-vid]")?.dataset.vid ?? null); }}>
        <Tbl min={420} head={[{ label: "Color" }, ...widths.map(([, n]) => ({ label: onlyStd ? "Stock" : n, right: true })), ...(onlyStd ? [] : [{ label: "Total", right: true }])]}
          foot={<tfoot><tr><td>All colors</td>{widths.map(([w]) => <td key={w} className="r">{total(shown.filter((v) => v.sizeId === w)).toLocaleString("en-IN")}</td>)}{!onlyStd && <td className="r">{total(shown).toLocaleString("en-IN")}</td>}</tr></tfoot>}>
          {colours.map(([c, info]) => (
            <tr key={c}>
              <td><span className="cellp"><Swatch hex={info.hex ?? "#DCE8E1"} size={34} /><b>{info.name}</b></span></td>
              {widths.map(([w]) => { const v = cell(c, w); const text = low(v!) ? `Low ${v!.stock}` : v!.stock.toLocaleString("en-IN"); return <td key={w} className="r" data-vid={v?.id}>{!v ? "–" : canStock ? <button type="button" className="ib-stk bare" title="Add stock" aria-label={`Add stock, ${info.name} ${widths.find(([id]) => id === w)?.[1] ?? ""}, ${text} now`} onClick={() => setBulk(v.id)}>{text}</button> : text}</td>; })}
              {!onlyStd && <td className="r">{total(shown.filter((v) => (v.colourId ?? "") === c)).toLocaleString("en-IN")}</td>}
            </tr>
          ))}
        </Tbl>
        </div>
      )}
      {bulk !== false && <BulkStock focusId={bulk} tid={tid} p={p} shown={shown} widths={widths} colours={colours} godowns={godowns} short={short} unitName={unitName} onClose={() => setBulk(false)} onDone={() => { setBulk(false); onStock(); }} />}
      <span className="sub">{p.alertBelow > 0 ? `Rows marked Low are under ${qtyText(p.alertBelow, short)}, the alert level for this product.` : "Set Alert below to see Low marks here."}</span>
    </Card>
  );
}

function VariantList({ p, canDelete, tid, run }: { p: ProductDetail; canDelete: boolean; tid: string; run: (fn: () => Promise<unknown>, ok?: string) => Promise<void> }) {
  const vs = p.variants.filter((v) => !v.archived), counted = p.trackStock !== false && !p.isService;
  return (
    <Card title={`All variants (${vs.length})`} sub="Each color and width has its own SKU and barcode.">
      <Tbl min={640} head={[{ label: "Color" }, { label: "Width" }, { label: "SKU" }, { label: "Barcode (EAN-13)" }, { label: "Stock", right: true }, { label: <span className="sr">Actions</span> }]}>
        {vs.map((v) => (
          <tr key={v.id}>
            <td>{v.colour ?? "None"}</td><td>{v.size}</td><td>{v.sku}</td><td><code>{v.ean13}</code></td><td className="r">{!counted ? "Not counted" : <StockPill bare variantId={v.id} label={`${v.colour ?? ""} ${v.size}`} stock={v.stock} onChange={() => void run(async () => undefined)} />}</td>
            <td><span className="ph-a">
              {canDelete && <Btn kind="danger" className="sm" aria-label={`Delete ${v.sku}`} onClick={() => { if (confirm(`Delete ${[v.colour, v.size].filter(Boolean).join(" ")}? ${toArchive()}`)) void run(() => catalog.removeVariant(tid, v.id)); }}>Delete</Btn>}
            </span></td>
          </tr>
        ))}
      </Tbl>
    </Card>
  );
}

function PhotoBlock({ p, sel, setSel, canEdit, tid, run }: { p: ProductDetail; sel?: string; setSel: (v: string) => void; canEdit: boolean; tid: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const main = p.images.find((i) => i.id === sel) ?? p.images[0];
  const slotOf = (k: string) => p.images.find((i) => i.slot === k);
  const nextSlot = SLOTS.find(([k]) => !slotOf(k))?.[0];
  return (
    <>
      <div className="pd-main">{main ? <Photo src={main.url} lqip={main.lqip} alt={`${p.name} photo`} ratio="3 / 2" /> : <div className="pd-nophoto"><Ico n="image" size={32} /><span>No photo yet</span></div>}</div>
      <div className="pd-thumbs">
        {SLOTS.map(([k, label]) => { const i = slotOf(k);
          // An empty slot is a tile that takes a photo for exactly that slot.
          if (!i && canEdit) return (
            <label key={k} className="pd-th" style={{ cursor: "pointer" }} title={`Add ${label} photo`}>
              <input type="file" accept="image/*" hidden aria-label={`Add ${label} photo`} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(async () => { await catalog.uploadImage(tid, p.id, f, k); }); }} />
              <span className="pd-empty" /><span>{label}</span>
            </label>);
          return (
          <button type="button" key={k} className="pd-th" aria-pressed={!!i && main?.id === i.id} disabled={!i} onClick={() => i && setSel(i.id)} aria-label={i ? `Show ${label} photo` : `${label}: no photo`}>
            {i ? <Photo src={i.thumbUrl} lqip={i.lqip} alt="" ratio="3 / 2" /> : <span className="pd-empty" />}<span>{label}</span>
          </button>); })}
      </div>
      {canEdit && (
        <>
          <PhotoPick multiple onFiles={(files) => void run(async () => { const free = SLOTS.map(([k]) => k).filter((k) => !slotOf(k)); let n = 0; for (const f of files) await catalog.uploadImage(tid, p.id, f, free[n++]); })} />
          {nextSlot && <span className="sub">Next photo goes to {SLOTS.find(([k]) => k === nextSlot)![1]}.</span>}
        </>
      )}
    </>
  );
}

function PhotoSlots({ p, canEdit, tid, run }: { p: ProductDetail; canEdit: boolean; tid: string; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const extras = p.images.filter((i) => !i.slot && !i.colourId);
  const colours = [...new Map(p.variants.filter((v) => !v.archived && v.colourId).map((v) => [v.colourId!, v.colour ?? ""])).entries()];
  const tile = (i: ImageInfo | undefined, key: string, label: string, slot?: string) => (
    <Card key={key} title={label} className="pd-slot">
      {i ? <Photo src={i.url} lqip={i.lqip} alt={`${p.name} ${label}`} ratio="3 / 2" /> : <div className="pd-nophoto"><Ico n="image" size={28} /><span>No photo</span></div>}
      {canEdit && (
        <div className="ph-a">
          <PhotoPick label={`${label} `} gallery={`${i ? "Replace" : "Upload"} ${label} photo`} onFiles={(f) => void run(() => catalog.uploadImage(tid, p.id, f[0]!, slot))} />
          {i && <Btn kind="danger" aria-label={`Remove ${label} photo`} onClick={() => void run(() => catalog.removeImage(tid, i.id))}>Remove</Btn>}
        </div>
      )}
    </Card>
  );
  return <><div className="pd-slots">{SLOTS.map(([k, label]) => tile(p.images.find((i) => i.slot === k), k, label, k))}{extras.map((i, n) => tile(i, i.id, `Other ${n + 1}`))}</div>
    {colours.length > 0 && (
      <Card title="Photo of each colour" sub="Shown when you pick this colour on a bill or order.">
        <div className="pd-slots" style={{ marginTop: 12 }}>
          {colours.map(([cid, name]) => { const im = p.images.find((x) => x.colourId === cid); return (
            <div className="pd-slot" key={cid}>
              {im ? <Photo src={im.url} lqip={im.lqip} alt={`${name} photo`} ratio="3 / 2" /> : <div className="pd-nophoto"><Ico n="image" size={28} /><span>{name}</span></div>}
              <strong style={{ textAlign: "center" }}>{name}</strong>
              {canEdit && <div className="ph-a"><PhotoPick label={`${name} `} gallery={`${im ? "Replace" : "Upload"} ${name} colour photo`} onFiles={(f) => void run(async () => { if (im) await catalog.removeImage(tid, im.id); await catalog.uploadImage(tid, p.id, f[0]!, undefined, cid); })} /></div>}
            </div>); })}
        </div>
      </Card>)}
  </>;
}

function ExtraCard({ f, set, groups, canEdit, tid }: { f: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; groups: OptionGroup[]; canEdit: boolean; tid: string }) {
  const [adding, setAdding] = useState(false);
  const [pick, setPick] = useState(""), [custom, setCustom] = useState("");
  const [gs, setGs] = useState(groups);
  useEffect(() => setGs(groups), [groups]);
  const used = new Set(f.extra.map((e) => e.name.toLowerCase()));
  const free = gs.filter((g) => !used.has(g.name.toLowerCase()));
  const update = (i: number, v: string) => set("extra", f.extra.map((e, j) => (j === i ? { ...e, value: v } : e)));
  const add = async () => {
    const name = (pick === "__custom" ? custom : pick).trim();
    if (!name || used.has(name.toLowerCase())) return;
    set("extra", [...f.extra, { name, value: "" }]); setAdding(false); setPick(""); setCustom("");
  };
  const addOption = async (g: OptionGroup, value: string) => { if (value && !g.values.some((v) => v.name === value)) setGs(await catalog.addOptionValue(tid, g.id, value).catch(() => gs)); };
  return (
    <Card title="Extra details" sub="Add only the fields your business uses. They also work as filters.">
      {f.extra.map((e, i) => {
        const g = gs.find((x) => x.name.toLowerCase() === e.name.toLowerCase());
        return (
          <div key={e.name} className="xrow">
            {g
              ? <DropSel label={e.name} value={e.value} disabled={!canEdit} onChange={(v) => update(i, v)} options={[{ id: "", label: "Choose" }, ...(!g.values.some((v) => v.name === e.value) && e.value ? [{ id: e.value, label: e.value }] : []), ...g.values.map((v) => ({ id: v.name, label: v.name }))]} />
              : <Input label={e.name} value={e.value} disabled={!canEdit} maxLength={200} onChange={(ev) => update(i, ev.target.value)} onBlur={() => { const gg = gs.find((x) => x.name.toLowerCase() === e.name.toLowerCase()); if (gg) void addOption(gg, e.value); }} />}
            {canEdit && <button type="button" className="iconbtn xrm" aria-label={`Remove ${e.name}`} onClick={() => set("extra", f.extra.filter((_, j) => j !== i))}><Ico n="close" size={16} /></button>}
          </div>
        );
      })}
      {f.extra.length === 0 && !adding && <span className="sub">No extra details yet.</span>}
      {canEdit && adding && (
        <div className="xadd">
          <DropSel label="Field" value={pick} onChange={setPick} options={[{ id: "", label: "Choose a field" }, ...free.map((g) => ({ id: g.name, label: g.name })), { id: "__custom", label: "Another field…" }]} />
          {pick === "__custom" && <Input label="Field name" value={custom} maxLength={40} onChange={(e) => setCustom(e.target.value)} />}
          <div className="ph-a"><Btn kind="secondary" onClick={() => setAdding(false)}>Cancel</Btn><Btn onClick={() => void add()} disabled={!pick || (pick === "__custom" && !custom.trim())}>Add field</Btn></div>
        </div>
      )}
      {canEdit && !adding && <Btn kind="soft" block icon="plus" onClick={() => setAdding(true)}>Add a field</Btn>}
    </Card>
  );
}

function ListPrices({ base, setBase, tid, id, lists, reload, canEdit, canCreate }: { tid: string; id: string; lists: { id: string; name: string; priceCode: string; price: number | null }[]; base: { k: string; label: string; value: string }[]; setBase: (k: string, v: string) => void; reload: () => Promise<unknown>; canEdit: boolean; canCreate: boolean }) {
  const [vals, setVals] = useState<Record<string, string>>({});
  const [nl, setNl] = useState({ name: "", priceCode: "" });
  const [err, setErr] = useState<string>(), [ok, setOk] = useState<string>();
  const go = async (fn: () => Promise<unknown>, msg: string) => { setErr(undefined); setOk(undefined); try { await fn(); await reload(); setOk(msg); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not reach the server."); } };
  const changed = lists.filter((l) => vals[l.id] !== undefined && vals[l.id] !== "" && Number(vals[l.id]) !== l.price);
  return (
    <Card title="Price lists" sub="Special rates for groups of customers. Customers linked to a list get these prices on bills.">
      {(
        <Tbl min={420} head={[{ label: "Price list" }, { label: "Label code" }, { label: "Price", right: true, w: 160 }]}>
          {base.map((b) => (
            <tr key={b.k}><td><b>{b.label}</b> <span className="pill">Standard</span></td><td>–</td>
              <td className="r"><input className="plin" aria-label={`${b.label} in price lists`} inputMode="decimal" disabled={!canEdit} placeholder="Not set" value={b.value ? `₹${b.value}` : ""} onFocus={(e) => e.currentTarget.select()} onChange={(e) => setBase(b.k, digits(e.target.value.replace("₹", "")))} /></td></tr>
          ))}
          {lists.map((l) => (
            <tr key={l.id}><td><b>{l.name}</b></td><td>{l.priceCode || "–"}</td>
              <td className="r"><input className="plin" aria-label={`${l.name} price`} inputMode="decimal" disabled={!canEdit} placeholder={l.price === null ? "Not set" : ""} value={vals[l.id] !== undefined ? (vals[l.id] ? `₹${vals[l.id]}` : "") : l.price === null ? "" : rs(l.price)} onChange={(e) => setVals({ ...vals, [l.id]: digits(e.target.value.replace("₹", "")) })} /></td></tr>
          ))}
        </Tbl>
      )}
      {base.length > 0 && <p className="sub" style={{ margin: 0 }}>Sale price and Retail (MRP) are the same prices as in Prices above. Press Save at the top to keep a change made here.</p>}
      <ErrorText>{err}</ErrorText><Notice>{ok}</Notice>
      <div className="ph-a">
        {canEdit && <Btn disabled={!changed.length} onClick={() => void go(async () => { for (const l of changed) await catalog.setPricelistItems(tid, l.id, [{ productId: id, price: Number(vals[l.id]) }]); setVals({}); }, "Prices saved.")}>Save list prices</Btn>}
      </div>
      {canCreate && (
        <form className="xadd" onSubmit={(e) => { e.preventDefault(); void go(async () => { await catalog.createPricelist(tid, { name: nl.name, priceCode: nl.priceCode }); setNl({ name: "", priceCode: "" }); }, "Price list added."); }}>
          <div className="fgrid"><Input label="New price list" value={nl.name} maxLength={60} onChange={(e) => setNl({ ...nl, name: e.target.value })} /><Input label="Label code" value={nl.priceCode} maxLength={20} hint="Printed on tags instead of the price" onChange={(e) => setNl({ ...nl, priceCode: e.target.value })} /></div>
          <div className="ph-a"><Btn kind="secondary" type="submit" disabled={!nl.name.trim()}>Add price list</Btn></div>
        </form>
      )}
    </Card>
  );
}

function Codes({ p }: { p: ProductDetail }) {
  const vs = p.variants.filter((v) => !v.archived);
  return (
    <Card title="Barcode and QR" sub="Every color and width has its own barcode and QR. Print them from Barcode labels."
      action={<LinkBtn kind="secondary" icon="barcode" href={`/app/barcode-labels?products=${p.id}`}>Print labels</LinkBtn>}>
      <Tbl min={640} head={[{ label: "Color" }, { label: "Width" }, { label: "SKU" }, { label: "Barcode" }, { label: "QR" }]}>
        {vs.map((v) => <tr key={v.id}><td>{v.colour ?? "None"}</td><td>{v.size}</td><td>{v.sku}</td><td><Barcode code={v.ean13} height={30} /></td><td><Qr code={v.ean13} size={64} /></td></tr>)}
      </Tbl>
    </Card>
  );
}

/** One step to add colors and widths to a saved product: pick them like on the new-product form, then type the stock of each one in the grid below. */
function AddAttributes({ p, m, tid, canStock, onClose, onDone }: { p: ProductDetail; m: Masters; tid: string; canStock: boolean; onClose: () => void; onDone: (msg: string) => Promise<void> }) {
  const live = p.variants.filter((v) => !v.archived);
  const [sizes, setSizes] = useState<MasterItem[]>(m.sizes), [colours, setColours] = useState<MasterItem[]>(m.colours);
  const [pickW, setPickW] = useState<string[]>([]), [pickC, setPickC] = useState<string[]>([]);
  const [vals, setVals] = useState<Record<string, string>>({}), [godown, setGodown] = useState(m.godowns[0]?.id ?? "");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const addMaster = async (kind: "sizes" | "colours", name: string, hex: string) => {
    const list = kind === "sizes" ? sizes : colours;
    const have = list.find((x) => x.name.toLowerCase() === name.toLowerCase());
    const it = have ?? (await settings.addMaster(tid, kind, kind === "colours" ? { name, hex } : { name }));
    if (kind === "sizes") { if (!have) setSizes((o) => [...o, it]); setPickW((o) => (o.includes(it.id) ? o : [...o, it.id])); }
    else { if (!have) setColours((o) => [...o, it]); setPickC((o) => (o.includes(it.id) ? o : [...o, it.id])); }
  };
  // Colors and widths the product already has are used too, so the grid shows every new combination that will be made.
  const haveC = [...new Map(live.filter((v) => v.colourId).map((v) => [v.colourId!, { id: v.colourId!, name: v.colour ?? "", hex: v.colourHex }])).values()];
  const haveW = [...new Map(live.filter((v) => !isStd(v.size)).map((v) => [v.sizeId, { id: v.sizeId, name: v.size }])).values()];
  const gridC = [...new Map([...(pickW.length ? haveC : []), ...pickC.map((id) => { const c = colours.find((x) => x.id === id); return { id, name: c?.name ?? "", hex: (c?.hex as string | null) ?? null }; })].map((c) => [c.id, c])).values()];
  const gridW = [...new Map([...(pickC.length ? haveW : []), ...pickW.map((id) => ({ id, name: sizes.find((x) => x.id === id)?.name ?? "" }))].map((w) => [w.id, w])).values()];
  const none = pickC.length === 0 && pickW.length === 0;
  const save = async () => {
    if (none) return setErr("Pick at least one color or width.");
    setBusy(true); setErr(undefined);
    try {
      const res = await catalog.addToMatrix(tid, p.id, { colourIds: pickC, sizeIds: pickW });
      await dropPlaceholders(tid, res.variants);
      const lines = res.variants.filter((v) => !v.archived).map((v) => ({ variantId: v.id, qty: roundQty(Number(vals[`${v.colourId ?? ""}|${isStd(v.size) ? "" : v.sizeId}`]) || 0) })).filter((l) => l.qty > 0);
      if (lines.length && canStock) {
        let gid = godown;
        if (!gid) gid = (await settings.addMaster(tid, "godowns", { name: "Main godown" })).id;
        await stock.post(tid, "adjust", { godownId: gid, reason: "Opening stock", note: `Stock added for ${p.name}`, lines });
      }
      await onDone("Colors and widths added.");
    } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not add them."); setBusy(false); }
  };
  return (
    <Modal title="Add colors and widths" width={760} onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={none} onClick={() => void save()}>Add</Btn></>}>
      {(haveW.length > 0 || haveC.length > 0) && <p className="sub" style={{ margin: 0 }}>Already in this product: {[haveW.length ? `widths ${haveW.map((w) => w.name).join(", ")}` : "", haveC.length ? `colors ${haveC.map((c) => c.name).join(", ")}` : ""].filter(Boolean).join(" · ")}. They are included automatically, pick only the new ones.</p>}
      <Chips label="New widths" items={sizes.filter((x) => !haveW.some((w) => w.id === x.id))} picked={pickW} onChange={setPickW} onAdd={(n) => addMaster("sizes", n, "")} />
      <Chips label="New colors" items={colours.filter((x) => !haveC.some((c) => c.id === x.id))} picked={pickC} onChange={setPickC} swatch onAdd={(n, h) => addMaster("colours", n, h)} />
      <p className="sub" style={{ margin: 0 }}>{none ? "Pick the widths and colors to add. Ones this product already has are kept as they are." : `Adds ${[pickW.length ? plural(pickW.length, "width") : "", pickC.length ? plural(pickC.length, "color") : ""].filter(Boolean).join(" and ")}. Each one gets its own SKU and barcode.`}</p>
      {canStock && !none && <OpeningGrid colours={gridC.length ? gridC : [{ id: "", name: "All", hex: null }]} widths={gridW} vals={vals} setVals={setVals} godowns={m.godowns} godown={godown} setGodown={setGodown} unitName={unitWord("", p.unitName ?? "")} />}
      {err && <p className="err" role="alert">{err}</p>}
    </Modal>
  );
}

