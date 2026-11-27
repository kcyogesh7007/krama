import { Module } from '@nestjs/common';
import { ConditionalModule, ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { LoggerModule } from 'nestjs-pino';
import { AccessGuard, JwtAuthGuard } from './common/auth/guards';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { type Env, validateEnv } from './config/env';
import { loggerOptions } from './config/logger';
import { MailModule } from './infra/mail/mail.module';
import { PrismaModule } from './infra/prisma/prisma.module';
import { StorageModule } from './infra/storage/storage.module';
import { AuditModule } from './modules/audit/audit.module';
import { AuthModule } from './modules/auth/auth.module';
import { BranchesController } from './modules/branches/branches.controller';
import { ComplianceModule } from './modules/compliance.module';
import { PortalModule } from './modules/portal/portal.module';
import { ReportsModule } from './modules/reports/reports.module';
import { RemindersModule } from './modules/reminders/reminders.module';
import { JobsModule } from './infra/jobs/jobs.module';
import { HealthController } from './modules/health/health.controller';
import { OrganizationsController } from './modules/organizations/organizations.controller';
import { PipelineModule } from './modules/pipeline.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, cache: true, validate: validateEnv }),
    LoggerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => loggerOptions(config),
    }),
    ThrottlerModule.forRoot({
      throttlers: [{ name: 'default', ttl: 60_000, limit: 300 }],
      // Most e2e tests sign in many times from one IP, so they turn limits off.
      // Read per request (not from the config cache) so test/rate-limits.e2e-spec.ts can
      // switch them back on. Env validation refuses "false" in production.
      skipIf: () => process.env.RATE_LIMIT_ENABLED === 'false',
    }),
    PrismaModule,
    MailModule,
    StorageModule,
    AuditModule,
    AuthModule,
    UsersModule,
    PipelineModule,
    RemindersModule,
    ComplianceModule,
    PortalModule,
    ReportsModule,
    // BullMQ needs Redis; off in tests and on API replicas that shouldn't run jobs.
    ConditionalModule.registerWhen(JobsModule, (env) => env.JOBS_ENABLED !== 'false'),
  ],
  controllers: [HealthController, OrganizationsController, BranchesController],
  providers: [
    // Order matters: rate limit first, then authenticate, then authorise.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: AccessGuard },
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
  ],
})
export class AppModule {}
