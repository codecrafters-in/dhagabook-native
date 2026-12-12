"use client";
import { usePager } from "../../components/pager";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { bundlePart, type BundleInfo, type CategoryRow, type ProductListItem } from "@dhagabook/shared";
import { ApiError, catalog, stock } from "../../lib/api";
import { plural, qtyText, rs, unitShort } from "../../lib/catalog";
import { Btn, Empty, Ico, LinkBtn, PageHead, SearchBox, Seg, Tbl, usePop } from "../../components/ds";
import { Modal, RowMenu } from "../../components/acct-ui";
import { Photo } from "../../components/photo";
import { useDebounced } from "../../components/use-debounced";
import { ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

const SORTS = [["newest", "Newest"], ["name", "Name"], ["code", "Code"], ["stock", "Most stock"]] as const;
const PRICES = [["", "Any price", {}], ["u500", "Under ₹500", { maxPrice: "499.99" }], ["500", "₹500 to ₹1,000", { minPrice: "500", maxPrice: "1000" }], ["1000", "₹1,000 to ₹2,000", { minPrice: "1000.01", maxPrice: "2000" }], ["2000", "Above ₹2,000", { minPrice: "2000.01" }]] as const;
const STOCKS = [["", "All stock"], ["low", "Low stock"], ["in", "In stock"], ["out", "Out of stock"]] as const;

/** A filter button with a popover, as drawn in the design. `children` gets a close function. */
function Filter({ label, active, children, width = 260 }: { label: string; active?: boolean; children: (close: () => void) => ReactNode; width?: number }) {
  const p = usePop();
  return (
    <div className="fwrap" ref={p.ref}>
      <button type="button" className="fbtn" aria-haspopup="dialog" aria-expanded={p.open} data-on={active || undefined} onClick={() => p.setOpen(!p.open)}>{label}<Ico n="chevron" size={16} /></button>
      {p.open && <div className="fpop" role="dialog" aria-label={label} style={{ width }}>{children(() => p.setOpen(false))}</div>}
    </div>
  );
}

const csvCell = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;

export default function Products() {
  const s = useSession();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [categoryId, setCategoryId] = useState("");
  const [price, setPrice] = useState("");
  const [stockLevel, setStockLevel] = useState(""), [sort, setSort] = useState("newest");
  const [view, setViewRaw] = useState<"grid" | "list">("grid"), [drafts, setDrafts] = useState(false);
  // The choice is remembered; on a phone, where one photo card fills the screen, the compact list is the first choice.
  useEffect(() => { try { const v = localStorage.getItem("dhagabook.products.view"); setViewRaw(v === "grid" || v === "list" ? v : window.innerWidth < 700 ? "list" : "grid"); } catch { /* private mode */ } }, []);
  const setView = (v: "grid" | "list") => { setViewRaw(v); try { localStorage.setItem("dhagabook.products.view", v); } catch { /* private mode */ } };
  const [cats, setCats] = useState<CategoryRow[]>([]);
  const [items, setItems] = useState<ProductListItem[] | null>(null);
  const [total, setTotal] = useState<number | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const pg = usePager(items ?? [], !!next, () => (next ? run(next) : undefined));
  const [error, setError] = useState<string>();
  const [picked, setPicked] = useState<string[]>([]), [selecting, setSelecting] = useState(false);
  const [bundles, setBundles] = useState<BundleInfo[]>([]);
  const abort = useRef<AbortController | null>(null);
  const tid = s.team.id;
  const canParties = s.can("parties", "view");

  useEffect(() => { const c = new URLSearchParams(window.location.search).get("category"); if (c) setCategoryId(c); }, []);
  useEffect(() => {
    void catalog.categories(tid).then(setCats, () => undefined);
  }, [tid, canParties]);

  const run = useCallback(async (cursor?: string) => {
    abort.current?.abort(); // a newer search cancels the older one: no stale results, no duplicate work
    const ac = (abort.current = new AbortController());
    try {
      const page = await catalog.list(tid, { q: dq, categoryId, ...(PRICES.find(([id]) => id === price)?.[2] ?? {}), stock: stockLevel, sort: sort === "newest" ? "" : sort, archived: drafts ? "only" : undefined, cursor }, ac.signal);
      setItems((cur) => (cursor && cur ? [...cur, ...page.items] : page.items)); setNext(page.nextCursor); setError(undefined);
      if (!cursor) setTotal(page.total);
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError") && !ac.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load products."); }
  }, [tid, dq, categoryId, price, stockLevel, sort, drafts]);
  useEffect(() => { setItems(null); setPicked([]); void run(); return () => abort.current?.abort(); }, [run]);

  useEffect(() => { if (s.can("stock", "view")) void stock.bundles(tid).then((b) => setBundles(b.filter((x) => !x.archived)), () => undefined); }, [tid, s]);
  const shownBundles = drafts ? [] : bundles.filter((b) => !dq.trim() || `${b.name} ${b.designNo}`.toLowerCase().includes(dq.trim().toLowerCase()));
  const [gone, setGone] = useState<{ ids: string[]; names: string; forever: boolean } | null>(null), [busy, setBusy] = useState(false);
  const canDelete = s.can("products", "delete"), canEdit = s.can("products", "edit");
  const menu = (p: ProductListItem) => [
    { label: "View", href: `/app/products/${p.id}` },
    ...(canEdit && !drafts ? [{ label: "Edit", href: `/app/products/${p.id}` }] : []),
    ...(s.can("products", "create") && !drafts ? [{ label: "Duplicate", href: `/app/products/new?copy=${p.id}` }, { label: "Print labels", href: "/app/barcode-labels" }] : []),
    ...(drafts && canEdit ? [{ label: "Restore", onClick: () => void restore(p) }] : []),
    ...(canDelete ? [{ label: drafts ? "Delete for good" : "Delete", danger: true, onClick: () => setGone({ ids: [p.id], names: p.name, forever: drafts }) }] : []),
  ];
  async function confirmDelete() {
    if (!gone) return; setBusy(true); setError(undefined);
    try {
      for (const id of gone.ids) { if (gone.forever) await catalog.remove(tid, id); else await catalog.update(tid, id, { archived: true }); }
      setItems((c) => (c ?? []).filter((x) => !gone.ids.includes(x.id))); setPicked((c) => c.filter((x) => !gone.ids.includes(x))); setGone(null);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not delete."); setGone(null); } finally { setBusy(false); }
  }
  const restore = async (p: ProductListItem) => { try { await catalog.update(tid, p.id, { archived: false }); setItems((c) => (c ?? []).filter((x) => x.id !== p.id)); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not restore."); } };
  const catName = (id: string) => cats.find((c) => c.id === id)?.name ?? "All categories";
  const opts = (p: ProductListItem) => [p.colourCount ? plural(p.colourCount, "color") : "", p.widthCount ? plural(p.widthCount, "width") : ""].filter(Boolean).join(" · ") || plural(p.variantCount, "variant");
  const unit = (p: ProductListItem) => unitShort(p.unitName, p.unitCode);
  const exportCsv = () => {
    const rows = [["Product", "Code", "Category", "Wholesale", "Retail", "Stock", "Options"], ...(items ?? []).map((p) => [p.name, p.designNo, p.categoryName ?? "", p.priceWholesale, p.mrp, qtyText(p.stock, unit(p)), opts(p)])];
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([rows.map((r) => r.map(csvCell).join(",")).join("\n")], { type: "text/csv" }));
    a.download = "products.csv"; a.click(); URL.revokeObjectURL(a.href);
  };

  const radioPop = (title: string, list: readonly (readonly [string, string])[], value: string, set: (v: string) => void) => function RadioPop(close: () => void) {
    return <div className="fl"><strong>{title}</strong>{list.map(([id, name]) => <button type="button" key={id} className="fo" aria-pressed={value === id} onClick={() => { set(id); close(); }}>{name}{value === id && <Ico n="check" size={16} />}</button>)}</div>;
  };

  return (
    <>
      <PageHead title="Products" sub={drafts ? "Products you deleted. Restore one to use it again." : view === "list" ? "List view with photo, stock and rates" : `${total ?? "…"} designs, each with its own colors, sizes and photos`}>
        {view === "grid" && s.can("products", "create") && <LinkBtn kind="secondary" icon="upload" href="/app/products/import">Import from Excel</LinkBtn>}
        {view === "grid" && <LinkBtn kind="secondary" icon="barcode" href="/app/barcode-labels">Print labels</LinkBtn>}
        {s.can("products", "create") && <LinkBtn icon="plus" href="/app/products/new">Add product</LinkBtn>}
      </PageHead>
      <div className="frow">
        <div className="fgroup">
          <SearchBox value={q} onChange={setQ} placeholder="Search name, code or barcode" width={300} />
          <Filter label={categoryId ? catName(categoryId) : "All categories"} active={!!categoryId}>{radioPop("Category", [["", "All categories"], ...cats.map((c) => [c.id, c.parentId ? `${catName(c.parentId)} / ${c.name}` : c.name] as const)], categoryId, setCategoryId)}</Filter>
          <Filter label="Stock level" active={!!stockLevel}>{radioPop("Stock level", STOCKS, stockLevel, setStockLevel)}</Filter>
          <Filter label={price ? PRICES.find(([id]) => id === price)![1] : "Price"} active={!!price}>{radioPop("Price", PRICES.map(([id, n]) => [id, n] as const), price, setPrice)}</Filter>
        </div>
        <div className="fgroup">
          {view === "list" && <><Btn kind="secondary" icon="download" onClick={exportCsv} disabled={!items?.length}>Export</Btn><button type="button" className="iconbtn bordered" aria-label="Print" onClick={() => window.print()}><Ico n="print" /></button></>}
          {s.can("products", "edit") && <Seg label="Show" value={drafts ? "d" : "p"} onChange={(v) => setDrafts(v === "d")} items={[{ id: "p", label: "Products" }, { id: "d", label: "Drafts" }]} />}
          {view === "grid" && canDelete && !!items?.length && <Btn kind="secondary" onClick={() => { setSelecting(!selecting); setPicked([]); }}>{selecting ? "Done" : "Select"}</Btn>}
          <Seg label="View" value={view} onChange={setView} items={[{ id: "grid", label: "Photo grid" }, { id: "list", label: "List" }]} />
          {view === "grid" && <Filter label={`Sort: ${SORTS.find(([id]) => id === sort)![1]}`}>{radioPop("Sort by", SORTS, sort, setSort)}</Filter>}
        </div>
      </div>
      <ErrorText>{error}</ErrorText>
      {(selecting || (view === "list" && picked.length > 0)) && canDelete && !!items?.length && <div className="selbar" role="status"><span><b>{picked.length}</b> selected</span><button type="button" className="lnk" onClick={() => setPicked(picked.length === items.length ? [] : items.map((p) => p.id))}>{picked.length === items.length ? "Clear selection" : "Select all"}</button><span className="sp" /><Btn kind="danger" disabled={!picked.length} onClick={() => setGone({ ids: picked, names: `${picked.length} product${picked.length === 1 ? "" : "s"}`, forever: drafts })}>{drafts ? "Delete for good" : "Delete"}{picked.length ? ` (${picked.length})` : ""}</Btn></div>}
      {!items ? (
        <div className="pcg" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <div key={i} className="pcd"><Skeleton h={176} /><div className="pb"><Skeleton w="70%" h={16} /><Skeleton w="40%" h={12} /></div></div>)}</div>
      ) : items.length === 0 ? (
        <div className="card"><Empty>No products found.</Empty></div>
      ) : view === "grid" ? (
        <div className="pcg">
          {pg.view.map((p) => (
            <div key={p.id} className="pcd pcm" data-picked={picked.includes(p.id) || undefined}>
              <Link href={`/app/products/${p.id}`} className="pim" aria-label={`Open ${p.name}`}>
                <div className="im">
                  <Photo src={p.thumbUrl} lqip={p.lqip} alt="" ratio="3 / 2" />
                  <span className={`bd${p.lowCount ? " low" : ""}`} data-sel={selecting || undefined}>{p.lowCount ? `Low: ${p.lowColour}` : p.stock > 0 ? "In stock" : "Out of stock"}</span>
                </div>
              </Link>
              {selecting && canDelete && <label className="pcd-chk"><input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /></label>}
              <div className="pb">
                <div className="trow"><Link href={`/app/products/${p.id}`} className="ttl">{p.name}</Link><RowMenu label={`Actions for ${p.name}`} items={menu(p)} /></div>
                <Link href={`/app/products/${p.id}`} className="pdt">
                  <span className="cd">{p.designNo}{p.categoryName ? ` · ${p.categoryName}` : ""}</span>
                  <div className="pr"><span className="pv">{rs(p.priceWholesale || p.mrp)}{unit(p) && <small> per {unit(p)}</small>}</span><span className="pq">{qtyText(p.stock, unit(p))}</span></div>
                  <span className="cd">{opts(p)}</span>
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <Tbl cards min={900} head={[...(canDelete ? [{ label: <input type="checkbox" aria-label="Select all" checked={picked.length === items.length} onChange={(e) => setPicked(e.target.checked ? items.map((p) => p.id) : [])} />, w: 44 }] : []), { label: "Product" }, { label: "Code" }, { label: "Category" }, { label: "Wholesale", right: true }, { label: "Retail", right: true }, { label: "Stock", right: true }, { label: "Options" }, { label: <span className="sr">Actions</span>, w: 48 }]}>
          {pg.view.map((p) => (
            <tr key={p.id}>
              {canDelete && <td><input type="checkbox" aria-label={`Select ${p.name}`} checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /></td>}
              <td><Link href={`/app/products/${p.id}`} className="cellp"><span className="thumb"><Photo src={p.thumbUrl} lqip={p.lqip} alt="" /></span><b>{p.name}</b></Link></td>
              <td>{p.designNo}</td><td>{p.categoryName ?? ""}</td>
              <td className="r">{rs(p.priceWholesale)}</td><td className="r">{rs(p.mrp)}</td><td className="r">{qtyText(p.stock, unit(p))}</td><td>{opts(p)}</td>
              <td className="act"><RowMenu label={`Actions for ${p.name}`} items={menu(p)} /></td>
            </tr>
          ))}
        </Tbl>
      )}
      {shownBundles.length > 0 && (
        <section aria-label="Bundles" className="stack" style={{ gap: 10 }}>
          <div className="sl-bar" style={{ justifyContent: "space-between" }}><strong>Bundles</strong><Link className="btn ghost" href="/app/bundles">Open bundles</Link></div>
          <div className="pcg">
            {shownBundles.map((b) => { const per = b.items.reduce((a, i) => a + i.qty, 0); const made = b.onHand.reduce((a, o) => a + o.qty, 0); return (
              <Link key={b.id} href="/app/bundles" className="pcd"><div className="im"><Photo src={b.thumbUrl} lqip={b.lqip} alt="" ratio="3 / 2" /></div><div className="pb">
                <strong>{b.name}</strong>
                <span className="cd">{b.designNo} · {per} per bundle</span>
                <span className="cd">{b.items.map((i) => `${bundlePart(b, i)} × ${i.qty}`).join(" · ")}</span>
                <div className="pr"><span className="pq">{made > 0 ? `${made} made` : "None made yet"}</span></div>
              </div></Link>); })}
          </div>
        </section>)}
      {gone && <Modal title={gone.forever ? "Delete for good?" : "Delete this product?"} onClose={() => setGone(null)} footer={<><Btn kind="secondary" onClick={() => setGone(null)}>Keep {gone.ids.length === 1 ? "it" : "them"}</Btn><Btn kind="danger" busy={busy} onClick={() => void confirmDelete()}>{gone.forever ? "Delete for good" : "Delete"}</Btn></>}>
        <p style={{ margin: 0 }}>{gone.forever ? `${gone.names} will be removed for good, with all its colors and sizes. This cannot be undone.` : `${gone.names} moves to Drafts. It disappears from lists, sales and scanning, and you can restore it any time from Products, Drafts.`}</p>
      </Modal>}
      {picked.length > 0 && <p style={{ margin: 0 }}><LinkBtn kind="secondary" icon="barcode" href={`/app/barcode-labels?products=${picked.join(",")}`}>Print labels for {picked.length} selected</LinkBtn></p>}
      {pg.node}
    </>
  );
}
