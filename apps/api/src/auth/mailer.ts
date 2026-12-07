import { Injectable } from "@nestjs/common";
import { Db } from "../db/db.service";

export interface Mail { to: string; subject: string; text: string }
export const MAILER = Symbol("MAILER");
export interface Mailer { send(mail: Mail): Promise<void> }

/** Test-phase mailer: stores messages in dev_mail (readable at GET /dev/mailbox). Enabled only with DEV_MAILBOX=true. */
@Injectable()
export class DbMailer implements Mailer {
  constructor(private readonly db: Db) {}
  async send(mail: Mail) {
    await this.db.system(() => this.db.q("INSERT INTO dev_mail (to_email, subject, body) VALUES ($1, $2, $3)", [mail.to, mail.subject, mail.text]));
  }
}

/** Development mailer: prints to the console. A real provider (queued, with timeouts) replaces it later. */
@Injectable()
export class ConsoleMailer implements Mailer {
  async send(mail: Mail) { console.warn(`[mail] to=${mail.to} subject="${mail.subject}"\n${mail.text}`); }
}

/** For tests: keeps messages in memory. */
export class CapturingMailer implements Mailer {
  sent: Mail[] = [];
  async send(mail: Mail) { this.sent.push(mail); }
  last(to: string) { return [...this.sent].reverse().find((m) => m.to === to); }
  code(to: string) { return /\b(\d{6})\b/.exec(this.last(to)?.text ?? "")?.[1]; }
  token(to: string) { return /token=([\w-]+)/.exec(this.last(to)?.text ?? "")?.[1]; }
}
