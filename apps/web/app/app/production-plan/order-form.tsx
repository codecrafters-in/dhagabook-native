"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { PlanRow } from "@dhagabook/shared";
import { Btn, Input, Sel } from "../../components/ds";
import { production } from "../../lib/ext-api";
import { useSession } from "../session";
import { Err, Modal, VariantPick, errMsg, useGodowns, useLoad } from "../_ext/ui";

/** Start a production order, or change one that has not started. Pick what you make and how many; the materials come from its bill of materials. */
export function OrderForm({ row, seed, onClose, onSaved }: { row?: PlanRow; seed?: { variantId?: string; item?: string; bomId?: string; qty?: number }; onClose: () => void; onSaved: (id: string) => void }) {
  const s = useSession(), router = useRouter();
  const boms = useLoad(() => production.boms(s.team.id), [s.team.id]), godowns = useGodowns(s.team.id);
  const [out, setOut] = useState({ id: row?.outputVariantId ?? seed?.variantId ?? "", label: row?.item ?? seed?.item ?? "" });
  const [bomId, setBomId] = useState(row?.bomId ?? seed?.bomId ?? ""), [qty, setQty] = useState(String(row?.qty ?? seed?.qty ?? "")), [due, setDue] = useState(row?.dueDate ?? ""), [godown, setGodown] = useState(row?.godownId ?? ""), [note, setNote] = useState(row?.note ?? "");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const active = (boms.data ?? []).filter((b) => b.active || b.id === bomId);
  const forVariant = active.filter((b) => !!out.id && b.outputVariantId === out.id), mine = forVariant.filter((b) => b.makeBy !== "jobwork"), byJob = forVariant.filter((b) => b.makeBy === "jobwork");
  const chosen = active.find((b) => b.id === bomId);
  const noBom = !!out.id && !!boms.data && forVariant.length === 0 && !bomId, jobOnly = !!out.id && mine.length === 0 && byJob.length > 0 && !bomId;
  // A product that has exactly one bill of materials uses it by itself (also when the form opens for a product from the bill's page).
  useEffect(() => { if (out.id && !bomId && mine.length === 1) { setBomId(mine[0]!.id); setQty((q) => q || String(mine[0]!.outputQty)); } }, [out.id, bomId, mine.length]);
  const pick = (id: string, label: string) => {
    setOut({ id, label });
    const m = active.filter((b) => !!id && b.outputVariantId === id);
    if (m.length === 1) { setBomId(m[0]!.id); setQty((q) => q || String(m[0]!.outputQty)); } else if (!m.some((b) => b.id === bomId)) setBomId("");
  };
  const useBom = (id: string) => {
    setBomId(id);
    const b = active.find((x) => x.id === id);
    if (b?.outputVariantId && !out.id) setOut({ id: b.outputVariantId, label: b.name });
    if (b) setQty((q) => q || String(b.outputQty));
  };
  const save = async () => {
    const item = out.label || chosen?.name || "";
    if (!out.id) return setErr("Choose the product from your stock, so its stock goes up when the order is done.");
    if (!bomId) return setErr("This product has no bill of materials yet. Make it first, so the materials are counted.");
    if (!(Number(qty) > 0)) return setErr("Enter how many to make.");
    setBusy(true); setErr(undefined);
    const b = { item, bomId: bomId || null, qty: Number(qty), dueDate: due || null, note, godownId: godown || null, outputVariantId: out.id || null };
    try { const id = row ? (await production.setPlan(s.team.id, row.id, b), row.id) : (await production.addPlan(s.team.id, b) as { id: string }).id; onSaved(id); } catch (e) { setErr(errMsg(e)); setBusy(false); }
  };
  return (
    <Modal title={row ? `Change ${row.number}` : "New production"} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} disabled={noBom || jobOnly} onClick={() => void save()}>{row ? "Save" : "Create"}</Btn></>}>
      <div className="stack" style={{ gap: 12 }}>
        <VariantPick tid={s.team.id} label="Product to make (from your stock)" value={out.id} current={out.label} required onChange={pick} />
        {mine.length > 1 && <Sel label="Which bill of materials?" value={bomId} onChange={(e) => useBom(e.target.value)}><option value="">Choose</option>{mine.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Sel>}
        {mine.length === 1 && chosen && <p className="sub" style={{ margin: 0 }}>Materials from <b>{chosen.name}</b> (makes {chosen.outputQty} {chosen.unit}).</p>}
        {jobOnly && <p className="warnbox" role="note" style={{ margin: 0 }}><b>{out.label}</b> is made by an outside party, so send it for job work instead.</p>}
        {noBom && (
          <div className="warnbox" role="note" style={{ display: "grid", gap: 8 }}>
            <span><b>{out.label}</b> has no bill of materials yet. Say what goes into it first, then come back to make the order.</span>
            <span><Btn onClick={() => router.push(`/app/bom?new=${out.id}&label=${encodeURIComponent(out.label)}&back=1`)}>Make its bill of materials</Btn></span>
          </div>
        )}
        <div className="fgrid">
          <Input label={`How many${chosen ? ` (${chosen.unit})` : ""}`} type="number" min={0} step="0.01" value={qty} onChange={(e) => setQty(e.target.value)} />
          <Input label="Needed by (optional)" type="date" value={due} onChange={(e) => setDue(e.target.value)} />
          {godowns.length > 1 && <Sel label="Make in godown" value={godown} onChange={(e) => setGodown(e.target.value)}><option value="">Usual godown</option>{godowns.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</Sel>}
          <Input label="Note (optional)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </div>
        <Err>{err}</Err>
      </div>
    </Modal>
  );
}
