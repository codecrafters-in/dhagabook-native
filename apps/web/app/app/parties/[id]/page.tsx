"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { GST_STATES, whatsappLink, type ItemBought, type LedgerRow, type PartyDetail, type PaymentItem } from "@dhagabook/shared";
import { ApiError, parties, payments } from "../../../lib/api";
import { Area, Btn, Card, Empty, Ico, Kpi, LinkBtn, PageHead, Seg, TabsBar, Tbl } from "../../../components/ds";
import { useSession } from "../../session";
import { longDate, maskGstin, rupee } from "../_c/fmt";
import { todayIso } from "../../../lib/dates";

const TABS = [{ id: "ledger", label: "Ledger" }, { id: "invoices", label: "Invoices" }, { id: "payments", label: "Payments" }, { id: "items", label: "Items bought" }, { id: "notes", label: "Notes" }];
const KIND = { customer: "Customer", vendor: "Vendor", agent: "Agent", transporter: "Transporter" } as const;
const entry = (r: LedgerRow) => (r.kind === "opening" ? (r.ref === "Opening" ? "Opening balance" : `Opening balance ${r.ref}`) : r.kind === "receipt" ? `Receipt ${r.ref}` : r.kind === "payment" ? `Payment ${r.ref}` : r.kind === "credit_note" ? `Credit note ${r.ref}` : r.ref);

