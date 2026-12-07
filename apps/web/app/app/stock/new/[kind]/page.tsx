"use client";
import Link from "next/link";
import { notFound, useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ApiError, stock, api } from "../../../../lib/api";
import { VariantPicker, type PickedVariant } from "../../../../components/variant-picker";
import { Button, ErrorText, Select } from "../../../../components/ui";
import { useSession } from "../../../session";

const KINDS = { adjust: "Adjust stock", transfer: "Transfer stock", count: "Stock count" } as const;
type Kind = keyof typeof KINDS;
interface Line extends PickedVariant { qty: string }

export default function NewStockDoc() {
  const { kind } = useParams<{ kind: string }>();
  if (!(kind in KINDS)) notFound();
  return <Form kind={kind as Kind} />;
}

function Form({ kind }: { kind: Kind }) {
  const s = useSession();
  const r = useRouter();
  const [godowns, setGodowns] = useState<{ id: string; name: string }[]>([]);
  const [from, setFrom] = useState(""), [to, setTo] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string>(), [busy, setBusy] = useState(false);
  useEffect(() => { void api<{ id: string; name: string }[]>(`/teams/${s.team.id}/masters/godowns`, { auth: true }).then((g) => { setGodowns(g); setFrom(g[0]?.id ?? ""); setTo(g[1]?.id ?? ""); }); }, [s.team.id]);

  const add = (v: PickedVariant) => setLines((l) => (l.some((x) => x.id === v.id) ? l : [...l, { ...v, qty: kind === "adjust" ? "" : "1" }]));
  const unit = kind === "count" ? "Counted" : kind === "adjust" ? "Change (+ or −)" : "Quantity";

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError(undefined);
    try {
      const body = kind === "transfer"
        ? { fromGodownId: from, toGodownId: to, note, lines: lines.map((l) => ({ variantId: l.id, qty: Number(l.qty) })) }
        : { godownId: from, note, lines: lines.map((l) => (kind === "count" ? { variantId: l.id, counted: Number(l.qty) } : { variantId: l.id, qty: Number(l.qty) })) };
      await stock.post(s.team.id, kind, body);
      r.push("/app/stock/history");
    } catch (x) { setError(x instanceof ApiError ? x.message : "Could not save."); } finally { setBusy(false); }
  }
  return (
    <>
      <div className="page-h"><div><p className="muted" style={{ margin: 0 }}><Link href="/app/stock">Stock</Link></p><h1>{KINDS[kind]}</h1></div></div>
      <form className="card" onSubmit={submit}>
        <div className="grid c2">
          <Select label={kind === "transfer" ? "From" : "Godown"} value={from} onChange={(e) => setFrom(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>
          {kind === "transfer" && <Select label="To" value={to} onChange={(e) => setTo(e.target.value)}>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Select>}
        </div>
        <VariantPicker onPick={add} />
        {lines.length > 0 && (
          <div className="tbl-wrap" tabIndex={0} style={{ margin: "12px 0" }}><table className="tbl"><thead><tr><th>Item</th><th className="num">{unit}</th><th /></tr></thead><tbody>
            {lines.map((l) => <tr key={l.id}><td>{l.label}</td><td className="num"><input aria-label={`${unit} for ${l.sku}`} type="number" inputMode="numeric" step={1} required value={l.qty} onChange={(e) => setLines(lines.map((x) => (x.id === l.id ? { ...x, qty: e.target.value } : x)))} style={{ width: 90, minHeight: 36, textAlign: "end" }} /></td><td><Button type="button" variant="ghost" size="sm" onClick={() => setLines(lines.filter((x) => x.id !== l.id))}>Remove</Button></td></tr>)}
          </tbody></table></div>
        )}
        <label className="field">Note<input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} style={{ minHeight: 44, width: "100%", padding: "0 12px", font: "inherit", border: "1px solid var(--color-border)", borderRadius: 10 }} /></label>
        <ErrorText>{error}</ErrorText>
        <Button busy={busy} type="submit" disabled={!lines.length || !from || (kind === "transfer" && (!to || to === from))}>{kind === "count" ? "Post count" : "Save"}</Button>
      </form>
    </>
  );
}
