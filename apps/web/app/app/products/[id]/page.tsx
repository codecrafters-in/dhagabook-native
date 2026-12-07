"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { MasterItem, ProductDetail } from "@dhagabook/shared";
import { ApiError, catalog, settings } from "../../../lib/api";
import { Photo } from "../../../components/photo";
import { Button, ErrorText, Field, Select, Skeleton } from "../../../components/ui";
import { useSession } from "../../session";

export default function ProductPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession();
  const r = useRouter();
  const [p, setP] = useState<ProductDetail | null>(null);
  const [m, setM] = useState<Record<string, MasterItem[]>>({});
  const [edit, setEdit] = useState({ name: "", mrp: "", cost: "", hsn: "" });
  const [pick, setPick] = useState<string[]>([]);
  const [nv, setNv] = useState({ sizeId: "", colourId: "" });
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const canEdit = s.can("products", "edit"), canCreate = s.can("products", "create"), canDelete = s.can("products", "delete");

  const load = useCallback(async () => { const d = await catalog.get(s.team.id, id); setP(d); setEdit({ name: d.name, mrp: String(d.mrp), cost: String(d.cost), hsn: d.hsn }); }, [s.team.id, id]);
  useEffect(() => { void load(); void Promise.all((["sizes", "colours"] as const).map(async (k) => [k, await settings.masters(s.team.id, k)] as const)).then((e) => setM(Object.fromEntries(e))); }, [load, s.team.id]);

  const run = async (fn: () => Promise<unknown>) => { setError(undefined); setBusy(true); try { await fn(); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server."); } finally { setBusy(false); } };

  if (!p) return <Skeleton h={300} />;
  return (
    <>
      <div className="page-h">
        <div><p className="muted" style={{ margin: 0 }}><Link href="/app/products">Products</Link></p><h1>{p.designNo} · {p.name}</h1></div>
        {pick.length > 0 && <Link className="btn" href={`/app/products/labels?ids=${pick.join(",")}`}>Print {pick.length} label{pick.length > 1 ? "s" : ""}</Link>}
      </div>
      <ErrorText>{error}</ErrorText>
      <div className="grid c2" style={{ alignItems: "start" }}>
        <section className="card" aria-labelledby="ph">
          <h2 id="ph" style={{ fontSize: 17, marginBottom: 12 }}>Photos</h2>
          <div className="pgrid" style={{ gridTemplateColumns: "repeat(3,1fr)" }}>
            {p.images.map((i) => (
              <div key={i.id}><Photo src={i.thumbUrl} lqip={i.lqip} alt={`${p.designNo} photo`} />{canEdit && <Button size="sm" variant="danger" aria-label="Remove photo" onClick={() => void run(() => catalog.removeImage(s.team.id, i.id))} >Remove</Button>}</div>
            ))}
          </div>
          {p.images.length === 0 && <p className="muted">No photos yet.</p>}
          {canEdit && (
            <label className="btn ghost" style={{ marginTop: 12 }}>
              Add photos
              <input type="file" accept="image/*" multiple hidden onChange={(e) => { const files = [...(e.target.files ?? [])]; e.target.value = ""; void run(async () => { for (const f of files) await catalog.uploadImage(s.team.id, id, f); }); }} />
            </label>
          )}
        </section>
        <section className="card" aria-labelledby="dt">
          <h2 id="dt" style={{ fontSize: 17, marginBottom: 12 }}>Details</h2>
          <form onSubmit={(e) => { e.preventDefault(); void run(() => catalog.update(s.team.id, id, { name: edit.name, mrp: Number(edit.mrp), cost: Number(edit.cost), hsn: edit.hsn })); }}>
            <Field label="Name" disabled={!canEdit} value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} />
            <div className="grid c2"><Field label="MRP" type="number" step="0.01" min={0} disabled={!canEdit} value={edit.mrp} onChange={(e) => setEdit({ ...edit, mrp: e.target.value })} /><Field label="Cost" type="number" step="0.01" min={0} disabled={!canEdit} value={edit.cost} onChange={(e) => setEdit({ ...edit, cost: e.target.value })} /></div>
            <Field label="HSN" disabled={!canEdit} value={edit.hsn} onChange={(e) => setEdit({ ...edit, hsn: e.target.value })} />
            {canEdit && <Button busy={busy} type="submit">Save</Button>}
          </form>
        </section>
      </div>
      <section className="card" style={{ marginTop: 16 }} aria-labelledby="vr">
        <h2 id="vr" style={{ fontSize: 17, marginBottom: 12 }}>Variants ({p.variants.length})</h2>
        <div className="tbl-wrap" tabIndex={0}><table className="tbl">
          <thead><tr><th><span className="sr">Print</span></th><th>Size</th><th>Colour</th><th>SKU</th><th>Barcode (EAN-13)</th><th></th></tr></thead>
          <tbody>{p.variants.map((v) => (
            <tr key={v.id} className={v.archived ? "arch" : undefined}>
              <td><input type="checkbox" aria-label={`Select ${v.sku}`} checked={pick.includes(v.id)} onChange={(e) => setPick(e.target.checked ? [...pick, v.id] : pick.filter((x) => x !== v.id))} /></td>
              <td>{v.size}</td><td>{v.colour ?? "—"}</td><td>{v.sku}</td><td><code>{v.ean13}</code></td>
              <td className="inline">{canEdit && <Button size="sm" variant="ghost" onClick={() => void run(() => catalog.updateVariant(s.team.id, v.id, { archived: !v.archived }))}>{v.archived ? "Restore" : "Archive"}</Button>}{canDelete && <Button size="sm" variant="danger" aria-label={`Delete ${v.sku}`} onClick={() => void run(() => catalog.removeVariant(s.team.id, v.id))}>Delete</Button>}</td>
            </tr>))}</tbody>
        </table></div>
        <div style={{ marginTop: 8 }}><Button size="sm" variant="ghost" onClick={() => setPick(pick.length === p.variants.length ? [] : p.variants.map((v) => v.id))}>{pick.length === p.variants.length ? "Clear selection" : "Select all"}</Button></div>
        {canCreate && (
          <form className="inline" style={{ marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); void run(() => catalog.addVariant(s.team.id, id, { sizeId: nv.sizeId, colourId: nv.colourId || null })); }}>
            <Select label="Size" required value={nv.sizeId} onChange={(e) => setNv({ ...nv, sizeId: e.target.value })}><option value="">Choose</option>{(m.sizes ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Select label="Colour" value={nv.colourId} onChange={(e) => setNv({ ...nv, colourId: e.target.value })}><option value="">None</option>{(m.colours ?? []).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
            <Button size="sm" type="submit">Add variant</Button>
          </form>
        )}
      </section>
      {canDelete && <p style={{ marginTop: 16 }}><Button variant="danger" onClick={() => { if (confirm("Delete this design and all its variants?")) void run(async () => { await catalog.remove(s.team.id, id); r.replace("/app/products"); }); }}>Delete design</Button></p>}
    </>
  );
}
