"use client";
import { useState } from "react";
import { Btn, Card, Ico, Input, PageHead } from "../../components/ds";
import { Modal, useMasters, usePref } from "./ui";

const stripe = (hex: string | null) => { const h = hex ?? "#C5D6CC"; return `repeating-linear-gradient(90deg,${h} 0 5px,color-mix(in srgb,${h} 80%,#fff) 5px 10px)`; };

function Adder({ label, placeholder, onAdd, disabled }: { label: string; placeholder: string; onAdd: (v: string) => Promise<boolean>; disabled: boolean }) {
  const [v, setV] = useState("");
  const go = async () => { if (v.trim() && (await onAdd(v.trim()))) setV(""); };
  return (
    <form className="set-add" onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <Input label={label} placeholder={placeholder} value={v} maxLength={60} disabled={disabled} onChange={(e) => setV(e.target.value)} />
      <Btn type="submit" disabled={disabled || !v.trim()}>Add</Btn>
    </form>
  );
}

export function Attributes() {
  const cat = useMasters("categories", true), col = useMasters("colours"), siz = useMasters("sizes");
  const det = usePref("attributes");
  const [modal, setModal] = useState<"category" | "detail" | null>(null);
  const [name, setName] = useState("");
  const close = () => { setModal(null); setName(""); };
  const error = cat.error ?? col.error ?? siz.error ?? det.error;
  return (
    <>
      <PageHead title="Categories and options" sub="Add a category, color or size in one tap. Add extra details only when needed." crumbs={[{ href: "/app/settings", label: "Settings" }]} />
      {error && <p className="set-err" role="alert">{error}</p>}
      <div className="set-g2">
        <Card title="Categories">
          <div className="set-list">
            {(cat.items ?? []).map((c, i) => (
              <div key={c.id} className={`set-li${i === 0 ? " on" : ""}`}>
                <b style={{ fontWeight: 600 }}>{c.name}</b>
                <span style={{ display: "inline-flex", alignItems: "center", gap: 10 }}>
                  {cat.usage[c.id] ?? 0} products
                  {cat.canDelete && <button type="button" className="tbtn icon" style={{ width: 36, minHeight: 36 }} aria-label={`Delete ${c.name}`} onClick={() => void cat.remove(c.id)}><Ico n="trash" size={16} /></button>}
                </span>
              </div>
            ))}
            {cat.items?.length === 0 && <p className="empty">No categories yet.</p>}
          </div>
          {cat.canCreate && <Btn kind="soft" block icon="plus" onClick={() => setModal("category")}>Add category</Btn>}
        </Card>
        <div style={{ display: "flex", flexDirection: "column", gap: 16, minWidth: 0 }}>
          <Card title="Colors">
            <div className="set-opts">
              {(col.items ?? []).map((c) => (
                <span key={c.id} className="set-chip"><span className="sw" style={{ background: stripe(typeof c.hex === "string" ? c.hex : null) }} aria-hidden="true" />{c.name}
                  {col.canDelete && <button type="button" className="set-x" aria-label={`Delete ${c.name}`} onClick={() => void col.remove(c.id)}>×</button>}</span>
              ))}
            </div>
            <Adder label="New color" placeholder="Type a color and press add" disabled={!col.canCreate} onAdd={(v) => col.add({ name: v })} />
          </Card>
          <Card title="Sizes and widths">
            <div className="set-opts" style={{ gap: 8 }}>
              {(siz.items ?? []).map((c) => <span key={c.id} className="set-tag pill purple">{c.name}{siz.canDelete && <button type="button" aria-label={`Delete ${c.name}`} onClick={() => void siz.remove(c.id)}>×</button>}</span>)}
            </div>
            <Adder label="New size" placeholder="Type a size and press add" disabled={!siz.canCreate} onAdd={(v) => siz.add({ name: v })} />
          </Card>
          <Card title="Extra details (optional)">
            <p className="sub" style={{ margin: 0 }}>Add your own details like GSM, weave or season. They show on the product page.</p>
            <div className="set-opts" style={{ gap: 8 }}>
              {(det.v?.details ?? []).map((d) => <span key={d} className="set-tag pill yellow">{d}{det.canEdit && <button type="button" aria-label={`Delete ${d}`} onClick={() => void det.save({ details: det.v!.details.filter((x) => x !== d) })}>×</button>}</span>)}
            </div>
            {det.canEdit && <Btn kind="soft" block icon="plus" onClick={() => setModal("detail")}>Add detail</Btn>}
          </Card>
        </div>
      </div>
      {modal && (
        <Modal title={modal === "category" ? "Add category" : "Add detail"} onClose={close}
          footer={<><Btn kind="secondary" onClick={close}>Cancel</Btn><Btn disabled={!name.trim()} onClick={() => void (async () => {
            const ok = modal === "category" ? await cat.add({ name: name.trim() }) : (await det.save({ details: [...(det.v?.details ?? []), name.trim()] }), true);
            if (ok) close();
          })()}>Save</Btn></>}>
          <div style={{ padding: 22 }}><Input label="Name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} /></div>
        </Modal>
      )}
    </>
  );
}
