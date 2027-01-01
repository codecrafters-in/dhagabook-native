import { Controller, Get, Headers, UnauthorizedException } from "@nestjs/common";
import { timingSafeEqual } from "node:crypto";
import { Db } from "../db/db.service";
import { WhatsappAutomationService } from "./automation.service";
import { WhatsappBroadcastService } from "./broadcast.service";

/** Called by the scheduler (Vercel Cron sends `Authorization: Bearer $CRON_SECRET`). Runs the automatic messages of every team that has a rule on. */
@Controller("whatsapp/cron")
export class WhatsappCronController {
  constructor(private readonly db: Db, private readonly auto: WhatsappAutomationService, private readonly bc: WhatsappBroadcastService) {}

  @Get()
  async run(@Headers("authorization") authz: string | undefined) {
    const secret = process.env.CRON_SECRET ?? "";
    const given = (authz ?? "").replace(/^Bearer /, "");
    if (secret.length < 16 || given.length !== secret.length || !timingSafeEqual(Buffer.from(given), Buffer.from(secret))) throw new UnauthorizedException();
    const teams = await this.db.system(() => this.auto.activeTeams());
    let sent = 0, failed = 0, queued = 0;
    for (const id of teams.slice(0, 500)) {
      try {
        await this.db.scoped({ "app.team_id": id }, async () => {
          if (await this.db.planLocked()) return;
          await this.bc.tick();
          if (!(await this.auto.hasRules())) return;
          const r = await this.auto.run(); sent += r.sent; failed += r.failed; queued += r.queued;
        });
      } catch { failed++; }
    }
    return { teams: teams.length, queued, sent, failed };
  }
}
