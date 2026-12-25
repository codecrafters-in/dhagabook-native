"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { PartyPlace } from "@dhagabook/shared";
import { ApiError, api } from "../lib/api";
import { Btn, Empty, Input, Sel } from "./ds";
import { useSession } from "../app/session";

const blank = { kind: "address", label: "", contactName: "", phone: "", address: "", city: "", pincode: "" };

/** Extra delivery addresses and contact people of one party. */
export function PartyPlaces({ partyId, canEdit }: { partyId: string; canEdit: boolean }) {
  const s = useSession(), base = `/teams/${s.team.id}/parties/${partyId}/places`;
  const [rows, setRows] = useState<PartyPlace[] | null>(null), [f, setF] = useState(blank), [err, setErr] = useState<string>(), [open, setOpen] = useState(false);
  useEffect(() => { void api<PartyPlace[]>(base, { auth: true }).then(setRows, () => setRows([])); }, [base]);
  const add = async () => { setErr(undefined); try { setRows(await api<PartyPlace[]>(base, { body: f, auth: true })); setF(blank); setOpen(false); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); } };
  const del = async (id: string) => { try { setRows(await api<PartyPlace[]>(`${base}/${id}`, { method: "DELETE", auth: true })); } catch (e) { setErr(e instanceof ApiError ? e.message : "Could not remove."); } };
  if (!rows) return <div className="skel" style={{ height: 60 }} aria-busy="true" />;
  const isAddr = f.kind === "address";
  return (
    <>
      {rows.length === 0 ? <Empty>No extra addresses or contacts yet.</Empty> : <div className="sl-rows">{rows.map((p) => (
        <div className="tr" key={p.id} style={{ alignItems: "flex-start" }}>
          <span><strong>{p.label || (p.kind === "address" ? "Another address" : "Contact")}</strong><small className="muted" style={{ display: "block" }}>{[p.kind === "address" ? [p.address, p.city, p.pincode].filter(Boolean).join(", ") : "", p.contactName, p.phone].filter(Boolean).join(" · ")}</small></span>
          {canEdit && <Btn kind="secondary" className="sm" onClick={() => void del(p.id)}>Remove</Btn>}
        </div>))}</div>}
      {err && <p className="err" role="alert">{err}</p>}
      {canEdit && !open && <div style={{ marginTop: 10 }}><Btn kind="secondary" onClick={() => setOpen(true)}>Add address or contact</Btn>{rows.length > 0 && <Link className="btn text" href={`/app/parties/${partyId}/edit`}>Change these</Link>}</div>}
      {canEdit && open && (
        <div className="fgrid" style={{ marginTop: 10 }}>
          <Sel label="Type" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="address">Address (shop, godown, office)</option><option value="contact">Contact person</option></Sel>
          <Input label="Name for this (shop 2, accounts)" value={f.label} maxLength={60} onChange={(e) => setF({ ...f, label: e.target.value })} />
          {isAddr ? <>
            <Input label="Address" value={f.address} maxLength={300} onChange={(e) => setF({ ...f, address: e.target.value })} /><Input label="City" value={f.city} maxLength={80} onChange={(e) => setF({ ...f, city: e.target.value })} /><Input label="Pincode" inputMode="numeric" value={f.pincode} maxLength={10} onChange={(e) => setF({ ...f, pincode: e.target.value })} />
          </> : <>
            <Input label="Person" value={f.contactName} maxLength={80} onChange={(e) => setF({ ...f, contactName: e.target.value })} /><Input label="Phone" type="tel" value={f.phone} maxLength={30} onChange={(e) => setF({ ...f, phone: e.target.value })} />
          </>}
          <div><Btn onClick={() => void add()}>Save</Btn> <Btn kind="secondary" onClick={() => setOpen(false)}>Cancel</Btn></div>
        </div>)}
    </>
  );
}
