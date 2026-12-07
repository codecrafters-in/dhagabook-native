import { color, font, radius } from "./tokens";

/** CSS custom properties for the web app (injected once in the root layout). */
export const cssVariables = `:root{
--color-bg:${color.bg};--color-surface:${color.surface};--color-text:${color.text};--color-text-muted:${color.textMuted};
--color-border:${color.border};--color-primary:${color.primary};--color-primary-hover:${color.primaryHover};
--color-primary-tint:${color.primaryTint};--color-receive-bg:${color.receive.bg};--color-receive-text:${color.receive.text};
--color-pay-bg:${color.pay.bg};--color-pay-text:${color.pay.text};--color-alert:${color.alert};
--radius-md:${radius.md}px;--radius-lg:${radius.lg}px;--radius-xl:${radius.xl}px;
--font-family:${font.family};
}`;
