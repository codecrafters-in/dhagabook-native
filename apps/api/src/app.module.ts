import { Module } from "@nestjs/common";
import { AuditController, AuditService } from "./audit/audit.service";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { ConsoleMailer, DbMailer, MAILER } from "./auth/mailer";
import { TenantInterceptor } from "./common/tenant.interceptor";
import { CONFIG, loadConfig } from "./config";
import { Db } from "./db/db.service";
import { DevMailboxController } from "./auth/dev-mailbox.controller";
import { HealthController } from "./health.controller";
import { PartiesController } from "./parties/parties.controller";
import { PartiesService } from "./parties/parties.service";
import { CatalogController } from "./catalog/catalog.controller";
import { ImageController } from "./catalog/image.controller";
import { PricelistsService } from "./catalog/pricelists.service";
import { ProductsService } from "./catalog/products.service";
import { CompanyService } from "./settings/company.service";
import { MastersService } from "./settings/masters.service";
import { SettingsController } from "./settings/settings.controller";
import { PaymentsController } from "./payments/payments.controller";
import { PaymentsService } from "./payments/payments.service";
import { ReportsController } from "./reports/reports.controller";
import { ReportsService } from "./reports/reports.service";
import { SalesController } from "./sales/sales.controller";
import { SalesService } from "./sales/sales.service";
import { StockController } from "./stock/stock.controller";
import { StockService } from "./stock/stock.service";
import { TeamsController } from "./teams/teams.controller";
import { TeamsService } from "./teams/teams.service";

@Module({
  controllers: [HealthController, DevMailboxController, AuthController, TeamsController, SettingsController, CatalogController, ImageController, PartiesController, StockController, SalesController, PaymentsController, AuditController, ReportsController],
  providers: [
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: MAILER, inject: [Db], useFactory: (db: Db) => (process.env.DEV_MAILBOX === "true" ? new DbMailer(db) : new ConsoleMailer()) },
    Db, AuthService, AuthGuard, TenantInterceptor, TeamsService, MastersService, CompanyService, ProductsService, PricelistsService, PartiesService, StockService, SalesService, PaymentsService, AuditService, ReportsService,
  ],
})
export class AppModule {}
