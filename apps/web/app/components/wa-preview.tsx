import { fillTemplate, type WhatsappTemplate } from "@dhagabook/shared";

/** How the message looks in WhatsApp, with the example (or typed) values filled in. */
export function TemplatePreview({ t, vars }: { t: Pick<WhatsappTemplate, "headerText" | "body" | "footer">; vars: string[] }) {
  return (
    <div className="wa-prev" aria-label="Preview">
      {t.headerText && <b>{fillTemplate(t.headerText, vars)}</b>}
      <span>{fillTemplate(t.body || "Your message appears here", vars)}</span>
      {t.footer && <small>{t.footer}</small>}
    </div>
  );
}
