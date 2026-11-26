import { HttpStatus, Injectable } from '@nestjs/common';
import { agreementBlocks, destinationName } from '@krama/shared';
import { sha256 } from '../../common/crypto';
import { AppException } from '../../common/errors';
import { requestContext } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { StorageService } from '../../infra/storage/storage.service';
import { NotificationsService } from '../reminders/notifications.service';
import type { OrgSnapshot } from './agreement-pdf';
import { studentFullName } from './agreements.service';

export interface AcknowledgementEvidence {
  fullName: string;
  ip: string | null;
  userAgent: string | null;
}

const invalidLink = () =>
  new AppException(
    HttpStatus.NOT_FOUND,
    'LINK_INVALID',
    'This link is no longer valid. It may have been used already, or replaced by a newer one. Ask your counsellor for a new link.',
  );

/** Lowercase, single spaces, no punctuation: "  Aarati  K. Gurung " -> "aarati k gurung". */
const normaliseName = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/**
 * The student's side of the agreement, reached through the emailed single-use link.
 * Phase 4's portal will call `acknowledgeAsStudent` with a portal session instead of a link.
 */
@Injectable()
export class AgreementAcknowledgementService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  /** Finds the agreement for a link and switches the request into that tenant, as the student. */
  private async resolve(token: string) {
    // Unscoped: the token is how we find the tenant in the first place (like invites).
    const found = await this.prisma.unscoped.agreement.findUnique({
      where: { ackTokenHash: sha256(token) },
      select: {
        id: true,
        organizationId: true,
        status: true,
        ackTokenExpiresAt: true,
        case: { select: { studentId: true } },
      },
    });
    if (!found || found.status !== 'SENT') throw invalidLink();
    if (!found.ackTokenExpiresAt || found.ackTokenExpiresAt < new Date()) {
      throw new AppException(
        HttpStatus.GONE,
        'LINK_EXPIRED',
        'This link has expired. Ask your counsellor to send a new one.',
      );
    }
    requestContext.set({
      organizationId: found.organizationId,
      actorType: 'STUDENT',
      studentId: found.case.studentId,
    });
    return found;
  }

  /** What the student sees before acknowledging. Nothing internal (notes, staff) is exposed. */
  async view(token: string) {
    const { id } = await this.resolve(token);
    return this.viewById(id);
  }

  /** The portal's version: any sent or acknowledged agreement on the student's own cases. */
  async viewForStudent(studentId: string, agreementId: string) {
    const found = await this.prisma.db.agreement.findFirst({
      where: { id: agreementId, status: { in: ['SENT', 'ACKNOWLEDGED'] }, case: { studentId } },
      select: { id: true },
    });
    if (!found) throw invalidLink();
    return this.viewById(found.id);
  }

  private async viewById(id: string) {
    const a = await this.prisma.db.agreement.findFirstOrThrow({
      where: { id },
      select: {
        id: true,
        status: true,
        acknowledgedAt: true,
        version: true,
        sentAt: true,
        ackTokenExpiresAt: true,
        totalFeePaisa: true,
        renderedBody: true,
        refundPolicy: true,
        admissionConditions: true,
        scholarshipTerms: true,
        orgSnapshot: true,
        pdfKey: true,
        pdfSha256: true,
        feeItems: {
          orderBy: { sortOrder: 'asc' },
          select: { label: true, amountPaisa: true, refundable: true },
        },
        case: {
          select: {
            caseNumber: true,
            destinationCountry: true,
            intakeYear: true,
            intakeMonth: true,
            student: { select: { firstName: true, middleName: true, lastName: true } },
          },
        },
      },
    });
    const org = a.orgSnapshot as unknown as OrgSnapshot;
    const pdf = a.pdfKey
      ? await this.storage.presignDownload(a.pdfKey, {
          inline: true,
          fileName: `Agreement ${a.case.caseNumber} v${a.version}.pdf`,
          expiresIn: 600,
        })
      : null;
    return {
      organization: {
        name: org.name,
        legalName: org.legalName,
        ministryRegistrationNumber: org.ministryRegistrationNumber,
        address: org.address,
      },
      student: { fullName: studentFullName(a.case.student) },
      caseNumber: a.case.caseNumber,
      destination: destinationName(a.case.destinationCountry),
      intakeYear: a.case.intakeYear,
      intakeMonth: a.case.intakeMonth,
      id: a.id,
      status: a.status,
      acknowledgedAt: a.acknowledgedAt,
      version: a.version,
      sentAt: a.sentAt,
      linkExpiresAt: a.ackTokenExpiresAt,
      totalFeePaisa: a.totalFeePaisa,
      feeItems: a.feeItems,
      blocks: agreementBlocks(a.renderedBody ?? ''),
      admissionConditions: a.admissionConditions,
      scholarshipTerms: a.scholarshipTerms,
      refundPolicy: a.refundPolicy,
      pdfUrl: pdf?.url ?? null,
      pdfSha256: a.pdfSha256,
    };
  }

  async acknowledgeWithLink(token: string, evidence: AcknowledgementEvidence) {
    const found = await this.resolve(token);
    return this.acknowledgeAsStudent(found.id, found.case.studentId, evidence, sha256(token));
  }

  /**
   * Records the acknowledgement with its evidence: typed name, time, IP, browser. The PDF hash
   * stored at sending proves which document was acknowledged. Call within the student's tenant.
   */
  async acknowledgeAsStudent(
    agreementId: string,
    studentId: string,
    evidence: AcknowledgementEvidence,
    tokenHash?: string,
  ) {
    const a = await this.prisma.db.agreement.findFirst({
      where: { id: agreementId, status: 'SENT', case: { studentId } },
      select: {
        id: true,
        case: {
          select: {
            id: true,
            caseNumber: true,
            student: { select: { firstName: true, middleName: true, lastName: true } },
          },
        },
      },
    });
    if (!a) throw invalidLink();

    const typed = normaliseName(evidence.fullName);
    const s = a.case.student;
    const accepted = new Set([
      normaliseName(studentFullName(s)),
      normaliseName(`${s.firstName} ${s.lastName}`),
    ]);
    if (!accepted.has(typed)) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'NAME_MISMATCH',
        'Type your full name exactly as it appears on the agreement',
        [{ field: 'fullName', messages: ['Does not match the name on the agreement'] }],
      );
    }

    const acknowledgedAt = new Date();
    const { count } = await this.prisma.db.agreement.updateMany({
      where: { id: a.id, status: 'SENT', ...(tokenHash ? { ackTokenHash: tokenHash } : {}) },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt,
        acknowledgedByStudentId: studentId,
        acknowledgementMethod: 'PORTAL',
        acknowledgedName: evidence.fullName.trim(),
        acknowledgedIp: evidence.ip,
        acknowledgedUserAgent: evidence.userAgent?.slice(0, 500) ?? null,
        ackTokenHash: null,
        ackTokenExpiresAt: null,
      },
    });
    if (count !== 1) throw invalidLink();

    const recipients = await this.notifications.caseRecipients(a.case.id);
    await this.notifications.notify(
      recipients.map((userId) => ({
        userId,
        type: 'AGREEMENT_ACKNOWLEDGED' as const,
        dedupeKey: `agreement-ack:${a.id}`,
        data: { name: `${s.firstName} ${s.lastName}`, caseNumber: a.case.caseNumber },
        entityType: 'Case' as const,
        entityId: a.case.id,
      })),
    );
    return { acknowledged: true, acknowledgedAt };
  }
}
