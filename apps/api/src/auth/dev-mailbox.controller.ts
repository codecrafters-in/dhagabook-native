import { Controller, Get, NotFoundException, Query } from "@nestjs/common";
import { devMailboxOn } from "../common/env";
import { Db } from "../db/db.service";

/** Test-phase only: shows the last emails sent to an address. 404 unless DEV_MAILBOX=true. */
@Controller("dev")
export class DevMailboxController {
  constructor(private readonly db: Db) {}

  @Get("mailbox")
  async mailbox(@Query("email") email?: string) {
    if (!devMailboxOn()) throw new NotFoundException();
    if (!email || email.length > 254) return [];
    return this.db.system(() => this.db.q("SELECT subject, body, created_at FROM dev_mail WHERE lower(to_email) = lower($1) ORDER BY created_at DESC LIMIT 5", [email]));
  }
}
