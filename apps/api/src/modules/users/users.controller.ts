import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { idParamSchema, type UpdateUserInput, updateUserSchema } from '@krama/shared';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { UsersService } from './users.service';

@ApiTags('users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly users: UsersService) {}

  @RequirePermissions('user.read')
  @Get()
  list() {
    return this.users.list();
  }

  @RequirePermissions('user.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.users.get(id);
  }

  @RequirePermissions('user.manage')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateUserSchema }) body: UpdateUserInput,
  ) {
    return this.users.update(actor, id, body);
  }
}
