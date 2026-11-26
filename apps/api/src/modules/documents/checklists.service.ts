import { Injectable } from '@nestjs/common';
import type { checklistTemplateSchema } from '@krama/shared';
import type { z } from 'zod';
import { notFound } from '../../common/errors';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';

type ChecklistData = z.output<typeof checklistTemplateSchema>;

/** Per-destination document checklists. Applying one copies its items onto a case. */
@Injectable()
export class ChecklistsService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.db.checklistTemplate.findMany({
      where: { archivedAt: null },
      include: { _count: { select: { items: true } } },
      orderBy: [{ destinationCountry: 'asc' }, { name: 'asc' }],
    });
  }

  async get(id: string) {
    const found = await this.prisma.db.checklistTemplate.findFirst({
      where: { id },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!found) throw notFound('Checklist');
    return found;
  }

  async create(input: ChecklistData) {
    const id = await this.prisma.transaction(async (tx) => {
      const created = await tx.checklistTemplate.create({
        data: {
          organizationId: tenantId(),
          destinationCountry: input.destinationCountry,
          name: input.name,
        },
      });
      await this.writeItems(tx, created.id, input.items);
      return created.id;
    });
    return this.get(id);
  }

  /** Replaces the items. Cases that already used this checklist keep their own copy. */
  async update(id: string, input: ChecklistData) {
    await this.get(id);
    await this.prisma.transaction(async (tx) => {
      await tx.checklistTemplate.update({
        where: { id },
        data: { destinationCountry: input.destinationCountry, name: input.name },
      });
      await tx.checklistTemplateItem.deleteMany({ where: { checklistTemplateId: id } });
      await this.writeItems(tx, id, input.items);
    });
    return this.get(id);
  }

  async archive(id: string) {
    await this.get(id);
    await this.prisma.db.checklistTemplate.update({
      where: { id },
      data: { archivedAt: new Date() },
    });
    return { archived: true };
  }

  private writeItems(tx: ScopedTx, checklistTemplateId: string, items: ChecklistData['items']) {
    return tx.checklistTemplateItem.createMany({
      data: items.map((item, i) => ({
        organizationId: tenantId(),
        checklistTemplateId,
        ...item,
        sortOrder: i,
      })),
    });
  }
}
