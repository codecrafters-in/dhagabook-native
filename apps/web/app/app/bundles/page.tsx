"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { BundleInfo, ProductListItem } from "@dhagabook/shared";
import { ApiError, api, catalog, stock } from "../../lib/api";
import { Button, ErrorText, Field, Notice, Select } from "../../components/ui";
import { useSession } from "../session";

export default function Bundles() {
  const s = useSession();
  const [list, setList] = useState<BundleInfo[]>([]);
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [sizes, setSizes] = useState<{ id: string; name: string }[]>([]);
  const [colours, setColours] = useState<{ id: string; name: string }[]>([]);
  const [designs, setDesigns] = useState<ProductListItem[]>([]);
  const [f, setF] = useState({ name: "", productId: "", colourId: "" });
  const [qty, setQty] = useState<Record<string, string>>({});
  const [gid, setGid] = useState(""), [count, setCount] = useState("1");
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const create = s.can("stock", "create");
  useEffect(() => {
    void stock.bundles(s.team.id).then(setList);
    void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setGid(g[0]?.id ?? ""); });
    void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/sizes`, { auth: true }).then(setSizes);
    void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/colours`, { auth: true }).then(setColours);
    void catalog.list(s.team.id, {}).then((p) => setDesigns(p.items));
  }, [s.team.id]);
  const fail = (e: unknown) => setError(e instanceof ApiError ? e.message : "Something went wrong.");

  async function add(e: React.FormEvent) {
    e.preventDefault(); setError(undefined);
    const items = sizes.filter((z) => Number(qty[z.id]) > 0).map((z) => ({ sizeId: z.id, qty: Number(qty[z.id]) }));
    try { setList(await stock.createBundle(s.team.id, { name: f.name, productId: f.productId, colourId: f.colourId || null, items })); setF({ name: "", productId: "", colourId: "" }); setQty({}); } catch (x) { fail(x); }
  }
  async function move(b: BundleInfo, kind: "make" | "open") {
    setError(undefined); setDone(undefined);
    try { await stock.bundleMove(s.team.id, b.id, kind, { godownId: gid, count: Number(count) }); setList(await stock.bundles(s.team.id)); setDone(`${kind === "make" ? "Made" : "Opened"} ${count} × ${b.name}.`); } catch (x) { fail(x); }
  }
  const gname = (id: string) => godowns.find((g) => g.id === id)?.name ?? "";
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/stock">Stock</Link></p><h1>Bundles</h1></div></div>
      <ErrorText>{error}</ErrorText><Notice>{done}</Notice>
      {create && list.length > 0 && (
        <div className="card inline" style={{ marginBottom: 16 }}>
          <Select label="Godown" value={gid} onChange={(e) => setGid(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
          <Field label="Number of bundles" type="number" min={1} value={count} onChange={(e) => setCount(e.target.value)} />
        </div>
      )}
      <div className="card tbl-wrap" tabIndex={0}>
        <table className="tbl"><thead><tr><th>Bundle</th><th>Design</th><th>Pieces</th><th>On hand</th><th /></tr></thead><tbody>
          {list.map((b) => <tr key={b.id}><td>{b.name}</td><td>{b.designNo}</td><td>{b.items.map((i) => `${i.size}×${i.qty}`).join(", ")}</td><td>{b.onHand.map((o) => `${o.qty} in ${gname(o.godownId)}`).join(", ") || "0"}</td>
            <td>{create && <span className="inline"><Button size="sm" onClick={() => void move(b, "make")}>Make</Button><Button size="sm" variant="ghost" onClick={() => void move(b, "open")}>Open</Button></span>}</td></tr>)}
        </tbody></table>
        {list.length === 0 && <p className="muted">No bundles yet.</p>}
      </div>
      {create && (
        <form className="card" style={{ marginTop: 16 }} onSubmit={add}>
          <h2 style={{ marginTop: 0 }}>New bundle</h2>
          <div className="grid c2">
            <Field label="Bundle name" required maxLength={80} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
            <Select label="Design" required value={f.productId} onChange={(e) => setF({ ...f, productId: e.target.value })}><option value="">Choose…</option>{designs.map((d) => <option key={d.id} value={d.id}>{d.designNo} · {d.name}</option>)}</Select>
            <Select label="Colour" value={f.colourId} onChange={(e) => setF({ ...f, colourId: e.target.value })}><option value="">No colour</option>{colours.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </div>
          <p className="field" style={{ marginBottom: 6 }}>Pieces per size</p>
          <div className="inline">{sizes.map((z) => <label key={z.id} className="inline" style={{ gap: 4 }}>{z.name}<input aria-label={`Pieces of size ${z.name}`} type="number" min={0} value={qty[z.id] ?? ""} onChange={(e) => setQty({ ...qty, [z.id]: e.target.value })} style={{ width: 64 }} /></label>)}</div>
          <Button type="submit">Create bundle</Button>
        </form>
      )}
    </>
  );
}
