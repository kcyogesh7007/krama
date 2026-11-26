import { Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { NotificationType } from '../../generated/prisma/enums';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';

type Db = ScopedTx | PrismaService['db'];

export interface NewNotification {
  userId: string;
  type: NotificationType;
  /** One notification per user per key, so repeated scans never duplicate. */
  dedupeKey: string;
  data: Prisma.InputJsonObject;
  entityType: 'Case' | 'Enquiry';
  entityId: string;
}

/** In-app notifications for staff, and the source of the daily digest email. */
@Injectable()
export class NotificationsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Creates notifications, skipping any the user already has (same dedupe key). */
  async notify(items: NewNotification[], db: Db = this.prisma.db): Promise<number> {
    if (!items.length) return 0;
    const { count } = await db.notification.createMany({
      data: items.map((n) => ({ ...n, organizationId: tenantId() })),
      skipDuplicates: true,
    });
    return count;
  }

  /**
   * Who hears about a case: its counsellor, or the branch's managers if it has none (or the
   * counsellor is disabled). Owners are not notified per case; they see dashboards (Phase 5).
   */
  async caseRecipients(caseId: string, db: Db = this.prisma.db): Promise<string[]> {
    const c = await db.case.findFirst({
      where: { id: caseId },
      select: { branchId: true, counsellor: { select: { id: true, status: true } } },
    });
    if (!c) return [];
    if (c.counsellor?.status === 'ACTIVE') return [c.counsellor.id];
    const managers = await db.user.findMany({
      where: { branchId: c.branchId, role: 'BRANCH_MANAGER', status: 'ACTIVE' },
      select: { id: true },
    });
    return managers.map((m) => m.id);
  }

  async list(userId: string) {
    const [items, unread] = await Promise.all([
      this.prisma.db.notification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: {
          id: true,
          type: true,
          data: true,
          entityType: true,
          entityId: true,
          readAt: true,
          createdAt: true,
        },
      }),
      this.prisma.db.notification.count({ where: { userId, readAt: null } }),
    ]);
    return { items, unread };
  }

  async markRead(userId: string, id: string) {
    await this.prisma.db.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { ok: true };
  }

  async markAllRead(userId: string) {
    const { count } = await this.prisma.db.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { count };
  }
}
