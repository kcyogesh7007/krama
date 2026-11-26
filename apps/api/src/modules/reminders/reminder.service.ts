import { Injectable, Logger } from '@nestjs/common';
import { documentTypeLabel, TERMINAL_STAGES } from '@krama/shared';
import { requestContext } from '../../infra/context/request-context';
import { MailService } from '../../infra/mail/mail.service';
import { MailTemplates } from '../../infra/mail/templates';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { type NewNotification, NotificationsService } from './notifications.service';

const DAY = 86_400_000;
const NEPAL_OFFSET = (5 * 60 + 45) * 60_000;
/** Documents expiring within this many days are flagged. */
export const EXPIRY_WINDOW_DAYS = 30;

const STAGE_LABEL = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');
const fullName = (s: { firstName: string; lastName: string }) => `${s.firstName} ${s.lastName}`;
const ymd = (d: Date) => d.toISOString().slice(0, 10);

/** The end of today in Nepal, as a UTC instant. */
function endOfNepalDay(now: Date): Date {
  const local = new Date(now.getTime() + NEPAL_OFFSET);
  const midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + 1);
  return new Date(midnight - NEPAL_OFFSET);
}

export interface ScanResult {
  organizations: number;
  created: number;
}

/**
 * The reminder rules. Runs per organisation inside its own tenant context (actor SYSTEM), so the
 * tenant extension scopes every query exactly as it does for HTTP requests.
 *
 *  - follow-ups due today or overdue        -> the enquiry's owner
 *  - documents expiring within 30 days       -> the case's counsellor (or branch managers)
 *  - cases in one stage > staleCaseDays      -> the case's counsellor (or branch managers)
 *
 * Called by the BullMQ processor (hourly scan, 07:00 Nepal digest) and directly by tests.
 */
