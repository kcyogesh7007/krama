import { Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { idParamSchema } from '@krama/shared';
import { type AuthPrincipal, CurrentUser } from '../../common/auth/decorators';
import { NotificationsService } from './notifications.service';

/**
 * The signed-in user's own notifications. No permission check beyond being signed in: every
 * query is limited to `userId = me`, so there is nothing to grant.
 */
@ApiTags('notifications')
@ApiBearerAuth()
@Controller('notifications')
export class NotificationsController {
  constructor(private readonly notifications: NotificationsService) {}

  /** The latest 50, plus the unread count for the bell. */
  @Get()
  list(@CurrentUser() me: AuthPrincipal) {
    return this.notifications.list(me.userId);
  }

  @HttpCode(HttpStatus.OK)
  @Post('read-all')
  readAll(@CurrentUser() me: AuthPrincipal) {
    return this.notifications.markAllRead(me.userId);
  }

  @HttpCode(HttpStatus.OK)
  @Post(':id/read')
  read(@CurrentUser() me: AuthPrincipal, @Param('id', { schema: idParamSchema }) id: string) {
    return this.notifications.markRead(me.userId, id);
  }
}