export default function PartyPage() {
  const { id } = useParams<{ id: string }>();
  const s = useSession(), r = useRouter();
  const [p, setP] = useState<PartyDetail | null>(null), [error, setError] = useState<string>();
  const [tab, setTab] = useState("ledger"), [book, setBook] = useState<"gst" | "ch">("gst");
  const [led, setLed] = useState<{ rows: LedgerRow[]; closing: number } | null>(null), [pays, setPays] = useState<PaymentItem[] | null>(null), [items, setItems] = useState<ItemBought[] | null>(null);
  const [notes, setNotes] = useState(""), [msg, setMsg] = useState<string>();
  const load = useCallback(() => parties.get(s.team.id, id).then((x) => { setP(x); setNotes(x.notes); }, (e) => setError(e instanceof ApiError ? e.message : "Could not load.")), [s.team.id, id]);
  useEffect(() => { void load(); }, [load]);
  const canPay = s.can("payments", "view");
  const loadLedger = useCallback(() => { if (canPay) payments.ledger(s.team.id, id, book).then(setLed, () => setLed({ rows: [], closing: 0 })); }, [s.team.id, id, book, canPay]);
  useEffect(() => { loadLedger(); }, [loadLedger]);
  useEffect(() => { if (tab === "payments" && canPay) payments.list(s.team.id, { partyId: id }).then((x) => setPays(x.items), () => setPays([])); if (tab === "items") parties.itemsBought(s.team.id, id).then(setItems, () => setItems([])); }, [tab, s.team.id, id, canPay]);
  if (!p) return <Card><p className="err" role="alert">{error}</p><div className="skel" style={{ height: 120 }} aria-busy="true" /></Card>;
  const vendor = p.kinds.includes("vendor") && !p.kinds.includes("customer");
  const owes = vendor ? p.owe : p.owes;
  const kind = KIND[p.kinds[0]!];
  const place = [p.city, stateNameOf(p.stateCode)].filter(Boolean).join(", ");
  const edit = s.can("parties", "edit");
  const left = p.creditLimit > 0 ? Math.max(0, p.creditLimit - p.owes) : null;
  const statement = `${p.name}: balance ${rupee(owes)} as on ${longDate(todayIso())}.`;
  const invoices = (led?.rows ?? []).filter((x) => x.kind === "invoice" || x.kind === "bill" || x.kind === "credit_note" || x.kind === "debit_note");
  const wa = whatsappLink(p.phone, statement);
  async function del() {
    if (!confirm(`Delete ${p!.name}?`)) return;
    try { await parties.remove(s.team.id, id); r.push("/app/customers"); return; } catch (x) {
      // A party with documents or balances cannot be deleted. Offer the safe option instead of just failing.
      if (x instanceof ApiError && x.status === 409) {
        if (!confirm(`${p!.name} has balances or documents, so it cannot be deleted.\n\nArchive it instead? It leaves your lists but stays in your books.`)) return;
        try { await parties.update(s.team.id, id, { archived: true }); r.push("/app/customers"); } catch (y) { setError(y instanceof ApiError ? y.message : "Could not archive."); }
        return;
      }
      setError(x instanceof ApiError ? x.message : "Could not delete.");
    }
  }
  return (
    <>
      <PageHead title={p.name} sub={`${p.kinds.map((k) => KIND[k]).join(" and ")} · ${p.gstin ? "Business, with GSTIN" : "Retail"}${place ? ` · ${place}` : ""}`} crumbs={[{ href: vendor ? "/app/vendors" : "/app/customers", label: vendor ? "Vendors" : kind === "Agent" ? "Agents" : kind === "Transporter" ? "Transporters" : "Customers" }, { label: p.name }]}>
        <a className="btn secondary" href={wa} target="_blank" rel="noreferrer"><Ico n="chat" size={18} />Send statement</a>
        {s.can("payments", "create") && <LinkBtn kind="secondary" icon="wallet" href={`/app/payments/new?partyId=${id}`}>{vendor ? "Make payment" : "Receive payment"}</LinkBtn>}
        {s.can("sales", "create") && <LinkBtn icon="plus" href={`/app/invoices/new?partyId=${id}`}>New invoice</LinkBtn>}
      </PageHead>
      {error && <p className="err" role="alert">{error}</p>}
      <div className="kpis">
        <Kpi tone="blue" label={vendor ? "You owe" : "Owes you"} value={rupee(owes)} note={p.openings.length ? "Includes opening balance" : "Open bills"} testId="owes" />
        <Kpi tone="green" label="Credit left" value={left === null ? "No limit" : rupee(left)} note={p.creditLimit ? `Limit is ${rupee(p.creditLimit)}` : "No credit limit set"} />
        <Kpi tone="purple" label="Last payment" value={p.lastPayment ? rupee(p.lastPayment.amount) : "–"} note={p.lastPayment ? `${vendor ? "Paid" : "Received"} on ${longDate(p.lastPayment.date)}` : "No payments yet"} />
      </div>
      <div className="pr-split2">
        <Card title="Details" action={edit && <Link className="btn text sm" href={`/app/parties/${id}/edit`}><Ico n="edit" size={16} />Edit</Link>}>
          <dl className="pr-dl">
            {[["Contact person", p.contactPerson], ["Phone", p.phone], ["Email", p.email], ["GSTIN", p.gstin ? maskGstin(p.gstin) : ""], ["PAN", p.pan], ["Address", [p.address, p.city, p.pincode].filter(Boolean).join(", ")], ["Payment terms", p.creditDays ? `Net ${p.creditDays} days` : "Immediate"], ["Price list", p.pricelistName],
              ["Agent", p.agentName ? p.agentName : "Direct"], ["Bank", [p.bankAccountName, p.bankAccountNo, p.bankIfsc].filter(Boolean).join(" · ")], ...p.extra.map((x) => [x.label, x.value])].filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}
          </dl>
          {(edit || s.can("parties", "delete")) && <div className="flex">{edit && <Btn kind="secondary" className="sm" onClick={async () => setP(await parties.update(s.team.id, id, { archived: !p.archived }))}>{p.archived ? "Unarchive" : "Archive"}</Btn>}{s.can("parties", "delete") && <Btn kind="danger" className="sm" onClick={del}>Delete</Btn>}</div>}
        </Card>
        <Card>
          <TabsBar items={TABS} value={tab} onChange={setTab} />
          {tab === "ledger" && (!canPay ? <Empty>You do not have access to the ledger.</Empty> : (
            <>
              {s.team.ch && <Seg label="Book" items={[{ id: "gst", label: "GST" }, { id: "ch", label: "CH" }]} value={book} onChange={setBook} />}
              {!led ? <div className="skel" style={{ height: 120 }} aria-busy="true" /> : led.rows.length === 0 ? <Empty>No entries yet.</Empty> : (
                <Tbl min={520} head={[{ label: "Date" }, { label: "Entry" }, { label: "Billed", right: true }, { label: "Received", right: true }, { label: "Balance", right: true }]}>
                  {led.rows.map((x, i) => <tr key={i}><td className="b">{longDate(x.date)}</td><td>{entry(x)}</td><td className="r">{x.debit ? rupee(x.debit) : ""}</td><td className="r">{x.credit ? rupee(x.credit) : ""}</td><td className="r" data-testid={i === led.rows.length - 1 ? "closing" : undefined}>{rupee(x.balance)}</td></tr>)}
                </Tbl>
              )}
              {s.can("payments", "create") && <div><Btn kind="secondary" className="sm" onClick={async () => { try { const a = await payments.applyAdvance(s.team.id, id, book); setMsg(a.applied ? `${rupee(a.applied)} of advance applied.` : "No advance to apply."); loadLedger(); void load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Failed"); } }}>Apply advance</Btn></div>}
              {msg && <p className="ok" role="status">{msg}</p>}
            </>
          ))}
          {tab === "invoices" && (invoices.length === 0 ? <Empty>No invoices yet.</Empty> : <Tbl min={420} head={[{ label: "Date" }, { label: "Number" }, { label: "Amount", right: true }]}>{invoices.map((x, i) => <tr key={i}><td>{longDate(x.date)}</td><td>{x.ref}</td><td className="r">{rupee(x.debit || x.credit)}</td></tr>)}</Tbl>)}
          {tab === "payments" && (!pays ? <div className="skel" style={{ height: 80 }} aria-busy="true" /> : pays.length === 0 ? <Empty>No payments yet.</Empty> : <Tbl min={420} head={[{ label: "Date" }, { label: "Number" }, { label: "Amount", right: true }]}>{pays.map((x) => <tr key={x.id}><td>{longDate(x.date)}</td><td>{x.number}</td><td className="r">{rupee(x.amount)}</td></tr>)}</Tbl>)}
          {tab === "items" && (!items ? <div className="skel" style={{ height: 80 }} aria-busy="true" /> : items.length === 0 ? <Empty>Nothing bought yet.</Empty> : <Tbl min={480} head={[{ label: "Design and colour" }, { label: "Qty", right: true }, { label: "Amount", right: true }, { label: "Last" }]}>{items.map((x) => <tr key={x.label}><td>{x.label}</td><td className="r">{x.qty}</td><td className="r">{rupee(x.amount)}</td><td>{longDate(x.last)}</td></tr>)}</Tbl>)}
          {tab === "notes" && <><Area label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} readOnly={!edit} />{edit && <div><Btn disabled={notes === p.notes} onClick={async () => setP(await parties.update(s.team.id, id, { notes }))}>Save notes</Btn></div>}</>}
        </Card>
      </div>
    </>
  );
}
const stateNameOf = (c: string | null) => (c ? GST_STATES[c] ?? "" : "");
