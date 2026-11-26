import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { agreementTemplateSchema } from '@krama/shared';
import type { z } from 'zod';
import { notFound } from '../../common/errors';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';

type TemplateData = z.output<typeof agreementTemplateSchema>;

const LIST_SELECT = {
  id: true,
  key: true,
  version: true,
  name: true,
  createdAt: true,
  _count: { select: { agreements: true } },
} as const;

/**
 * Templates are versioned: "editing" creates version n+1 with the same key, and only the latest
 * version of each key can be used for new agreements. Agreements keep pointing at the version
 * they were made from, so history stays accurate.
 */
@Injectable()
export class AgreementTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  /** Latest active version of each template. */
  list() {
    return this.prisma.db.agreementTemplate.findMany({
      where: { isActive: true },
      select: LIST_SELECT,
      orderBy: { name: 'asc' },
    });
  }

  async get(id: string) {
    const found = await this.prisma.db.agreementTemplate.findFirst({ where: { id } });
    if (!found) throw notFound('Agreement template');
    return found;
  }

  create(input: TemplateData) {
    const slug = input.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40);
    return this.prisma.db.agreementTemplate.create({
      data: {
        organizationId: tenantId(),
        key: `${slug || 'template'}-${randomBytes(3).toString('hex')}`,
        version: 1,
        ...input,
      },
      select: LIST_SELECT,
    });
  }

  async newVersion(id: string, input: TemplateData) {
    const current = await this.get(id);
    return this.prisma.transaction(async (tx) => {
      const latest = await tx.agreementTemplate.findFirst({
        where: { key: current.key },
        orderBy: { version: 'desc' },
        select: { version: true },
      });
      await tx.agreementTemplate.updateMany({
        where: { key: current.key, isActive: true },
        data: { isActive: false },
      });
      return tx.agreementTemplate.create({
        data: {
          organizationId: tenantId(),
          key: current.key,
          version: (latest?.version ?? current.version) + 1,
          ...input,
        },
        select: LIST_SELECT,
      });
    });
  }

  async archive(id: string) {
    const current = await this.get(id);
    await this.prisma.db.agreementTemplate.updateMany({
      where: { key: current.key, isActive: true },
      data: { isActive: false },
    });
    return { archived: true };
  }
}
