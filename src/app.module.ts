import { TreasuryModule } from './treasury/treasury.module.js';
import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { createObserveModule } from '@nestjs/observe';
import { AppController } from './app.controller.js';
import { AuthModule } from './auth/auth.module.js';
import { BranchesModule } from './branches/branches.module.js';
import { BudgetsModule } from './budgets/budgets.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ApiErrorFilter } from './common/http/api-error.filter.js';
import { OBSERVE_PRIVACY } from './common/observability/portal-tokens.js';
import { CloseoutModule } from './closeout/closeout.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { ConfigModule } from './config/config.module.js';
import { CostingModule } from './costing/costing.module.js';
import { CrmActivitiesModule } from './crm/activities/activities.module.js';
import { CrmClientsModule } from './crm/clients/clients.module.js';
import { CrmDealsModule } from './crm/deals/deals.module.js';
import { CrmQuotesModule } from './crm/quotes/quotes.module.js';
import { CrmSurveysModule } from './crm/surveys/surveys.module.js';
import { DailyLogsModule } from './dailylogs/dailylogs.module.js';
import { DatabaseModule } from './database/database.module.js';
import { DesignsModule } from './designs/designs.module.js';
import { AppStorageModule } from './storage/app-storage.module.js';
import { DocumentsModule } from './documents/documents.module.js';
import { DocsModule } from './docs/docs.module.js';
import { InvitationsModule } from './invitations/invitations.module.js';
import { LocationsModule } from './locations/locations.module.js';
import { MembersModule } from './members/members.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { PortalModule } from './portal/portal.module.js';
import { PublicQuoteModule } from './public-quote/public-quote.module.js';
import { PlatformModule } from './platform/platform.module.js';
import { ProjectsModule } from './projects/projects.module.js';
import { RateLimitGuard } from './ratelimit/rate-limit.guard.js';
import { RateLimitModule } from './ratelimit/rate-limit.module.js';
import { RolesModule } from './roles/roles.module.js';
import { ScheduleModule } from './schedule/schedule.module.js';
import { SuppliersModule } from './suppliers/suppliers.module.js';
import { TaxesModule } from './taxes/taxes.module.js';
import { SecurityGuard } from './security/security.guard.js';
import { SecurityModule } from './security/security.module.js';
import { TenantsModule } from './tenants/tenants.module.js';
import { TimeclockModule } from './timeclock/timeclock.module.js';
import { CommentsModule } from './comments/comments.module.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'obraflow-back-nest',
      ...OBSERVE_PRIVACY,
    }),

    // Núcleo (no tocar salvo para el core).
    ConfigModule,
    DatabaseModule,
    RateLimitModule,
    SecurityModule,

    // Módulos de dominio (sin @Global; cada uno importa lo que usa).
    AuthModule,
    TenantsModule,
    RolesModule,
    MembersModule,
    InvitationsModule,
    PlatformModule,
    BranchesModule,
    CatalogModule,
    SuppliersModule,
    TaxesModule,
    LocationsModule,
    CrmClientsModule,
    CrmDealsModule,
    CrmQuotesModule,
    CrmActivitiesModule,
    CrmSurveysModule,
    DesignsModule,
    DocumentsModule,
    AppStorageModule,
    BudgetsModule,
    ProjectsModule,
    PaymentsModule,
    TreasuryModule,
    DailyLogsModule,
    CostingModule,
    CloseoutModule,
    NotificationsModule,
    ScheduleModule,
    TimeclockModule,
    CommentsModule,
    PortalModule,
    PublicQuoteModule,
    DocsModule,
  ],
  controllers: [AppController],
  providers: [
    { provide: APP_FILTER, useClass: ApiErrorFilter },
    // El orden de estos guards importa: primero el rate limit global, luego la seguridad.
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_GUARD, useClass: SecurityGuard },
  ],
})
export class AppModule {}
