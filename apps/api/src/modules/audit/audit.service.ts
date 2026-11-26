import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { requestContext } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';

/**
 * Data changes are audited automatically by the tenant Prisma extension.
 * Use this for events that are not row changes: logins, logouts, exports, failed access.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(event: {
    action: string;
    entityType: string;
    entityId?: string | null;
    after?: Prisma.InputJsonValue;
  }): Promise<void> {
    const ctx = requestContext.get();
    await this.prisma.db.auditLog.create({
      data: {
        organizationId: ctx?.organizationId as string, // the extension verifies/stamps this
        actorType: ctx?.actorType ?? 'SYSTEM',
        actorUserId: ctx?.userId ?? null,
        actorStudentId: ctx?.studentId ?? null,
        action: event.action,
        entityType: event.entityType,
        entityId: event.entityId ?? null,
        after: event.after,
        ip: ctx?.ip ?? null,
        userAgent: ctx?.userAgent ?? null,
        requestId: ctx?.requestId ?? null,
      },
    });
  }
}
