"use client";
import { useCallback, useEffect, useState } from "react";
import { ApiError, catalog } from "../../lib/api";
import { Button, ErrorText } from "../../components/ui";
import { useSession } from "../session";

type PL = { id: string; name: string; priceCode: string; itemCount: number };
type Item = { productId: string; designNo: string; name: string; price: number };

export default function Pricelists() {
  const s = useSession();
  const [lists, setLists] = useState<PL[] | null>(null);
  const [open, setOpen] = useState<string>();
  const [items, setItems] = useState<Item[]>([]);
  const [nl, setNl] = useState({ name: "", priceCode: "" });
  const [add, setAdd] = useState({ design: "", price: "" });
  const [error, setError] = useState<string>();
  const canEdit = s.can("products", "edit");
  const load = useCallback(async () => setLists(await catalog.pricelists(s.team.id)), [s.team.id]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (open) void catalog.pricelistItems(s.team.id, open).then(setItems); }, [open, s.team.id]);
  const run = async (fn: () => Promise<unknown>) => { setError(undefined); try { await fn(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server."); } };

  return (
    <>
      <div className="page-h"><h1>Price lists</h1></div>
      <ErrorText>{error}</ErrorText>
      <div className="grid c2" style={{ alignItems: "start" }}>
        <section className="card" aria-labelledby="pl">
          <h2 id="pl" style={{ fontSize: 17, marginBottom: 8 }}>Lists</h2>
          <ul className="list">{(lists ?? []).map((l) => <li key={l.id} className="row"><button className="btn ghost sm" onClick={() => setOpen(l.id)} aria-pressed={open === l.id}>{l.name}</button><span className="muted">{l.priceCode && `code ${l.priceCode} · `}{l.itemCount} items</span></li>)}</ul>
          {s.can("products", "create") && (
            <form className="inline" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void run(async () => { await catalog.createPricelist(s.team.id, nl); setNl({ name: "", priceCode: "" }); await load(); }); }}>
              <input aria-label="List name" placeholder="Name" required value={nl.name} onChange={(e) => setNl({ ...nl, name: e.target.value })} />
              <input aria-label="Label price code" placeholder="Label code" maxLength={20} style={{ width: 110 }} value={nl.priceCode} onChange={(e) => setNl({ ...nl, priceCode: e.target.value })} />
              <Button size="sm" type="submit">Add list</Button>
            </form>
          )}
        </section>
        {open && (
          <section className="card" aria-labelledby="pi">
            <h2 id="pi" style={{ fontSize: 17, marginBottom: 8 }}>Prices</h2>
            <div className="tbl-wrap" tabIndex={0}><table className="tbl"><thead><tr><th>Design</th><th>Name</th><th>Price</th></tr></thead><tbody>{items.map((i) => <tr key={i.productId}><td>{i.designNo}</td><td>{i.name}</td><td>₹{i.price}</td></tr>)}</tbody></table></div>
            {canEdit && (
              <form className="inline" style={{ marginTop: 12 }} onSubmit={(e) => { e.preventDefault(); void run(async () => {
                const found = (await catalog.list(s.team.id, { q: add.design })).items.find((p) => p.designNo.toLowerCase() === add.design.trim().toLowerCase());
                if (!found) throw new ApiError(404, `No design "${add.design}"`);
                await catalog.setPricelistItems(s.team.id, open, [{ productId: found.id, price: Number(add.price) }]);
                setItems(await catalog.pricelistItems(s.team.id, open)); setAdd({ design: "", price: "" }); await load();
              }); }}>
                <input aria-label="Design number" placeholder="Design no" required value={add.design} onChange={(e) => setAdd({ ...add, design: e.target.value })} />
                <input aria-label="Price" type="number" min={0} step="0.01" required placeholder="Price" style={{ width: 100 }} value={add.price} onChange={(e) => setAdd({ ...add, price: e.target.value })} />
                <Button size="sm" type="submit">Set price</Button>
              </form>
            )}
          </section>
        )}
      </div>
    </>
  );
}
