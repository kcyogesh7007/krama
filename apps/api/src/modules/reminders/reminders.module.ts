import { Global, Module } from '@nestjs/common';
import { NotificationsController } from './notifications.controller';
import { NotificationsService } from './notifications.service';
import { ReminderService } from './reminder.service';

/** Notifications and the reminder rules. Global so agreements/documents can notify staff. */
@Global()
@Module({
  controllers: [NotificationsController],
  providers: [NotificationsService, ReminderService],
  exports: [NotificationsService, ReminderService],
})
export class RemindersModule {}
