import { Controller, Get, Inject } from "@nestjs/common";
import { MAILER, type Mailer } from "./auth/mailer";

@Controller("health")
export class HealthController {
  constructor(@Inject(MAILER) private readonly mailer: Mailer) {
    // A production server that cannot really send email cannot verify signups, reset passwords or invite staff: say so loudly in the logs.
    if (process.env.NODE_ENV === "production" && !mailer.delivers) console.error("[health] No real mail provider is configured (set RESEND_API_KEY and MAIL_FROM). Sign-up codes, password resets and invites will NOT reach users.");
  }
  @Get()
  check() {
    return { status: "ok", mail: this.mailer.delivers ? "ready" : "not-configured" };
  }
}
