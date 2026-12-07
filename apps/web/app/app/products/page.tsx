"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { MasterItem, ProductListItem } from "@dhagabook/shared";
import { ApiError, catalog, settings } from "../../lib/api";
import { Photo } from "../../components/photo";
import { useDebounced } from "../../components/use-debounced";
import { Button, ErrorText, Skeleton } from "../../components/ui";
import { useSession } from "../session";

export default function Products() {
  const s = useSession();
  const [q, setQ] = useState("");
  const dq = useDebounced(q, 300);
  const [categoryId, setCategoryId] = useState(""), [colourId, setColourId] = useState("");
  const [cats, setCats] = useState<MasterItem[]>([]), [cols, setCols] = useState<MasterItem[]>([]);
  const [items, setItems] = useState<ProductListItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [view, setView] = useState<"grid" | "list">("grid");
  const [error, setError] = useState<string>();
  const [loadingMore, setLoadingMore] = useState(false);
  const abort = useRef<AbortController | null>(null);

  useEffect(() => { void Promise.all([settings.masters(s.team.id, "categories"), settings.masters(s.team.id, "colours")]).then(([a, b]) => { setCats(a); setCols(b); }); }, [s.team.id]);

  const run = useCallback(async (cursor?: string) => {
    abort.current?.abort(); // a newer search cancels the older one: no stale results, no duplicate work
    const ac = (abort.current = new AbortController());
    try {
      const page = await catalog.list(s.team.id, { q: dq, categoryId, colourId, cursor }, ac.signal);
      setItems((cur) => (cursor && cur ? [...cur, ...page.items] : page.items)); setNext(page.nextCursor); setError(undefined);
    } catch (e) { if (!(e instanceof DOMException && e.name === "AbortError") && !ac.signal.aborted) setError(e instanceof ApiError ? e.message : "Could not load products."); }
    finally { setLoadingMore(false); }
  }, [s.team.id, dq, categoryId, colourId]);
  useEffect(() => { setItems(null); void run(); return () => abort.current?.abort(); }, [run]);

  return (
    <>
      <div className="page-h">
        <h1>Products</h1>
        <span className="inline">
          {s.can("products", "create") && <><Link className="btn ghost sm" href="/app/products/import">Import</Link><Link className="btn sm" href="/app/products/new">New design</Link></>}
        </span>
      </div>
      <div className="inline" style={{ marginBottom: 16 }}>
        <input type="search" aria-label="Search products" placeholder="Search design or name" value={q} onChange={(e) => setQ(e.target.value)} style={{ flex: "1 1 200px", minHeight: 44 }} />
        <select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)} style={{ minHeight: 44 }}><option value="">All categories</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <select aria-label="Colour" value={colourId} onChange={(e) => setColourId(e.target.value)} style={{ minHeight: 44 }}><option value="">All colours</option>{cols.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
        <Button size="sm" variant="ghost" aria-pressed={view === "list"} onClick={() => setView(view === "grid" ? "list" : "grid")}>{view === "grid" ? "List view" : "Photo grid"}</Button>
      </div>
      <ErrorText>{error}</ErrorText>
      {!items ? (
        <div className="pgrid" aria-busy="true">{Array.from({ length: 10 }, (_, i) => <div key={i} className="pcard"><Skeleton h={140} /><div style={{ height: 8 }} /><Skeleton w="70%" h={16} /></div>)}</div>
      ) : items.length === 0 ? (
        <div className="card"><p style={{ margin: 0 }}>No products found.</p></div>
      ) : view === "grid" ? (
        <div className="pgrid">
          {items.map((p) => (
            <Link key={p.id} href={`/app/products/${p.id}`} className="pcard">
              <Photo src={p.thumbUrl} lqip={p.lqip} alt={`${p.designNo} ${p.name}`} />
              <b>{p.designNo}</b><span className="muted" style={{ fontSize: 13 }}>{p.name}</span>
              <div style={{ fontSize: 13 }}>₹{p.mrp} · {p.variantCount} variants</div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="card tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Design</th><th>Name</th><th>MRP</th><th>Variants</th></tr></thead><tbody>
          {items.map((p) => <tr key={p.id}><td><Link href={`/app/products/${p.id}`}>{p.designNo}</Link></td><td>{p.name}</td><td>₹{p.mrp}</td><td>{p.variantCount}</td></tr>)}
        </tbody></table></div>
      )}
      {next && <p style={{ textAlign: "center" }}><Button variant="ghost" busy={loadingMore} onClick={() => { setLoadingMore(true); void run(next); }}>Load more</Button></p>}
    </>
  );
}
