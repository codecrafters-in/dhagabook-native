import { useState } from "react";
import { GST_STATES } from "@dhagabook/shared";
import { useAccess } from "./access";
import { inr } from "./format";
import { usePref } from "./settings-ui";
import { Select } from "./ui-items";
import { Button, Card, Field, Note, Row } from "./ui";

/** Above what value an e-way bill is needed, in general and for states with their own limit (shown under Taxes, as on web). */
export function EwayLimit() {
  const p = usePref("eway"), canEdit = useAccess().can("settings", "edit"), v = p.v;
  const [gen, setGen] = useState<string>(), [code, setCode] = useState(""), [amt, setAmt] = useState("");
  if (!v) return null;
  return (
    <Card title="e-Way bill limit" sub="An e-way bill is needed when the goods are worth more than this. Some states allow more inside the state.">
      <Field label="General limit (Rs)" value={gen ?? String(v.limit)} editable={canEdit} onChangeText={(x) => setGen(x.replace(/\D/g, ""))} keyboardType="number-pad" />
      {canEdit && gen !== undefined && gen !== String(v.limit) ? <Button label="Save limit" busy={p.busy} onPress={() => void p.save({ ...v, limit: Number(gen) || 0 }).then((ok) => { if (ok) setGen(undefined); })} /> : null}
      {Object.entries(v.stateLimits).map(([c, n]) => <Row key={c} title={GST_STATES[c] ?? c} sub={`₹${inr(n)}`} right={canEdit ? "Remove" : undefined} onPress={canEdit ? () => void p.save({ ...v, stateLimits: Object.fromEntries(Object.entries(v.stateLimits).filter(([k]) => k !== c)) }) : undefined} />)}
      {canEdit ? <>
        <Select label="Seller state" value={code} onChange={setCode} placeholder="Choose state" options={Object.entries(GST_STATES).map(([value, label]) => ({ value, label }))} />
        <Field label="Limit for this state (Rs)" value={amt} onChangeText={(x) => setAmt(x.replace(/\D/g, ""))} keyboardType="number-pad" />
        <Button kind="ghost" label="Add state limit" busy={p.busy} disabled={!code || !amt} onPress={() => void p.save({ ...v, stateLimits: { ...v.stateLimits, [code]: Number(amt) } }).then((ok) => { if (ok) { setCode(""); setAmt(""); } })} />
      </> : null}
      {p.msg ? <Note bad={p.msg.bad}>{p.msg.text}</Note> : null}
    </Card>
  );
}
