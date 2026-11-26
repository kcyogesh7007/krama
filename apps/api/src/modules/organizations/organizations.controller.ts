import { Body, Controller, Get, Patch } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type UpdateOrganizationInput, updateOrganizationSchema } from '@krama/shared';
import { RequirePermissions } from '../../common/auth/decorators';
import { notFound } from '../../common/errors';
import { PrismaService } from '../../infra/prisma/prisma.service';

/**
 * The caller's own organisation. There is no `:id` in the path on purpose:
 * a user can only ever see the organisation in their token.
 */
@ApiTags('organization')
@ApiBearerAuth()
@Controller('organization')
export class OrganizationsController {
  constructor(private readonly prisma: PrismaService) {}

  @RequirePermissions('org.read')
  @Get()
  async get() {
    // The tenant extension limits this to the caller's organisation.
    const org = await this.prisma.db.organization.findFirst();
    if (!org) throw notFound('Organisation');
    return org;
  }

  @RequirePermissions('org.update')
  @Patch()
  async update(@Body({ schema: updateOrganizationSchema }) body: UpdateOrganizationInput) {
    const org = await this.prisma.db.organization.findFirst({ select: { id: true } });
    if (!org) throw notFound('Organisation');
    return this.prisma.db.organization.update({
      where: { id: org.id },
      data: {
        ...body,
        ministryRegisteredOn: toDate(body.ministryRegisteredOn),
        ministryPermitExpiresOn: toDate(body.ministryPermitExpiresOn),
      },
    });
  }
}

/** undefined = leave unchanged, null = clear, 'YYYY-MM-DD' = set. */
function toDate(value: string | null | undefined): Date | null | undefined {
  if (value === undefined || value === null) return value;
  return new Date(`${value}T00:00:00.000Z`);
}
