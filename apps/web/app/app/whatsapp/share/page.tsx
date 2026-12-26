"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useState } from "react";
import { designCaption, whatsappNumber, type ProductListItem } from "@dhagabook/shared";
import { catalog, imgSrc, whatsapp } from "../../../lib/api";
import { rs } from "../../../lib/catalog";
import { catalogPdf } from "../../../lib/pdf";
import { Btn, Card, Empty, PageHead, SkelBlock } from "../../../components/ds";
import { PartyPicker } from "../../../components/party-picker";
import { useSession } from "../../session";

const MAX = 10;
const toBase64 = (b: Blob) => new Promise<string>((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(",")[1] ?? ""); r.onerror = () => rej(new Error("Could not read the file")); r.readAsDataURL(b); });
type Price = "wholesale" | "mrp" | "none";

function Share() {
  const tid = useSession().team.id;
  const pre = useSearchParams().get("peer") ?? "";
  const [q, setQ] = useState("");
  const [items, setItems] = useState<ProductListItem[] | null>(null);
  const [pick, setPick] = useState<string[]>([]);
  const [peer, setPeer] = useState(pre);
  const [who, setWho] = useState(pre ? `+${pre}` : "");
  const [price, setPrice] = useState<Price>("wholesale");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { const h = setTimeout(() => { void catalog.list(tid, { q, limit: "40" }).then((r) => setItems(r.items.filter((x) => !x.archived)), () => setItems([])); }, q ? 250 : 0); return () => clearTimeout(h); }, [tid, q]);
  const chosen = useMemo(() => pick.map((id) => items?.find((x) => x.id === id)).filter((x): x is ProductListItem => !!x), [pick, items]);
  const priceOf = (p: ProductListItem) => (price === "wholesale" ? p.priceWholesale || p.mrp : price === "mrp" ? p.mrp || p.priceWholesale : null);
  const toggle = (id: string) => setPick((l) => l.includes(id) ? l.filter((x) => x !== id) : l.length >= MAX ? l : [...l, id]);
  const need = () => { if (!peer) { setMsg({ ok: false, text: "Choose the customer first (one with a phone number)." }); return false; } if (!chosen.length) { setMsg({ ok: false, text: "Pick at least one design." }); return false; } return true; };

  async function sendPhotos() {
    if (!need()) return; setBusy("photos"); setMsg(null);
    try {
      const r = await whatsapp.share(tid, peer, chosen.map((p, i) => ({ productId: p.id, caption: designCaption({ designNo: p.designNo, name: p.name, price: priceOf(p), unit: p.unitName, colours: p.colourCount, sizes: p.widthCount }, i === 0 ? note : "") })));
      setMsg(r.error ? { ok: false, text: `${r.sent} sent. ${r.error}` } : { ok: true, text: `${r.sent} design${r.sent === 1 ? "" : "s"} sent.` });
      if (!r.error) setPick([]);
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not send" }); } finally { setBusy(""); }
  }
  async function sendPdf() {
    if (!need()) return; setBusy("pdf"); setMsg(null);
    try {
      const blob = await catalogPdf(chosen.map((p) => { const v = priceOf(p); return { designNo: p.designNo, name: p.name, price: v ? rs(v) : "", imageUrl: (p.thumbUrl ?? p.imageUrl) ? imgSrc((p.thumbUrl ?? p.imageUrl)!) : null }; }), "Catalogue");
      const r = await whatsapp.reply(tid, peer, { text: note.trim() || "Our catalogue", file: { filename: "catalogue.pdf", mime: "application/pdf", base64: await toBase64(blob) } });
      setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: "Catalogue PDF sent." });
    } catch (e) { setMsg({ ok: false, text: e instanceof Error ? e.message : "Could not send" }); } finally { setBusy(""); }
  }

  return (
    <>
      <PageHead title="Send designs" sub="Send photos with price, or a catalogue PDF, to a customer" more={[{ label: "Chats", href: "/app/whatsapp/chats", keep: true }]} />
      <div className="wa-share">
        <Card title="1. Pick designs">
          <div className="wa-sbar"><input className="ch-search" type="search" placeholder="Search design number or name" aria-label="Search designs" value={q} onChange={(e) => setQ(e.target.value)} /><span className="hint" aria-live="polite">{pick.length} of {MAX} picked</span></div>
          {!items ? <SkelBlock lines={5} /> : items.length === 0 ? <Empty>No design found.</Empty> : (
            <ul className="wa-designs" aria-label="Designs">
              {items.map((p) => { const on = pick.includes(p.id); return (
                <li key={p.id}><button type="button" className={`wa-design${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggle(p.id)} disabled={!on && pick.length >= MAX}>
                  {p.thumbUrl ? <img src={imgSrc(p.thumbUrl)} alt="" loading="lazy" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : <span className="wa-noimg">No photo</span>}
                  <b>{p.designNo}</b><span>{p.name}</span><small>{p.priceWholesale || p.mrp ? rs(p.priceWholesale || p.mrp) : "No price"}</small>
                  {on && <span className="wa-tick" aria-hidden="true">{pick.indexOf(p.id) + 1}</span>}
                </button></li>); })}
            </ul>)}
        </Card>
        <Card title="2. Send">
          <PartyPicker label="Customer" kind="customer" value={who} hint={peer ? `Sending to +${peer}` : "Pick a customer who has a phone number"} onPick={(p) => { const n = whatsappNumber(p.phone); setPeer(n); setWho(p.name); if (!n) setMsg({ ok: false, text: `${p.name} has no phone number. Add one on the customer first.` }); else setMsg(null); }} />
          <fieldset className="fld wa-radios"><legend>Price shown</legend>
            {([["wholesale", "Sale price"], ["mrp", "Retail (MRP)"], ["none", "No price"]] as const).map(([v, l]) => <label key={v}><input type="radio" name="price" checked={price === v} onChange={() => setPrice(v)} />{l}</label>)}
          </fieldset>
          <label className="fld">Message on the first photo (optional)<textarea className="area" rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="New designs for you" /></label>
          {chosen.length > 0 && <p className="hint">Preview of the first photo caption:</p>}
          {chosen[0] && <div className="wa-prev" aria-label="Caption preview">{designCaption({ designNo: chosen[0].designNo, name: chosen[0].name, price: priceOf(chosen[0]), unit: chosen[0].unitName, colours: chosen[0].colourCount, sizes: chosen[0].widthCount }, note)}</div>}
          {msg && <p className={msg.ok ? "wa-ok" : "ch-err"} role="alert">{msg.text}{!msg.ok && peer && /24 hours/.test(msg.text) && <> <Link href={`/app/whatsapp/chats?peer=${peer}`} style={{ textDecoration: "underline" }}>Open chat</Link></>}</p>}
          <div className="wa-actions"><Btn busy={busy === "photos"} disabled={!!busy} onClick={sendPhotos}>Send {chosen.length || ""} photo{chosen.length === 1 ? "" : "s"}</Btn><Btn kind="secondary" busy={busy === "pdf"} disabled={!!busy} onClick={sendPdf}>Send catalogue PDF</Btn></div>
          <p className="hint">Photos and PDFs can be sent while the customer has written to you in the last 24 hours.</p>
        </Card>
      </div>
    </>
  );
}
export default function Page() { return <Suspense fallback={<SkelBlock lines={6} />}><Share /></Suspense>; }
