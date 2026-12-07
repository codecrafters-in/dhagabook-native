import { Module } from "@nestjs/common";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { ConsoleMailer, DbMailer, MAILER } from "./auth/mailer";
import { TenantInterceptor } from "./common/tenant.interceptor";
import { CONFIG, loadConfig } from "./config";
import { Db } from "./db/db.service";
import { DevMailboxController } from "./auth/dev-mailbox.controller";
import { HealthController } from "./health.controller";
import { TeamsController } from "./teams/teams.controller";
import { TeamsService } from "./teams/teams.service";

@Module({
  controllers: [HealthController, DevMailboxController, AuthController, TeamsController],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: MAILER, inject: [Db], useFactory: (db: Db) => (process.env.DEV_MAILBOX === "true" ? new DbMailer(db) : new ConsoleMailer()) },
    Db, AuthService, AuthGuard, TenantInterceptor, TeamsService,
  ],
})
export class AppModule {}
