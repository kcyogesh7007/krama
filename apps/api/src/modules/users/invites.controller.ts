import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type CreateInviteInput, createInviteSchema, idParamSchema } from '@krama/shared';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { InvitesService } from './invites.service';

@ApiTags('invites')
@ApiBearerAuth()
@Controller('invites')
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @RequirePermissions('user.manage')
  @Get()
  list() {
    return this.invites.list();
  }

  @RequirePermissions('user.manage')
  @Post()
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Body({ schema: createInviteSchema }) body: CreateInviteInput,
  ) {
    return this.invites.create(actor, body);
  }

  @RequirePermissions('user.manage')
  @HttpCode(HttpStatus.NO_CONTENT)
  @Delete(':id')
  async revoke(@Param('id', { schema: idParamSchema }) id: string): Promise<void> {
    await this.invites.revoke(id);
  }
}
