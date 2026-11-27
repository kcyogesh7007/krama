import { Injectable } from '@nestjs/common';
import type { listAuditQuerySchema } from '@krama/shared';
import type { z } from 'zod';
import { pageArgs, paginated } from '../../common/pagination';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { nepalMidnight } from './period';

type ListQuery = z.output<typeof listAuditQuerySchema>;

/** Read side of the audit log (owners only). Rows are written by the tenant extension. */
@Injectable()
export class AuditLogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(q: ListQuery) {
    const where = {
      AND: [
        q.entityType ? { entityType: q.entityType } : {},
        q.entityId ? { entityId: q.entityId } : {},
        q.actorUserId ? { actorUserId: q.actorUserId } : {},
        q.action ? { action: { startsWith: q.action } } : {},
        q.from ? { createdAt: { gte: nepalMidnight(q.from) } } : {},
        q.to ? { createdAt: { lt: nepalMidnight(q.to, 1) } } : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          action: true,
          entityType: true,
          entityId: true,
          actorType: true,
          actorStudentId: true,
          actorUser: { select: { id: true, name: true } },
          before: true,
          after: true,
          ip: true,
          createdAt: true,
        },
        ...pageArgs(q),
      }),
      this.prisma.db.auditLog.count({ where }),
    ]);
    return paginated(items, total, q);
  }
}
