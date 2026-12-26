"use client";
import { ArchiveFold } from "../../components/archive-list";
import { toArchive } from "../../lib/archive-words";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { CategoryRow, MasterItem, OptionGroup } from "@dhagabook/shared";
import { ApiError, catalog, settings } from "../../lib/api";
import { Btn, Card, Empty, Ico, Input, PageHead, Sel, Swatch, SkelBlock } from "../../components/ds";
import { RowMenu } from "../_ext/ui";
import { Modal } from "../../components/catalog-ui";
import { ErrorText, Notice } from "../../components/ui";
import { useSession } from "../session";

type Chip = { id: string; name: string; hex?: string | null };
type Block = { key: string; title: string; hint: string; items: Chip[]; add: (name: string, hex?: string) => Promise<void>; remove: (id: string) => Promise<void>; colour?: boolean };

export default function Categories() {
  const s = useSession();
  const tid = s.team.id;
  const [defFor, setDefFor] = useState<CategoryRow | null>(null);
  const [cats, setCats] = useState<CategoryRow[] | null>(null), [colours, setColours] = useState<MasterItem[]>([]), [sizes, setSizes] = useState<MasterItem[]>([]), [groups, setGroups] = useState<OptionGroup[]>([]);
  const [taxes, setTaxes] = useState<MasterItem[]>([]), [total, setTotal] = useState<number | null>(null);
  const [modal, setModal] = useState<"category" | "option" | null>(null);
  const [error, setError] = useState<string>(), [done, setDone] = useState<string>();
  const canCreate = s.can("products", "create"), canEdit = s.can("products", "edit");

  const load = useCallback(async () => {
    try {
      const [c, co, sz, g, t] = await Promise.all([catalog.categories(tid), settings.masters(tid, "colours"), settings.masters(tid, "sizes"), catalog.optionGroups(tid), settings.masters(tid, "taxes").catch(() => [])]);
      void catalog.list(tid, { limit: "1" }).then((p) => setTotal(p.total), () => undefined);
      setCats(c); setColours(co); setSizes(sz); setGroups(g); setTaxes(t);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not load categories."); }
  }, [tid]);
  useEffect(() => { void load(); }, [load]);

  const guard = async (fn: () => Promise<unknown>) => { setError(undefined); setDone(undefined); try { await fn(); await load(); } catch (e) { setError(e instanceof ApiError ? e.message : "Could not reach the server."); } };
  const blocks: Block[] = [
    { key: "colours", title: "Color", hint: "Used by almost every product", colour: true, items: colours.map((c) => ({ id: c.id, name: c.name, hex: c.hex as string | null })),
      add: async (name, hex) => void (await settings.addMaster(tid, "colours", { name, hex: hex ?? null })), remove: async (id) => settings.deleteMaster(tid, "colours", id) },
    { key: "sizes", title: "Width", hint: "Fabric width", items: sizes, add: async (name) => void (await settings.addMaster(tid, "sizes", { name })), remove: async (id) => settings.deleteMaster(tid, "sizes", id) },
    ...groups.map<Block>((g) => ({ key: g.id, title: g.name, hint: g.hint, items: g.values, add: async (name) => void (await catalog.addOptionValue(tid, g.id, name)), remove: async (id) => void (await catalog.removeOptionValue(tid, id)) })),
  ];

  const tree = (cats ?? []).filter((c) => !c.parentId);
  const kids = (id: string) => (cats ?? []).filter((c) => c.parentId === id);
  const totalProducts = tree.reduce((n, c) => n + c.products, 0);
  const row = (c: CategoryRow, depth: number): React.ReactNode => (
    <div key={c.id} style={{ display: "contents" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
        <Link className="crow" href={`/app/products?category=${c.id}`} style={{ paddingInlineStart: 12 + depth * 20, flex: 1, minWidth: 0 }}><span>{c.name}</span><span className="muted">{c.products}</span></Link>
        {canEdit && <RowMenu items={[
          { label: "Rename", onClick: () => { const n = window.prompt("New name for this category", c.name)?.trim(); if (n && n !== c.name) void guard(() => catalog.updateCategory(tid, c.id, { name: n })); } },
          { label: "GST and HSN", onClick: () => setDefFor(c) },
          { label: "Delete", danger: true, onClick: () => {
            if (c.products > 0 || kids(c.id).length > 0) { setDone(undefined); setError(kids(c.id).length > 0 ? `${c.name} has categories inside it. Delete those first.` : `${c.name} has ${c.products} product${c.products === 1 ? "" : "s"}. Move them to another category first.`); window.scrollTo({ top: 0 }); return; }
            if (window.confirm(`Delete the category ${c.name}? ${toArchive()}`)) void guard(() => catalog.updateCategory(tid, c.id, { archived: true })); } }]} />}
      </div>
      {kids(c.id).map((k) => row(k, depth + 1))}
    </div>
  );

  return (
    <>
      <PageHead title="Categories and options" sub="Group products and decide which choices a product can have" primary={{ label: "New category", onClick: () => setModal("category"), hidden: !canCreate }}
        more={[{ label: "New option", icon: "plus", onClick: () => setModal("option"), keep: true, hidden: !canCreate }]} />
      <ErrorText>{error}</ErrorText><Notice>{done}</Notice>
      <div className="cat-grid">
        <Card title="Categories">
          {cats === null ? <SkelBlock /> : (
            <div className="clist">
              <Link className="crow on" href="/app/products"><span>All products</span><span>{total ?? totalProducts}</span></Link>
              {total !== null && total > totalProducts && <div className="crow" style={{ paddingInlineStart: 12 }}><span>Without a category</span><span className="muted">{total - totalProducts}</span></div>}
              {tree.map((c) => row(c, 1))}
              {tree.length === 0 && <Empty>No categories yet.</Empty>}
            </div>
          )}
        </Card>
        <div className="cat-col">{blocks.map((b) => <OptionBlock key={b.key} b={b} canEdit={canEdit} canCreate={canCreate} guard={guard} />)}</div>
      </div>
      <ArchiveFold kinds="category,colour,size,option,option_value" reload={load} />
      {defFor && <CategoryDefaults cat={defFor} taxes={taxes} tid={tid} onClose={() => setDefFor(null)} onDone={async () => { setDefFor(null); await load(); setDone("Saved."); }} />}
      {modal === "category" && <NewCategory cats={cats ?? []} taxes={taxes} tid={tid} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(); setDone("Category created."); }} />}
      {modal === "option" && <NewOption tid={tid} onClose={() => setModal(null)} onDone={async () => { setModal(null); await load(); setDone("Option added."); }} />}
    </>
  );
}

function OptionBlock({ b, canEdit, canCreate, guard }: { b: Block; canEdit: boolean; canCreate: boolean; guard: (fn: () => Promise<unknown>) => Promise<void> }) {
  const [edit, setEdit] = useState(false), [adding, setAdding] = useState(false);
  const [name, setName] = useState(""), [hex, setHex] = useState("#2E8B7A");
  return (
    <Card title={b.title} sub={b.hint} action={canEdit && b.items.length > 0 ? <Btn kind="ghost" className="text" aria-pressed={edit} aria-label={`${edit ? "Done editing" : "Edit"} ${b.title}`} onClick={() => setEdit(!edit)}>{edit ? "Done" : "Edit"}</Btn> : undefined}>
      <div className="opts">
        {b.items.map((i) => (
          <span key={i.id} className="optchip">{b.colour && <Swatch hex={i.hex ?? "#DCE8E1"} size={18} />}{i.name}
            {edit && <button type="button" className="optx" aria-label={`Remove ${i.name}`} onClick={() => void guard(() => b.remove(i.id))}><Ico n="close" size={14} /></button>}
          </span>
        ))}
        {canCreate && !adding && <Btn kind="soft" icon="plus" onClick={() => setAdding(true)} aria-label={`Add ${b.title}`}>Add</Btn>}
      </div>
      {adding && (
        <form className="optadd" onSubmit={(e) => { e.preventDefault(); if (!name.trim()) return; void guard(async () => { await b.add(name.trim(), b.colour ? hex : undefined); setName(""); }); }}>
          <Input label={`New ${b.title.toLowerCase()}`} value={name} maxLength={40} autoFocus onChange={(e) => setName(e.target.value)} />
          {b.colour && <label className="sub">Color chip <input type="color" value={hex} aria-label="Color chip" onChange={(e) => setHex(e.target.value)} /></label>}
          <Btn type="submit" disabled={!name.trim()}>Add</Btn><Btn kind="secondary" onClick={() => { setAdding(false); setName(""); }}>Done</Btn>
        </form>
      )}
    </Card>
  );
}

function NewCategory({ cats, taxes, tid, onClose, onDone }: { cats: CategoryRow[]; taxes: MasterItem[]; tid: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ name: "", parentId: "", tax: "", hsn: "" });
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!f.name.trim()) return setErr("Type the category name.");
    setBusy(true); setErr(undefined);
    try { await catalog.createCategory(tid, { name: f.name.trim(), parentId: f.parentId || null, defaultTaxRateId: f.tax || null, defaultHsn: f.hsn }); await onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not create the category."); setBusy(false); }
  };
  return (
    <Modal title="New category" width={520} onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void submit()}>Create category</Btn></>}>
      <Input label="Category name" value={f.name} maxLength={60} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <Sel label="Inside" value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}><option value="">Nothing, a main category</option>{cats.filter((c) => !c.parentId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Sel>
      <Sel label="Default GST rate" value={f.tax} onChange={(e) => setF({ ...f, tax: e.target.value })}><option value="">None</option>{taxes.map((t) => <option key={t.id} value={t.id}>{t.rate !== undefined ? `${t.rate}%` : t.name}</option>)}</Sel>
      <Input label="Default HSN" inputMode="numeric" maxLength={8} value={f.hsn} onChange={(e) => setF({ ...f, hsn: e.target.value.replace(/\D/g, "") })} />
      <ErrorText>{err}</ErrorText>
    </Modal>
  );
}

