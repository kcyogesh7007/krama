import { BullModule, InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { Injectable, Logger, Module, type OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Job, Queue } from 'bullmq';
import { Redis } from 'ioredis';
import type { Env } from '../../config/env';
import { ReminderService } from '../../modules/reminders/reminder.service';

export const REMINDERS_QUEUE = 'reminders';

/** Runs the jobs. Kept thin: the rules live in ReminderService, which tests call directly. */
@Processor(REMINDERS_QUEUE)
export class RemindersProcessor extends WorkerHost {
  private readonly logger = new Logger('Jobs');

  constructor(private readonly reminders: ReminderService) {
    super();
  }

  async process(job: Job) {
    switch (job.name) {
      case 'scan':
        return this.reminders.runScan();
      case 'digest': {
        // Scan first so this morning's email includes everything due today.
        const scan = await this.reminders.runScan();
        const digest = await this.reminders.sendDigests();
        this.logger.log(`Digest: ${digest.emails} emails, ${scan.created} new reminders`);
        return { scan, digest };
      }
      default:
        this.logger.warn(`Unknown job ${job.name}`);
        return null;
    }
  }
}

/**
 * Schedules are upserted on startup, so redeploying never creates duplicates (BullMQ keys them
 * by id). Times are Nepal time.
 */
@Injectable()
export class RemindersScheduler implements OnApplicationBootstrap {
  constructor(@InjectQueue(REMINDERS_QUEUE) private readonly queue: Queue) {}

  async onApplicationBootstrap() {
    await this.queue.upsertJobScheduler(
      'reminder-scan',
      { every: 60 * 60 * 1000 },
      { name: 'scan' },
    );
    await this.queue.upsertJobScheduler(
      'daily-digest',
      { pattern: '0 7 * * *', tz: 'Asia/Kathmandu' },
      { name: 'digest' },
    );
  }
}

/**
 * BullMQ on Redis. Loaded only when JOBS_ENABLED is true (see AppModule): tests run without
 * Redis, and extra API replicas can switch it off so jobs run in one place.
 */
@Module({
  imports: [
    BullModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<Env, true>) => ({
        // BullMQ workers need maxRetriesPerRequest: null (they block on Redis commands).
        connection: new Redis(config.get('REDIS_URL', { infer: true }), {
          maxRetriesPerRequest: null,
        }),
        defaultJobOptions: {
          removeOnComplete: 100,
          removeOnFail: 500,
          attempts: 3,
          backoff: { type: 'exponential', delay: 60_000 },
        },
      }),
    }),
    BullModule.registerQueue({ name: REMINDERS_QUEUE }),
  ],
  providers: [RemindersProcessor, RemindersScheduler],
})
export class JobsModule {}
