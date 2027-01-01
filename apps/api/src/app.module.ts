import { Module } from "@nestjs/common";
import { ArchiveController } from "./archive/archive.controller";
import { ArchiveService } from "./archive/archive.service";
import { AttachmentsController } from "./attachments/attachments.controller";
import { AuditController, AuditService } from "./audit/audit.service";
import { AdminController, AdminService } from "./plan/admin.controller";
import { AuthController } from "./auth/auth.controller";
import { AuthGuard } from "./auth/auth.guard";
import { AuthService } from "./auth/auth.service";
import { ConsoleMailer, DbMailer, MAILER, ResendMailer } from "./auth/mailer";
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
import { BackupService } from "./settings/backup.service";
import { MastersService } from "./settings/masters.service";
import { SettingsController } from "./settings/settings.controller";
import { RolesService } from "./settings/roles.service";
import { UsersService } from "./settings/users.service";
import { PaymentsController } from "./payments/payments.controller";
import { PaymentsService } from "./payments/payments.service";
import { PurchaseOrdersController } from "./purchase-orders/purchase-orders.controller";
import { PurchaseOrdersService } from "./purchase-orders/purchase-orders.service";
import { ReportsController } from "./reports/reports.controller";
import { ReportsService } from "./reports/reports.service";
import { SalesController } from "./sales/sales.controller";
import { SalesService } from "./sales/sales.service";
import { StockController } from "./stock/stock.controller";
import { StockService } from "./stock/stock.service";
import { TeamsController } from "./teams/teams.controller";
import { TeamsService } from "./teams/teams.service";
import { GstController } from "./gst/gst.controller";
import { GstDocsService } from "./gst/gst-docs.service";
import { ReportsGstService } from "./gst/reports-gst.service";
import { FloorController } from "./production/floor.controller";
import { ProductionController } from "./production/production.controller";
import { ProductionService } from "./production/production.service";
import { HrController, PublicPunchController } from "./hr/hr.controller";
import { HrService } from "./hr/hr.service";
import { CrmController } from "./crm/crm.controller";
import { CrmService } from "./crm/crm.service";
import { ChallansController } from "./challans/challans.controller";
import { ChallansService } from "./challans/challans.service";
import { CommissionController } from "./commission/commission.controller";
import { CommissionService } from "./commission/commission.service";
import { WhatsappController } from "./whatsapp/whatsapp.controller";
import { WhatsappInboxService } from "./whatsapp/inbox.service";
import { WhatsappAutomationService } from "./whatsapp/automation.service";
import { WhatsappCronController } from "./whatsapp/cron.controller";
import { WhatsappBroadcastService } from "./whatsapp/broadcast.service";
import { WhatsappHealthService } from "./whatsapp/health.service";
import { WhatsappLogService } from "./whatsapp/log.service";
import { WhatsappTemplatesService } from "./whatsapp/templates.service";
import { WhatsappService } from "./whatsapp/whatsapp.service";
import { WhatsappWebhookController } from "./whatsapp/webhook.controller";
import { devMailboxOn } from "./common/env";
import { WhatsappWebhookService } from "./whatsapp/webhook.service";

@Module({
  controllers: [AdminController, FloorController, ChallansController, WhatsappController, WhatsappWebhookController, WhatsappCronController, HealthController, DevMailboxController, AuthController, TeamsController, SettingsController, CatalogController, ImageController, PartiesController, StockController, SalesController, PaymentsController, AuditController, ReportsController, PurchaseOrdersController, GstController, ProductionController, HrController, PublicPunchController, CrmController, CommissionController, AttachmentsController, ArchiveController],
  providers: [
    AdminService,
    { provide: CONFIG, useFactory: () => loadConfig() },
    { provide: MAILER, inject: [Db], useFactory: (db: Db) => {
      if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) return new ResendMailer(process.env.RESEND_API_KEY, process.env.MAIL_FROM);
      // A live server that cannot send mail would silently lose every sign-up code and password reset: refuse to start unless that was chosen on purpose.
      if (process.env.NODE_ENV === "production" && !devMailboxOn() && process.env.ALLOW_NO_MAIL !== "1") throw new Error("No mail provider is configured: set RESEND_API_KEY and MAIL_FROM (or ALLOW_NO_MAIL=1 to start without email).");
      return devMailboxOn() ? new DbMailer(db) : new ConsoleMailer();
    } },
    Db, RolesService, ArchiveService, BackupService, ChallansService, WhatsappService, WhatsappInboxService, WhatsappTemplatesService, WhatsappHealthService, WhatsappLogService, WhatsappBroadcastService, WhatsappAutomationService, WhatsappWebhookService, AuthService, AuthGuard, TenantInterceptor, TeamsService, MastersService, CompanyService, UsersService, ProductsService, PricelistsService, PartiesService, StockService, SalesService, PaymentsService, AuditService, ReportsService, PurchaseOrdersService, ReportsGstService, GstDocsService, ProductionService, HrService, CrmService, CommissionService,
  ],
})
export class AppModule {}
