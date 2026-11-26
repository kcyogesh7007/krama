import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type AgreementVariables,
  agreementBlocks,
  can,
  type createAgreementSchema,
  destinationName,
  formatPaisa,
  isTerminal,
  renderAgreementText,
  type updateAgreementSchema,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { randomToken, sha256 } from '../../common/crypto';
import { AppException, forbidden, notFound } from '../../common/errors';
import { tenantId } from '../../infra/context/request-context';
import { MailService } from '../../infra/mail/mail.service';
import { MailTemplates } from '../../infra/mail/templates';
import { adLong, bsLong } from '../../infra/pdf/format';
import { PdfService } from '../../infra/pdf/pdf.service';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import { StorageService, storageKeys } from '../../infra/storage/storage.service';
import { assertCanEditCase } from '../cases/case-access';
import { buildAgreementPdf, type OrgSnapshot } from './agreement-pdf';

type CreateData = z.output<typeof createAgreementSchema>;
type UpdateData = z.output<typeof updateAgreementSchema>;
type FeeItems = CreateData['feeItems'];

/** How long the student's acknowledgement link works. */
export const ACK_LINK_DAYS = 14;

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

export function studentFullName(s: {
  firstName: string;
  middleName: string | null;
  lastName: string;
}) {
  return [s.firstName, s.middleName, s.lastName].filter(Boolean).join(' ');
}

const conflict = (code: string, message: string, meta?: Record<string, unknown>) =>
  new AppException(HttpStatus.CONFLICT, code, message, undefined, meta);

const DETAIL_INCLUDE = {
  feeItems: { orderBy: { sortOrder: 'asc' as const } },
  template: { select: { id: true, name: true, version: true } },
  case: {
    select: {
      id: true,
      caseNumber: true,
      stage: true,
      branchId: true,
      counsellorId: true,
      destinationCountry: true,
      intakeYear: true,
      intakeMonth: true,
      studyLevel: true,
      student: {
        select: {
          id: true,
          firstName: true,
          middleName: true,
          lastName: true,
          email: true,
          phone: true,
          address: true,
        },
      },
    },
  },
} as const;

/**
 * Agreement lifecycle: DRAFT -> SENT -> ACKNOWLEDGED, or VOID from any of them.
 *  - DRAFT: fees and terms can be edited.
 *  - SENT: the text is rendered, the PDF is stored with its SHA-256, and the student gets a link.
 *    From here the content is frozen (also by a database trigger).
 *  - ACKNOWLEDGED: by the student through the link (later the portal), or by staff with a signed
 *    paper copy. Immutable. This is what opens the case's agreement gate.
 *  - VOID: to change anything after sending, void it and create a new version.
 */
