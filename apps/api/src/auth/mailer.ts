import { Injectable } from "@nestjs/common";
import { Db } from "../db/db.service";

export interface Mail { to: string; subject: string; text: string }
export const MAILER = Symbol("MAILER");
/** `delivers` is true only when the message really reaches an inbox, so screens can say "sent" or offer the link to share instead. */
export interface Mailer { readonly delivers: boolean; send(mail: Mail): Promise<void> }

/** Real email through Resend (https://resend.com). Needs RESEND_API_KEY and MAIL_FROM, for example "Dhagabook <hello@yourdomain.com>" on a verified domain. */
@Injectable()
export class ResendMailer implements Mailer {
  readonly delivers = true;
  constructor(private readonly key: string, private readonly from: string) {}
  async send(mail: Mail) {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST", headers: { authorization: `Bearer ${this.key}`, "content-type": "application/json" },
      body: JSON.stringify({ from: this.from, to: [mail.to], subject: mail.subject, text: mail.text }), signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) throw new Error(`Email provider refused the message (${r.status})`);
  }
}

/** Test-phase mailer: stores messages in dev_mail (readable at GET /dev/mailbox). Enabled only with DEV_MAILBOX=true. */
@Injectable()
export class DbMailer implements Mailer {
  readonly delivers = false;
  constructor(private readonly db: Db) {}
  async send(mail: Mail) {
    await this.db.system(() => this.db.q("INSERT INTO dev_mail (to_email, subject, body) VALUES ($1, $2, $3)", [mail.to, mail.subject, mail.text]));
  }
}

/** Development mailer: prints to the console. A real provider (queued, with timeouts) replaces it later. */
@Injectable()
export class ConsoleMailer implements Mailer {
  readonly delivers = false;
  async send(mail: Mail) { console.warn(`[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`); }
}

/** For tests: keeps messages in memory. */
export class CapturingMailer implements Mailer {
  readonly delivers = true;
  sent: Mail[] = [];
  async send(mail: Mail) { this.sent.push(mail); }
  last(to: string) { return [...this.sent].reverse().find((m) => m.to === to); }
  code(to: string) { return /\b(\d{6})\b/.exec(this.last(to)?.text ?? "")?.[1]; }
  token(to: string) { return /token=([\w-]+)/.exec(this.last(to)?.text ?? "")?.[1]; }
}
