import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  createStudentSchema,
  idParamSchema,
  listStudentsQuerySchema,
  updateStudentSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { type AuthPrincipal, CurrentUser, RequirePermissions } from '../../common/auth/decorators';
import { StudentsService } from './students.service';

@ApiTags('students')
@ApiBearerAuth()
@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @RequirePermissions('student.read')
  @Get()
  list(
    @Query({ schema: listStudentsQuerySchema }) query: z.output<typeof listStudentsQuerySchema>,
  ) {
    return this.students.list(query);
  }

  @RequirePermissions('student.read')
  @Get(':id')
  get(@Param('id', { schema: idParamSchema }) id: string) {
    return this.students.get(id);
  }

  @RequirePermissions('student.write')
  @Post()
  create(
    @CurrentUser() actor: AuthPrincipal,
    @Body({ schema: createStudentSchema }) body: z.output<typeof createStudentSchema>,
  ) {
    return this.students.create(actor, body);
  }

  @RequirePermissions('student.write')
  @Patch(':id')
  update(
    @CurrentUser() actor: AuthPrincipal,
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateStudentSchema }) body: z.output<typeof updateStudentSchema>,
  ) {
    return this.students.update(actor, id, body);
  }
}