@Injectable()
export class ReminderService {
  private readonly logger = new Logger('Reminders');

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
  ) {}

  /** Every organisation's id. Unscoped on purpose: this is the one cross-tenant loop. */
  private organizations() {
    return this.prisma.unscoped.organization.findMany({
      select: { id: true, name: true, staleCaseDays: true },
    });
  }

  private inTenant<T>(organizationId: string, fn: () => Promise<T>): Promise<T> {
    return requestContext.run({ actorType: 'SYSTEM', organizationId }, fn);
  }

  async runScan(now = new Date()): Promise<ScanResult> {
    const orgs = await this.organizations();
    let created = 0;
    for (const org of orgs) {
      try {
        created += await this.inTenant(org.id, () => this.scanOrganization(org.staleCaseDays, now));
      } catch (err) {
        // One organisation's bad data must not stop everyone else's reminders.
        this.logger.error(`Reminder scan failed for an organisation: ${(err as Error).name}`);
      }
    }
    return { organizations: orgs.length, created };
  }

  async scanOrganization(staleCaseDays: number, now = new Date()): Promise<number> {
    const db = this.prisma.db;
    const items: NewNotification[] = [];

    // Follow-ups due by the end of today (Nepal), on enquiries still in play.
    const followUps = await db.enquiryFollowUp.findMany({
      where: {
        completedAt: null,
        dueAt: { lte: endOfNepalDay(now) },
        enquiry: { status: { notIn: ['CONVERTED', 'LOST'] } },
      },
      select: {
        id: true,
        dueAt: true,
        userId: true,
        enquiry: { select: { id: true, fullName: true, assignedToId: true } },
      },
    });
    for (const f of followUps) {
      items.push({
        userId: f.enquiry.assignedToId ?? f.userId,
        type: 'FOLLOW_UP_DUE',
        dedupeKey: `follow-up:${f.id}`,
        data: { name: f.enquiry.fullName, dueAt: f.dueAt.toISOString() },
        entityType: 'Enquiry',
        entityId: f.enquiry.id,
      });
    }

    const openCase = { stage: { notIn: [...TERMINAL_STAGES] } };

    // Documents expiring soon (or already expired) on open cases.
    const today = new Date(`${ymd(new Date(now.getTime() + NEPAL_OFFSET))}T00:00:00Z`);
    const docs = await db.document.findMany({
      where: {
        status: { in: ['UPLOADED', 'VERIFIED'] },
        expiresOn: { lte: new Date(today.getTime() + EXPIRY_WINDOW_DAYS * DAY) },
        case: openCase,
      },
      select: {
        id: true,
        documentType: true,
        expiresOn: true,
        case: {
          select: {
            id: true,
            caseNumber: true,
            student: { select: { firstName: true, lastName: true } },
          },
        },
      },
    });

    // Cases sitting in one stage too long.
    const stuck = await db.case.findMany({
      where: { ...openCase, stageEnteredAt: { lt: new Date(now.getTime() - staleCaseDays * DAY) } },
      select: {
        id: true,
        caseNumber: true,
        stage: true,
        stageEnteredAt: true,
        student: { select: { firstName: true, lastName: true } },
      },
    });

    const recipients = new Map<string, string[]>();
    const recipientsFor = async (caseId: string) => {
      if (!recipients.has(caseId))
        recipients.set(caseId, await this.notifications.caseRecipients(caseId));
      return recipients.get(caseId)!;
    };

    for (const d of docs) {
      for (const userId of await recipientsFor(d.case.id)) {
        items.push({
          userId,
          type: 'DOCUMENT_EXPIRING',
          dedupeKey: `doc-expiring:${d.id}:${ymd(d.expiresOn!)}`,
          data: {
            name: fullName(d.case.student),
            caseNumber: d.case.caseNumber,
            document: documentTypeLabel(d.documentType),
            expiresOn: ymd(d.expiresOn!),
          },
          entityType: 'Case',
          entityId: d.case.id,
        });
      }
    }
    for (const c of stuck) {
      const days = Math.floor((now.getTime() - c.stageEnteredAt.getTime()) / DAY);
      for (const userId of await recipientsFor(c.id)) {
        items.push({
          userId,
          type: 'CASE_STUCK',
          // A new key each time the case enters a stage, so it can be flagged again later.
          dedupeKey: `case-stuck:${c.id}:${c.stage}:${c.stageEnteredAt.toISOString()}`,
          data: { name: fullName(c.student), caseNumber: c.caseNumber, stage: c.stage, days },
          entityType: 'Case',
          entityId: c.id,
        });
      }
    }

    // Only active staff get notified.
    const active = new Set(
      (
        await db.user.findMany({
          where: { id: { in: [...new Set(items.map((i) => i.userId))] }, status: 'ACTIVE' },
          select: { id: true },
        })
      ).map((u) => u.id),
    );
    return this.notifications.notify(items.filter((i) => active.has(i.userId)));
  }

  /**
   * One email per person with everything new since their last digest. Read-and-done items are
   * left out; everything is marked as digested so tomorrow starts fresh.
   */
  async sendDigests(now = new Date()): Promise<{ emails: number }> {
    let emails = 0;
    for (const org of await this.organizations()) {
      try {
        emails += await this.inTenant(org.id, () => this.digestOrganization(org.name, now));
      } catch (err) {
        this.logger.error(`Digest failed for an organisation: ${(err as Error).name}`);
      }
    }
    return { emails };
  }

  private async digestOrganization(orgName: string, now: Date): Promise<number> {
    const db = this.prisma.db;
    const pending = await db.notification.findMany({
      where: { digestedAt: null, createdAt: { lte: now } },
      orderBy: { createdAt: 'asc' },
      select: {
        id: true,
        type: true,
        data: true,
        readAt: true,
        user: { select: { id: true, email: true, name: true, status: true } },
      },
    });
    const byUser = new Map<string, typeof pending>();
    for (const n of pending) byUser.set(n.user.id, [...(byUser.get(n.user.id) ?? []), n]);

    let sent = 0;
    for (const items of byUser.values()) {
      const user = items[0]!.user;
      const unread = items.filter((n) => !n.readAt);
      if (user.status === 'ACTIVE' && unread.length) {
        await this.mail.send(
          this.templates.dailyDigest(user.email, {
            name: user.name,
            orgName,
            lines: unread.map((n) => describe(n.type, n.data as Record<string, string | number>)),
          }),
        );
        sent += 1;
      }
      await db.notification.updateMany({
        where: { id: { in: items.map((n) => n.id) } },
        data: { digestedAt: now },
      });
    }
    return sent;
  }
}

/** One line of the digest email. (The web app renders the same data through i18n keys.) */
export function describe(type: string, d: Record<string, string | number>): string {
  switch (type) {
    case 'FOLLOW_UP_DUE':
      return `Follow up with ${d.name} (due ${String(d.dueAt).slice(0, 10)})`;
    case 'DOCUMENT_EXPIRING':
      return `${d.name} (${d.caseNumber}): ${d.document} expires ${d.expiresOn}`;
    case 'CASE_STUCK':
      return `${d.name} (${d.caseNumber}) has been in ${STAGE_LABEL(String(d.stage))} for ${d.days} days`;
    case 'AGREEMENT_ACKNOWLEDGED':
      return `${d.name} (${d.caseNumber}) acknowledged their agreement`;
    case 'DOCUMENT_UPLOADED':
      return `${d.name} (${d.caseNumber}) uploaded ${d.document}`;
    default:
      return type;
  }
}
