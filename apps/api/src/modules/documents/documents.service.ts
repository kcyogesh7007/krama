import { randomUUID } from 'node:crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  type createRequirementSchema,
  documentTypeLabel,
  type listDocumentsQuerySchema,
  type requestUploadSchema,
  UPLOAD_CONTENT_TYPES,
} from '@krama/shared';
import type { z } from 'zod';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { dateOnly } from '../../common/dates';
import { AppException, notFound } from '../../common/errors';
import { pageArgs, paginated } from '../../common/pagination';
import { tenantId } from '../../infra/context/request-context';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import { StorageService, storageKeys } from '../../infra/storage/storage.service';
import { assertCanEditCase } from '../cases/case-access';
import { NotificationsService } from '../reminders/notifications.service';

type UploadData = z.output<typeof requestUploadSchema>;
type RequirementData = z.output<typeof createRequirementSchema>;
type ListQuery = z.output<typeof listDocumentsQuerySchema>;
type Db = ScopedTx | PrismaService['db'];

/** Upload URLs are short: the browser starts the PUT immediately. */
const UPLOAD_URL_SECONDS = 300;

const DOCUMENT_SELECT = {
  id: true,
  caseId: true,
  requirementId: true,
  documentType: true,
  fileName: true,
  mimeType: true,
  sizeBytes: true,
  status: true,
  expiresOn: true,
  uploadedAt: true,
  verifiedAt: true,
  rejectionReason: true,
  createdAt: true,
  uploadedByUser: { select: { id: true, name: true } },
  uploadedByStudentId: true,
  verifiedBy: { select: { id: true, name: true } },
} as const;

const unprocessable = (code: string, message: string) =>
  new AppException(HttpStatus.UNPROCESSABLE_ENTITY, code, message);
const conflict = (code: string, message: string) =>
  new AppException(HttpStatus.CONFLICT, code, message);

/**
 * Uploads never pass through the API:
 *  1. `requestUpload` validates type and size, creates a PENDING document and returns a
 *     presigned PUT URL for a key the server chose (org/{org}/cases/{case}/documents/{id}).
 *  2. The browser PUTs the file straight to S3/R2.
 *  3. `confirm` checks with HEAD that the object exists with the declared size and type.
 * Downloads are presigned GET URLs that expire in 5 minutes.
 */
