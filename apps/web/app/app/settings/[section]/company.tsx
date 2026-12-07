"use client";
import { useEffect, useState } from "react";
import type { Company } from "@dhagabook/shared";
import { settings } from "../../../lib/api";
import { useI18n } from "../../../lib/i18n";
import { Button, ErrorText, Field, Notice, Skeleton } from "../../../components/ui";
import { useSubmit } from "../../../components/use-form";
import { useSession } from "../../session";

export function CompanyForm() {
  const s = useSession();
  const { t } = useI18n();
  const [c, setC] = useState<Company | null>(null);
  const [saved, setSaved] = useState(false);
  const canEdit = s.can("settings", "edit");
  useEffect(() => { void settings.company(s.team.id).then(setC); }, [s.team.id]);
  const save = useSubmit(async () => { setSaved(false); setC(await settings.saveCompany(s.team.id, c!)); setSaved(true); });
  if (!c) return <section className="card"><Skeleton h={200} /></section>;
  const f = (k: keyof Company, label: string, extra: object = {}) => <Field label={label} value={String(c[k])} disabled={!canEdit} onChange={(e) => setC({ ...c, [k]: e.target.value })} {...extra} />;
  return (
    <section className="card">
      <form onSubmit={save.submit}>
        <div className="grid c2">
          {f("legalName", "Legal name")}{f("gstin", "GSTIN", { maxLength: 15 })}
          {f("address", "Address")}{f("city", "City")}{f("state", "State")}{f("pincode", "Pincode")}{f("phone", "Phone")}{f("email", "Email", { type: "email" })}
          <label className="field">Financial year starts in
            <select value={c.fyStartMonth} disabled={!canEdit} onChange={(e) => setC({ ...c, fyStartMonth: Number(e.target.value) })}>
              {Array.from({ length: 12 }, (_, i) => <option key={i} value={i + 1}>{new Date(2000, i, 1).toLocaleString("en", { month: "long" })}</option>)}
            </select>
          </label>
        </div>
        <ErrorText>{save.error}</ErrorText>
        {saved && <Notice>{t("common.saved")}</Notice>}
        {canEdit && <Button busy={save.busy} type="submit">{t("common.save")}</Button>}
      </form>
    </section>
  );
}