function CategoryDefaults({ cat, taxes, tid, onClose, onDone }: { cat: CategoryRow; taxes: MasterItem[]; tid: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [tax, setTax] = useState(cat.defaultTaxRateId ?? ""), [hsn, setHsn] = useState(cat.defaultHsn ?? "");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr(undefined);
    try { await catalog.updateCategory(tid, cat.id, { defaultTaxRateId: tax || null, defaultHsn: hsn }); await onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not save."); setBusy(false); }
  };
  return (
    <Modal title={`GST and HSN for ${cat.name}`} width={480} onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void submit()}>Save</Btn></>}>
      <p className="muted" style={{ margin: 0 }}>New products in this category start with these. Existing products are not changed.</p>
      <Sel label="Default GST rate" value={tax} onChange={(e) => setTax(e.target.value)}><option value="">None</option>{taxes.map((t) => <option key={t.id} value={t.id}>{t.rate !== undefined ? `${t.rate}%` : t.name}</option>)}</Sel>
      <Input label="Default HSN" inputMode="numeric" maxLength={8} value={hsn} onChange={(e) => setHsn(e.target.value.replace(/\D/g, ""))} />
      <ErrorText>{err}</ErrorText>
    </Modal>
  );
}

function NewOption({ tid, onClose, onDone }: { tid: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [name, setName] = useState(""), [hint, setHint] = useState("Optional extra detail");
  const [err, setErr] = useState<string>(), [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!name.trim()) return setErr("Type the option name.");
    setBusy(true); setErr(undefined);
    try { await catalog.createOptionGroup(tid, { name: name.trim(), hint: hint.trim() }); await onDone(); }
    catch (e) { setErr(e instanceof ApiError ? e.message : "Could not add the option."); setBusy(false); }
  };
  return (
    <Modal title="New option" width={480} onClose={onClose} foot={<><Btn kind="secondary" onClick={onClose}>Cancel</Btn><Btn busy={busy} onClick={() => void submit()}>Add option</Btn></>}>
      <Input label="Option name" value={name} maxLength={40} placeholder="Shrinkage" onChange={(e) => setName(e.target.value)} />
      <Input label="Short note" value={hint} maxLength={80} onChange={(e) => setHint(e.target.value)} />
      <p className="mnote">Add the choices after creating it. Products can then pick from them under Extra details.</p>
      <ErrorText>{err}</ErrorText>
    </Modal>
  );
}
