"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import type { AdminCompanies, AdminCompany, PlanChange } from "@dhagabook/shared";
import { Modal } from "../components/acct-ui";
import { Btn, Card, Chip, Input, Tbl } from "../components/ds";
import { ErrorText, Skeleton } from "../components/ui";
import { useSubmit } from "../components/use-form";
import { ApiError, platform, tokens } from "../lib/api";

const day = (d: string | null) => (d ? new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" }) : "-");
const STAGE = { ok: ["green", "Open"], ending: ["yellow", "Ending soon"], grace: ["yellow", "Extra days"], locked: ["red", "Locked"] } as const;
const PAGE = 50;

/** For the people who run Dhagabook (ADMIN_EMAILS): each company, until when it has paid, and adding a payment that came in. */
export default function Companies() {
  const r = useRouter();
  const [q, setQ] = useState(""), [page, setPage] = useState(1), [data, setData] = useState<AdminCompanies | null>(null), [err, setErr] = useState(""), [pick, setPick] = useState<AdminCompany | null>(null);
  const load = useCallback(async () => {
    try { setData(await platform.companies(q.trim(), page)); setErr(""); }
    catch (x) { if (x instanceof ApiError && x.status === 401) r.replace("/login"); else setErr(x instanceof ApiError && x.status === 404 ? "This page is only for the people who run Dhagabook." : "Could not load the companies. Try again."); }
  }, [q, page, r]);
  useEffect(() => { if (!tokens.get()) { r.replace("/login"); return; } const t = setTimeout(() => void load(), 250); return () => clearTimeout(t); }, [load, r]);
  const pages = data ? Math.max(1, Math.ceil(data.found / PAGE)) : 1;
  return (
    <main className="main" style={{ maxWidth: 1180, margin: "0 auto" }}>
      <p><Link href="/app">Back to my company</Link></p>
      <h1 style={{ margin: "4px 0" }}>Companies</h1>
      {data && <p className="sub" style={{ marginTop: 0 }}>{data.rules.paidFrom ? `Paid from ${day(data.rules.paidFrom)}. A new company gets ${data.rules.freeDays} free days, and ${data.rules.graceDays} extra days after the last one.` : "The app is free for everyone now: no date is set on the server."}</p>}
      <ErrorText>{err}</ErrorText>
      {err ? <Btn kind="secondary" onClick={() => void load()}>Try again</Btn> : !data ? <Skeleton h={220} /> : (
        <Card>
          <Input label="Search" placeholder="Company, owner, email or mobile" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <div style={{ height: 12 }} />
          <Tbl cards head={[{ label: "Company" }, { label: "Owner" }, { label: "People", right: true }, { label: "Started" }, { label: "Paid until" }, { label: "Last day" }, { label: "State" }, { label: "" }]} min={900}>
            {data.rows.map((x) => (
              <tr key={x.id}>
                <td><strong>{x.name}</strong></td><td>{x.owner.name}<div className="sub">{x.owner.email}{x.owner.phone && `, ${x.owner.phone}`}</div></td><td className="r">{x.people}</td><td>{day(x.createdOn)}</td>
                <td>{day(x.paidUntil)}{x.last?.note && <div className="sub">{x.last.note}</div>}</td><td>{day(x.plan.lastDay)}</td><td><Chip tone={STAGE[x.plan.stage][0]}>{STAGE[x.plan.stage][1]}</Chip></td>
                <td><Btn kind="secondary" className="sm" aria-label={`Change plan of ${x.name}`} onClick={() => setPick(x)}>Change</Btn></td>
              </tr>
            ))}
          </Tbl>
          {data.rows.length === 0 && <p>No company found.</p>}
          {pages > 1 && <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "flex-end", marginTop: 12 }}><Btn kind="secondary" disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</Btn><span>Page {page} of {pages}</span><Btn kind="secondary" disabled={page >= pages} onClick={() => setPage(page + 1)}>Next</Btn></div>}
        </Card>
      )}
      {pick && <Change c={pick} onClose={() => setPick(null)} onSaved={() => { setPick(null); void load(); }} />}
    </main>
  );
}

function Change({ c, onClose, onSaved }: { c: AdminCompany; onClose: () => void; onSaved: () => void }) {
  const [kind, setKind] = useState<"1" | "12" | "date" | "none">("1"), [until, setUntil] = useState(c.paidUntil ?? ""), [note, setNote] = useState("");
  const save = useSubmit(async () => {
    const body: PlanChange = kind === "date" ? { until, note: note.trim() } : kind === "none" ? { until: null, note: note.trim() } : { months: Number(kind), note: note.trim() };
    await platform.change(c.id, body); onSaved();
  });
  const opt = (k: typeof kind, label: string) => <Btn key={k} kind={kind === k ? "primary" : "secondary"} aria-pressed={kind === k} onClick={() => setKind(k)}>{label}</Btn>;
  return (
    <Modal title={c.name} onClose={onClose} footer={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={save.busy} disabled={kind === "date" && !until} onClick={() => void save.submit()}>Save</Btn></>}>
      <p className="sub" style={{ marginTop: 0 }}>Paid until {day(c.paidUntil)}. Months are added after the last day they already have.</p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>{opt("1", "Add 1 month")}{opt("12", "Add 1 year")}{opt("date", "Choose a date")}{c.paidUntil && opt("none", "Remove paid date")}</div>
      {kind === "date" && <Input label="Paid until" type="date" value={until} onChange={(e) => setUntil(e.target.value)} />}
      <Input label="Note" placeholder="Optional, for example the UPI reference" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} />
      <ErrorText>{save.error}</ErrorText>
    </Modal>
  );
}
