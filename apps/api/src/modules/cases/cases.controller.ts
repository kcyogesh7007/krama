import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createCaseSchema,
  idParamSchema,
  listCasesQuerySchema,
  transitionCaseSchema,
  updateCaseSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { CaseStateMachineService } from './case-state-machine.service';
import { CasesService } from './cases.service';

@ApiTags('cases')
@ApiBearerAuth()
@Controller('cases')
export class CasesController {
  constructor(
    private readonly cases: CasesService,
    private readonly stateMachine: CaseStateMachineService,
  ) {}

  @RequirePermissions('case.read')
  @Get()
  list(@Query({ schema: listCasesQuerySchema }) query: z.output<typeof listCasesQuerySchema>) {
    return this.cases.list(query);
  }

  /** Includes stage history, agreement summary and `transitions` for the stage stepper. */
  @RequirePermissions('case.read')
  @Get(':id')
  get(@CurrentUser() actor: AuthPrincipal, @Param('id', { schema: idParamSchema }) id: string) {
    return this.cases.get(actor, id);
  }

  @RequirePermissions('case.write')
  @Post()
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Body({ schema: createCaseSchema }) body: z.output<typeof createCaseSchema>,
  ) {
    return this.cases.create(actor, body);
  }

  @RequirePermissions('case.write')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateCaseSchema }) body: z.output<typeof updateCaseSchema>,
  ) {
    return this.cases.update(actor, id, body);
  }

  /**
   * Moves the case to another stage. Enforces the transition rules and the agreement gate:
   * stages after AGREEMENT need an ACKNOWLEDGED agreement (409 AGREEMENT_NOT_ACKNOWLEDGED).
   */
  @RequirePermissions('case.transition')
  @HttpCode(HttpStatus.OK)
  @Post(':id/transition')
  transition(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: transitionCaseSchema }) body: z.output<typeof transitionCaseSchema>,
  ) {
    return this.stateMachine.transition(actor, id, body.to, body.note);
  }
}
