import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { publicEnquirySchema } from '@krama/shared';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators';
import { notFound } from '../../common/errors';
import { requestContext } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';

const slugSchema = z.string().regex(/^[a-z0-9-]{1,60}$/);

/**
 * The enquiry form each consultancy can link to or embed on its website.
 * Unauthenticated, so it's strictly limited: rate-limited, honeypot-protected, create-only,
 * and it reveals nothing beyond the organisation's name and branch names.
 */
@ApiTags('public')
@Public()
@Controller('public/forms')
export class PublicFormsController {
  constructor(private readonly prisma: PrismaService) {}

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get(':slug')
  async form(@Param('slug', { schema: slugSchema }) slug: string) {
    const org = await this.findOrg(slug);
    const branches = await requestContext.with(
      { organizationId: org.id, actorType: 'PUBLIC' },
      () =>
        this.prisma.db.branch.findMany({
          where: { archivedAt: null },
          select: { id: true, name: true },
          orderBy: [{ isHeadOffice: 'desc' }, { name: 'asc' }],
        }),
    );
    return { organizationName: org.name, branches };
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(HttpStatus.CREATED)
  @Post(':slug/enquiries')
  async submit(
    @Param('slug', { schema: slugSchema }) slug: string,
    @Body({ schema: publicEnquirySchema }) body: z.output<typeof publicEnquirySchema>,
  ): Promise<{ received: true }> {
    const org = await this.findOrg(slug);
    const { website: honeypot, branchId, ...fields } = body;
    // Bots fill every field. Answer exactly like a success so they don't adapt.
    if (honeypot) return { received: true };

    await requestContext.with({ organizationId: org.id, actorType: 'PUBLIC' }, async () => {
      const branch =
        (branchId &&
          (await this.prisma.db.branch.findFirst({
            where: { id: branchId, archivedAt: null },
            select: { id: true },
          }))) ||
        (await this.prisma.db.branch.findFirst({
          where: { isHeadOffice: true },
          select: { id: true },
        }));
      if (!branch) throw notFound('Form');

      await this.prisma.db.enquiry.create({
        data: { ...fields, organizationId: org.id, branchId: branch.id, source: 'PUBLIC_FORM' },
      });
    });
    return { received: true };
  }

  private async findOrg(slug: string) {
    // Unscoped: the slug is how we find the tenant in the first place.
    const org = await this.prisma.unscoped.organization.findUnique({
      where: { slug },
      select: { id: true, name: true, publicEnquiryFormEnabled: true },
    });
    if (!org || !org.publicEnquiryFormEnabled) throw notFound('Form');
    return org;
  }
}