@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: StorageService,
    private readonly notifications: NotificationsService,
  ) {}

  /** The case's checklist with each requirement's documents, plus files not tied to one. */
  async forCase(caseId: string) {
    await this.findCase(caseId);
    const [requirements, other] = await Promise.all([
      this.prisma.db.documentRequirement.findMany({
        where: { caseId },
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
        include: {
          documents: {
            where: { status: { not: 'PENDING' } },
            orderBy: { createdAt: 'desc' },
            select: DOCUMENT_SELECT,
          },
        },
      }),
      this.prisma.db.document.findMany({
        where: { caseId, requirementId: null, status: { not: 'PENDING' } },
        orderBy: { createdAt: 'desc' },
        select: DOCUMENT_SELECT,
      }),
    ]);
    return { requirements, otherDocuments: other };
  }

  async applyChecklist(actor: AuthPrincipal, caseId: string, templateId: string) {
    const c = await this.findCase(caseId);
    assertCanEditCase(actor, c);
    const template = await this.prisma.db.checklistTemplate.findFirst({
      where: { id: templateId, archivedAt: null },
      include: { items: { orderBy: { sortOrder: 'asc' } } },
    });
    if (!template) throw notFound('Checklist');

    const last = await this.prisma.db.documentRequirement.aggregate({
      where: { caseId },
      _max: { sortOrder: true },
    });
    const start = (last._max.sortOrder ?? -1) + 1;
    // Items the case already has (same document type) are skipped.
    const { count } = await this.prisma.db.documentRequirement.createMany({
      data: template.items.map((item, i) => ({
        organizationId: tenantId(),
        caseId,
        documentType: item.documentType,
        label: item.label,
        description: item.description,
        required: item.required,
        requiresExpiry: item.requiresExpiry,
        requestFromStudent: item.requestFromStudent,
        sortOrder: start + i,
      })),
      skipDuplicates: true,
    });
    return { added: count };
  }

  async addRequirement(actor: AuthPrincipal, caseId: string, input: RequirementData) {
    const c = await this.findCase(caseId);
    assertCanEditCase(actor, c);
    const last = await this.prisma.db.documentRequirement.aggregate({
      where: { caseId },
      _max: { sortOrder: true },
    });
    return this.prisma.db.documentRequirement.create({
      data: {
        organizationId: tenantId(),
        caseId,
        ...input,
        dueAt: input.dueAt ? new Date(input.dueAt) : null,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
  }

  async removeRequirement(actor: AuthPrincipal, id: string) {
    const req = await this.prisma.db.documentRequirement.findFirst({
      where: { id, case: branchScope() },
      include: { case: { select: { counsellorId: true } } },
    });
    if (!req) throw notFound('Requirement');
    assertCanEditCase(actor, req.case);
    const files = await this.prisma.db.document.count({
      where: { requirementId: id, status: { not: 'PENDING' } },
    });
    if (files)
      throw conflict('REQUIREMENT_HAS_FILES', 'Remove is not possible: files were uploaded');
    await this.prisma.transaction(async (tx) => {
      await tx.document.deleteMany({ where: { requirementId: id } }); // abandoned PENDING uploads
      await tx.documentRequirement.delete({ where: { id } });
    });
    return { removed: true };
  }

  async requestUpload(actor: AuthPrincipal, caseId: string, input: UploadData) {
    const c = await this.findCase(caseId);
    assertCanEditCase(actor, c);

    let documentType = input.documentType;
    if (input.requirementId) {
      const req = await this.prisma.db.documentRequirement.findFirst({
        where: { id: input.requirementId, caseId },
        select: { documentType: true },
      });
      if (!req) throw notFound('Requirement');
      documentType = req.documentType;
    }
    return this.createUpload(
      caseId,
      { ...input, documentType },
      { uploadedByUserId: actor.userId },
    );
  }

  /** After the browser's PUT: verify the object really is there, as declared. */
  async confirm(actor: AuthPrincipal, id: string, expiresOn: string | null | undefined) {
    const doc = await this.find(id);
    assertCanEditCase(actor, doc.case);
    return this.finishUpload(doc, expiresOn);
  }

  // ───────────── student portal uploads ─────────────

  /**
   * Students can only upload for checklist lines marked "request from student" on their own
   * case, and not once the line is verified. Call inside the student's tenant context.
   */
  async requestStudentUpload(
    studentId: string,
    caseId: string,
    input: Omit<UploadData, 'documentType'> & { requirementId: string },
  ) {
    const req = await this.prisma.db.documentRequirement.findFirst({
      where: { id: input.requirementId, caseId, requestFromStudent: true, case: { studentId } },
      select: { documentType: true, status: true },
    });
    if (!req) throw notFound('Requirement');
    if (req.status === 'VERIFIED') {
      throw conflict('ALREADY_VERIFIED', 'This document is already verified');
    }
    return this.createUpload(
      caseId,
      { ...input, documentType: req.documentType },
      { uploadedByStudentId: studentId },
    );
  }

  async confirmStudentUpload(studentId: string, id: string, expiresOn: string | null | undefined) {
    const doc = await this.prisma.db.document.findFirst({
      where: { id, uploadedByStudentId: studentId, case: { studentId } },
      include: {
        case: { select: { counsellorId: true } },
        requirement: { select: { requiresExpiry: true } },
      },
    });
    if (!doc) throw notFound('Document');
    const done = await this.finishUpload(doc, expiresOn);

    // Tell the counsellor something arrived.
    const c = await this.prisma.db.case.findFirstOrThrow({
      where: { id: doc.caseId },
      select: { caseNumber: true, student: { select: { firstName: true, lastName: true } } },
    });
    const recipients = await this.notifications.caseRecipients(doc.caseId);
    await this.notifications.notify(
      recipients.map((userId) => ({
        userId,
        type: 'DOCUMENT_UPLOADED' as const,
        dedupeKey: `doc-uploaded:${doc.id}`,
        data: {
          name: `${c.student.firstName} ${c.student.lastName}`,
          caseNumber: c.caseNumber,
          document: documentTypeLabel(doc.documentType),
        },
        entityType: 'Case' as const,
        entityId: doc.caseId,
      })),
    );
    return done;
  }

  // ───────────── shared upload steps ─────────────

  private async createUpload(
    caseId: string,
    input: UploadData & { documentType: string },
    uploader: { uploadedByUserId: string } | { uploadedByStudentId: string },
  ) {
    const id = randomUUID();
    const fileKey = storageKeys.document(
      tenantId(),
      caseId,
      id,
      UPLOAD_CONTENT_TYPES[input.contentType],
    );
    const document = await this.prisma.db.document.create({
      data: {
        id,
        organizationId: tenantId(),
        caseId,
        requirementId: input.requirementId ?? null,
        documentType: input.documentType,
        fileKey,
        fileName: input.fileName,
        mimeType: input.contentType,
        sizeBytes: input.sizeBytes,
        ...uploader,
      },
      select: DOCUMENT_SELECT,
    });
    const upload = await this.storage.presignUpload(
      fileKey,
      { contentType: input.contentType, sizeBytes: input.sizeBytes },
      UPLOAD_URL_SECONDS,
    );
    return { document, upload };
  }

  private async finishUpload(
    doc: {
      id: string;
      status: string;
      fileKey: string;
      sizeBytes: number;
      mimeType: string;
      expiresOn: Date | null;
      requirementId: string | null;
      requirement: { requiresExpiry: boolean } | null;
    },
    expiresOn: string | null | undefined,
  ) {
    if (doc.status !== 'PENDING') {
      throw conflict('ALREADY_CONFIRMED', 'This upload was already confirmed');
    }
    const stored = await this.storage.head(doc.fileKey);
    if (!stored) {
      throw conflict('UPLOAD_NOT_FOUND', 'The file has not arrived yet. Try uploading again.');
    }
    if (
      stored.sizeBytes !== doc.sizeBytes ||
      (stored.contentType && stored.contentType !== doc.mimeType)
    ) {
      throw unprocessable('UPLOAD_MISMATCH', 'The uploaded file is not the one that was declared');
    }
    if (doc.requirement?.requiresExpiry && !expiresOn && !doc.expiresOn) {
      throw unprocessable('EXPIRY_REQUIRED', 'Enter the expiry date for this document');
    }

    await this.prisma.transaction(async (tx) => {
      await tx.document.update({
        where: { id: doc.id },
        data: {
          status: 'UPLOADED',
          uploadedAt: new Date(),
          ...(expiresOn ? { expiresOn: dateOnly(expiresOn) } : {}),
        },
      });
      await this.syncRequirement(tx, doc.requirementId);
    });
    return this.prisma.db.document.findFirstOrThrow({
      where: { id: doc.id },
      select: DOCUMENT_SELECT,
    });
  }

  async verify(actor: AuthPrincipal, id: string, expiresOn: string | null | undefined) {
    const doc = await this.find(id);
    if (doc.status !== 'UPLOADED' && doc.status !== 'REJECTED') {
      throw conflict('NOT_REVIEWABLE', 'Only uploaded documents can be verified');
    }
    if (doc.requirement?.requiresExpiry && !expiresOn && !doc.expiresOn) {
      throw unprocessable('EXPIRY_REQUIRED', 'Enter the expiry date for this document');
    }
    return this.review(id, doc.requirementId, {
      status: 'VERIFIED',
      verifiedById: actor.userId,
      verifiedAt: new Date(),
      rejectionReason: null,
      ...(expiresOn ? { expiresOn: dateOnly(expiresOn) } : {}),
    });
  }

  async reject(actor: AuthPrincipal, id: string, reason: string) {
    const doc = await this.find(id);
    if (doc.status !== 'UPLOADED' && doc.status !== 'VERIFIED') {
      throw conflict('NOT_REVIEWABLE', 'Only uploaded documents can be rejected');
    }
    return this.review(id, doc.requirementId, {
      status: 'REJECTED',
      verifiedById: actor.userId,
      verifiedAt: new Date(),
      rejectionReason: reason,
    });
  }

  async downloadUrl(id: string) {
    const doc = await this.find(id);
    if (doc.status === 'PENDING') throw notFound('Document');
    return this.storage.presignDownload(doc.fileKey, { fileName: doc.fileName, inline: true });
  }

  /** The documents queue: awaiting verification, or expiring soon. */
  async list(q: ListQuery) {
    const today = new Date(new Date().toISOString().slice(0, 10));
    const where = {
      AND: [
        { case: branchScope() },
        q.branchId ? { case: { branchId: q.branchId } } : {},
        q.status ? { status: q.status } : { status: { not: 'PENDING' as const } },
        q.expiringWithinDays
          ? {
              status: { in: ['UPLOADED' as const, 'VERIFIED' as const] },
              expiresOn: {
                gte: today,
                lte: new Date(today.getTime() + q.expiringWithinDays * 86_400_000),
              },
            }
          : {},
      ],
    };
    const [items, total] = await Promise.all([
      this.prisma.db.document.findMany({
        where,
        select: {
          ...DOCUMENT_SELECT,
          case: {
            select: {
              id: true,
              caseNumber: true,
              student: { select: { id: true, firstName: true, lastName: true } },
            },
          },
        },
        orderBy: q.expiringWithinDays ? { expiresOn: 'asc' } : { uploadedAt: 'asc' },
        ...pageArgs(q),
      }),
      this.prisma.db.document.count({ where }),
    ]);
    return paginated(items, total, q);
  }

  // ───────────── helpers ─────────────

  private async findCase(caseId: string) {
    const c = await this.prisma.db.case.findFirst({
      where: { id: caseId, ...branchScope() },
      select: { id: true, counsellorId: true },
    });
    if (!c) throw notFound('Case');
    return c;
  }

  private async find(id: string) {
    const doc = await this.prisma.db.document.findFirst({
      where: { id, case: branchScope() },
      include: {
        case: { select: { counsellorId: true } },
        requirement: { select: { requiresExpiry: true } },
      },
    });
    if (!doc) throw notFound('Document');
    return doc;
  }

  private async review(
    id: string,
    requirementId: string | null,
    data: Parameters<ScopedTx['document']['update']>[0]['data'],
  ) {
    await this.prisma.transaction(async (tx) => {
      await tx.document.update({ where: { id }, data });
      await this.syncRequirement(tx, requirementId);
    });
    return this.prisma.db.document.findFirstOrThrow({ where: { id }, select: DOCUMENT_SELECT });
  }

  /** A requirement shows the status of its most recent file (or PENDING if there is none). */
  private async syncRequirement(db: Db, requirementId: string | null) {
    if (!requirementId) return;
    const latest = await db.document.findFirst({
      where: { requirementId, status: { not: 'PENDING' } },
      orderBy: { createdAt: 'desc' },
      select: { status: true },
    });
    await db.documentRequirement.update({
      where: { id: requirementId },
      data: { status: latest?.status ?? 'PENDING' },
    });
  }
}