@Injectable()
export class AgreementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly pdf: PdfService,
    private readonly storage: StorageService,
    private readonly mail: MailService,
    private readonly templates: MailTemplates,
  ) {}

  async get(id: string) {
    const found = await this.prisma.db.agreement.findFirst({
      where: { id, case: branchScope() },
      include: DETAIL_INCLUDE,
    });
    if (!found) throw notFound('Agreement');
    const { ackTokenHash, ...rest } = found;
    return { ...rest, linkActive: !!ackTokenHash };
  }

  async create(actor: AuthPrincipal, caseId: string, input: CreateData) {
    const c = await this.prisma.db.case.findFirst({
      where: { id: caseId, ...branchScope() },
      select: { id: true, stage: true, counsellorId: true },
    });
    if (!c) throw notFound('Case');
    assertCanEditCase(actor, c);
    if (isTerminal(c.stage)) {
      throw conflict('CASE_CLOSED', 'Reopen the case before creating an agreement');
    }

    const template = await this.prisma.db.agreementTemplate.findFirst({
      where: { id: input.templateId, isActive: true },
    });
    if (!template) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'TEMPLATE_INACTIVE',
        'Choose a current agreement template',
      );
    }

    const created = await this.prisma.transaction(async (tx) => {
      const live = await tx.agreement.findFirst({
        where: { caseId, status: { not: 'VOID' } },
        select: { id: true, status: true },
      });
      if (live) {
        throw conflict(
          'AGREEMENT_EXISTS',
          live.status === 'DRAFT'
            ? 'This case already has a draft agreement. Edit that one instead.'
            : 'This case already has an agreement. Void it first to issue a new version.',
          { agreementId: live.id },
        );
      }
      const previous = await tx.agreement.findFirst({
        where: { caseId },
        orderBy: { version: 'desc' },
        select: { id: true, version: true },
      });

      const agreement = await tx.agreement.create({
        data: {
          organizationId: tenantId(),
          caseId,
          templateId: template.id,
          version: (previous?.version ?? 0) + 1,
          supersedesId: previous?.id ?? null,
          totalFeePaisa: total(input.feeItems),
          refundPolicy: input.refundPolicy ?? template.defaultRefundPolicy,
          admissionConditions: input.admissionConditions ?? template.defaultAdmissionConditions,
          scholarshipTerms: input.scholarshipTerms ?? template.defaultScholarshipTerms,
          // Refreshed when sent; stored now because the column is required.
          orgSnapshot: (await this.orgSnapshot(tx, caseId)) as object,
        },
      });
      await this.writeFeeItems(tx, agreement.id, input.feeItems);
      return agreement;
    });
    return this.get(created.id);
  }

  async update(actor: AuthPrincipal, id: string, input: UpdateData) {
    const current = await this.get(id);
    assertCanEditCase(actor, current.case);
    if (current.status !== 'DRAFT') {
      throw conflict(
        'AGREEMENT_NOT_DRAFT',
        'Only draft agreements can be edited. Void it and create a new version.',
      );
    }
    await this.prisma.transaction(async (tx) => {
      const { feeItems, ...terms } = input;
      if (feeItems) {
        await tx.agreementFeeItem.deleteMany({ where: { agreementId: id } });
        await this.writeFeeItems(tx, id, feeItems);
      }
      const { count } = await tx.agreement.updateMany({
        where: { id, status: 'DRAFT' },
        data: { ...terms, ...(feeItems ? { totalFeePaisa: total(feeItems) } : {}) },
      });
      if (count !== 1) throw conflict('AGREEMENT_CHANGED', 'The agreement changed. Refresh.');
    });
    return this.get(id);
  }

  /**
   * Freezes the agreement: renders the text, stores the PDF and its hash, and emails the student
   * a single-use link. Refuses if the organisation's registration details are incomplete,
   * because the agreement must state them.
   */
  async send(actor: AuthPrincipal, id: string) {
    const a = await this.get(id);
    assertCanEditCase(actor, a.case);
    if (a.status !== 'DRAFT')
      throw conflict('AGREEMENT_NOT_DRAFT', 'This agreement was already sent');

    const template = await this.prisma.db.agreementTemplate.findFirst({
      where: { id: a.templateId },
      select: { body: true },
    });
    if (!template) throw notFound('Agreement template');

    const org = await this.orgSnapshot(this.prisma.db, a.caseId);
    const missing = [
      !org.ministryRegistrationNumber && 'ministryRegistrationNumber',
      !org.companyRegistrationNumber && 'companyRegistrationNumber',
      !org.panVatNumber && 'panVatNumber',
    ].filter((x): x is string => !!x);
    if (missing.length) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'ORG_DETAILS_INCOMPLETE',
        'Add your Ministry of Education registration number in Settings > Organisation before sending agreements',
        missing.map((field) => ({ field, messages: ['Required on agreements'] })),
      );
    }

    const sentAt = new Date();
    const student = a.case.student;
    const fullName = studentFullName(student);
    const vars: AgreementVariables = {
      'student.fullName': fullName,
      'student.phone': student.phone,
      'student.email': student.email ?? '',
      'student.address': student.address ?? '',
      'org.name': org.name,
      'org.legalName': org.legalName,
      'org.address': org.address,
      'org.companyRegistrationNumber': org.companyRegistrationNumber,
      'org.panVatNumber': org.panVatNumber,
      'org.ministryRegistrationNumber': org.ministryRegistrationNumber ?? '',
      'branch.name': org.branch.name,
      'branch.address': org.branch.address,
      'case.number': a.case.caseNumber,
      'case.destination': destinationName(a.case.destinationCountry),
      'case.intake': `${MONTHS[a.case.intakeMonth - 1]} ${a.case.intakeYear}`,
      'case.studyLevel': a.case.studyLevel ? titleCase(a.case.studyLevel) : '',
      'agreement.version': String(a.version),
      'agreement.date': adLong(sentAt),
      'agreement.dateBs': bsLong(sentAt),
      'agreement.totalFee': formatPaisa(a.totalFeePaisa),
    };
    const renderedBody = renderAgreementText(template.body, vars);

    const { buffer, sha256: pdfSha256 } = await this.pdf.render(
      buildAgreementPdf({
        org,
        caseNumber: a.case.caseNumber,
        version: a.version,
        sentAt,
        student: { fullName, phone: student.phone, email: student.email, address: student.address },
        blocks: agreementBlocks(renderedBody),
        feeItems: a.feeItems,
        totalFeePaisa: a.totalFeePaisa,
        admissionConditions: a.admissionConditions,
        scholarshipTerms: a.scholarshipTerms,
        refundPolicy: a.refundPolicy,
      }),
    );
    const pdfKey = storageKeys.agreementPdf(tenantId(), a.caseId, a.id, a.version);
    // Upload first: if the database update then fails, we only leave an unused object behind.
    await this.storage.put(pdfKey, buffer, 'application/pdf');

    const token = student.email ? randomToken() : null;
    const { count } = await this.prisma.db.agreement.updateMany({
      where: { id, status: 'DRAFT' },
      data: {
        status: 'SENT',
        sentAt,
        renderedBody,
        pdfKey,
        pdfSha256,
        orgSnapshot: org as object,
        ackTokenHash: token ? sha256(token) : null,
        ackTokenExpiresAt: token ? linkExpiry() : null,
      },
    });
    if (count !== 1) throw conflict('AGREEMENT_CHANGED', 'The agreement changed. Refresh.');

    if (token && student.email) await this.emailLink(student.email, student.firstName, a, token);
    return { ...(await this.get(id)), emailed: !!token };
  }

  /** A fresh link (the old one stops working). For lost emails or expired links. */
  async resendLink(actor: AuthPrincipal, id: string) {
    const a = await this.get(id);
    assertCanEditCase(actor, a.case);
    if (a.status !== 'SENT')
      throw conflict('AGREEMENT_NOT_SENT', 'Only sent agreements have a link');
    const email = a.case.student.email;
    if (!email) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'STUDENT_EMAIL_REQUIRED',
        "Add the student's email address, or record a signed paper copy instead",
      );
    }
    const token = randomToken();
    const { count } = await this.prisma.db.agreement.updateMany({
      where: { id, status: 'SENT' },
      data: { ackTokenHash: sha256(token), ackTokenExpiresAt: linkExpiry() },
    });
    if (count !== 1) throw conflict('AGREEMENT_CHANGED', 'The agreement changed. Refresh.');
    await this.emailLink(email, a.case.student.firstName, a, token);
    return { emailed: true };
  }

  /**
   * The student signed a printed copy in the office. Staff upload the scan as a
   * SIGNED_AGREEMENT document on the case, then record it here.
   */
  async acknowledgeWithSignedCopy(actor: AuthPrincipal, id: string, documentId: string) {
    const a = await this.get(id);
    assertCanEditCase(actor, a.case);
    if (a.status !== 'SENT') {
      throw conflict('AGREEMENT_NOT_SENT', 'Send the agreement before recording a signed copy');
    }
    const doc = await this.prisma.db.document.findFirst({
      where: {
        id: documentId,
        caseId: a.caseId,
        documentType: 'SIGNED_AGREEMENT',
        status: { in: ['UPLOADED', 'VERIFIED'] },
      },
      select: { fileKey: true },
    });
    if (!doc) {
      throw new AppException(
        HttpStatus.UNPROCESSABLE_ENTITY,
        'SIGNED_COPY_REQUIRED',
        'Upload the signed copy to this case as a "Signed service agreement" document first',
      );
    }
    const { count } = await this.prisma.db.agreement.updateMany({
      where: { id, status: 'SENT' },
      data: {
        status: 'ACKNOWLEDGED',
        acknowledgedAt: new Date(),
        acknowledgedByStudentId: a.case.student.id,
        acknowledgementMethod: 'SIGNED_COPY_UPLOAD',
        signedCopyKey: doc.fileKey,
        ackTokenHash: null,
        ackTokenExpiresAt: null,
      },
    });
    if (count !== 1) throw conflict('AGREEMENT_CHANGED', 'The agreement changed. Refresh.');
    return this.get(id);
  }

  /**
   * Voiding is the only change allowed after sending. If the case is already past AGREEMENT it
   * stays where it is, but the gate blocks every further move until a new version is acknowledged.
   */
  async void(actor: AuthPrincipal, id: string, reason: string) {
    const a = await this.get(id);
    assertCanEditCase(actor, a.case);
    if (a.status === 'VOID') throw conflict('AGREEMENT_VOID', 'This agreement is already void');
    if (a.status !== 'DRAFT' && !can(actor.role, 'agreement.void')) {
      throw forbidden('Only owners and branch managers can void a sent agreement');
    }
    const { count } = await this.prisma.db.agreement.updateMany({
      where: { id, status: a.status },
      data: {
        status: 'VOID',
        voidedAt: new Date(),
        voidReason: reason,
        // Kill the link too (only allowed to change before acknowledgement).
        ...(a.status === 'ACKNOWLEDGED' ? {} : { ackTokenHash: null, ackTokenExpiresAt: null }),
      },
    });
    if (count !== 1) throw conflict('AGREEMENT_CHANGED', 'The agreement changed. Refresh.');
    return this.get(id);
  }

  async pdfUrl(id: string) {
    const a = await this.get(id);
    if (!a.pdfKey)
      throw conflict('AGREEMENT_NOT_SENT', 'The PDF is created when the agreement is sent');
    return this.storage.presignDownload(a.pdfKey, {
      inline: true,
      fileName: `Agreement ${a.case.caseNumber} v${a.version}.pdf`,
    });
  }

  async signedCopyUrl(id: string) {
    const a = await this.get(id);
    if (!a.signedCopyKey) throw notFound('Signed copy');
    return this.storage.presignDownload(a.signedCopyKey, { inline: true });
  }

  // ───────────── helpers ─────────────

  private async writeFeeItems(tx: ScopedTx, agreementId: string, items: FeeItems) {
    await tx.agreementFeeItem.createMany({
      data: items.map((item, i) => ({
        organizationId: tenantId(),
        agreementId,
        label: item.label,
        amountPaisa: item.amountPaisa,
        refundable: item.refundable,
        sortOrder: i,
      })),
    });
  }

  private async orgSnapshot(
    db: ScopedTx | PrismaService['db'],
    caseId: string,
  ): Promise<OrgSnapshot> {
    const [org, c] = await Promise.all([
      db.organization.findFirstOrThrow({}),
      db.case.findFirstOrThrow({
        where: { id: caseId },
        select: { branch: { select: { name: true, address: true, phone: true } } },
      }),
    ]);
    return {
      name: org.name,
      legalName: org.legalName,
      companyRegistrationNumber: org.companyRegistrationNumber,
      panVatNumber: org.panVatNumber,
      isVatRegistered: org.isVatRegistered,
      ministryRegistrationNumber: org.ministryRegistrationNumber,
      ministryRegisteredOn: org.ministryRegisteredOn?.toISOString().slice(0, 10) ?? null,
      address: org.address,
      phone: org.phone,
      email: org.email,
      website: org.website,
      branch: c.branch,
    };
  }

  private async emailLink(
    to: string,
    firstName: string,
    a: { case: { caseNumber: string } },
    token: string,
  ) {
    const org = await this.prisma.db.organization.findFirstOrThrow({ select: { name: true } });
    await this.mail.send(
      this.templates.agreementToAcknowledge(to, {
        orgName: org.name,
        firstName,
        caseNumber: a.case.caseNumber,
        token,
        days: ACK_LINK_DAYS,
      }),
    );
  }
}

function total(items: FeeItems): number {
  return items.reduce((sum, i) => sum + i.amountPaisa, 0);
}

function linkExpiry(): Date {
  return new Date(Date.now() + ACK_LINK_DAYS * 86_400_000);
}

function titleCase(s: string): string {
  return s.charAt(0) + s.slice(1).toLowerCase();
}
