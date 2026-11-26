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
  type CreateBranchInput,
  createBranchSchema,
  idParamSchema,
  type UpdateBranchInput,
  updateBranchSchema,
} from '@krama/shared';
import { z } from 'zod';
import { RequirePermissions } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';

const listQuerySchema = z.object({ includeArchived: z.stringbool().optional() });

/**
 * Branches are visible to everyone in the organisation (needed for dropdowns),
 * but only the OWNER can create or change them.
 */
@ApiTags('branches')
@ApiBearerAuth()
@Controller('branches')
export class BranchesController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('branch.read')
  @Get()
  list(@Query({ schema: listQuerySchema }) query: z.infer<typeof listQuerySchema>) {
    return this.prisma.db.branch.findMany({
      where: query.includeArchived ? {} : { archivedAt: null },
      orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
    });
  }

  @RequirePermissions('branch.read')
  @Get(':id')
  async get(@Param('id', { schema: idParamSchema }) id: string) {
    const branch = await this.prisma.db.branch.findUnique({ where: { id } });
    if (!branch) throw notFound('Branch');
    return branch;
  }

  @RequirePermissions('branch.manage')
  @Post()
  create(@Body({ schema: createBranchSchema }) body: CreateBranchInput) {
    return this.prisma.db.branch.create({ data: { ...body, organizationId: tenantId() } });
  }

  @RequirePermissions('branch.manage')
  @Patch(':id')
  async update(
    @Param('id', { schema: idParamSchema }) id: string,
    @Body({ schema: updateBranchSchema }) body: UpdateBranchInput,
  ) {
    await this.get(id);
    return this.prisma.db.branch.update({ where: { id }, data: body });
  }

  @RequirePermissions('branch.manage')
  @HttpCode(HttpStatus.OK)
  @Post(':id/archive')
  async archive(@Param('id', { schema: idParamSchema }) id: string) {
    const branch = await this.get(id);
    if (branch.isHeadOffice) {
      throw new AppException(
        HttpStatus.CONFLICT,
        'HEAD_OFFICE_REQUIRED',
        'The head office branch cannot be archived',
      );
    }
    return this.prisma.db.branch.update({ where: { id }, data: { archivedAt: new Date() } });
  }
}
