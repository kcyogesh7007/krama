import { Injectable } from '@nestjs/common';
import { formatBs, isBsSupported } from '@krama/bs-date';
import { destinationName, type ExportKind } from '@krama/shared';
import { branchScope } from '../../common/auth/branch-scope';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { studentFullName } from '../agreements/agreements.service';
import { type Period, within } from '../reports/period';
import { type Cell, money, type Table, toCsv, toXlsx } from './table-writer';

const NEPAL_OFFSET = (5 * 60 + 45) * 60_000;
/** "2026-11-26" (date in Nepal) */
const ad = (d: Date | null | undefined) =>
  d ? new Date(d.getTime() + NEPAL_OFFSET).toISOString().slice(0, 10) : null;
/** "2083-08-10", or null outside the BS table */
const bs = (d: Date | null | undefined) => (d && isBsSupported(d) ? formatBs(d) : null);
/** Date-only columns are stored at UTC midnight. */
const dateOnly = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);

const METHOD: Record<string, string> = {
  BANK_TRANSFER: 'Bank transfer',
  ESEWA: 'eSewa',
  KHALTI: 'Khalti',
  FONEPAY: 'Fonepay',
  CONNECTIPS: 'connectIPS',
  CARD: 'Card',
};
const title = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, ' ');

export interface ExportFile {
  fileName: string;
  contentType: string;
  body: Buffer;
  rows: number;
}

/**
 * Compliance exports. Every run is written to the audit log (who, which report, which period,
 * how many rows) because these files contain student personal data.
 */
@Injectable()
export class ExportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async run(kind: ExportKind, format: 'csv' | 'xlsx', p: Period): Promise<ExportFile> {
    const tables =
      kind === 'student-data'
        ? [await this.studentData(p)]
        : kind === 'income-refunds'
          ? await this.incomeRefunds(p, format)
          : [await this.complaints(p)];

    const org = await this.prisma.db.organization.findFirstOrThrow({ select: { name: true } });
    const stem = `krama-${kind}-${p.label.replace(/[^A-Za-z0-9]+/g, '-').replace(/-$/, '')}`;
    const body =
      format === 'csv'
        ? toCsv(tables[0]!)
        : await toXlsx(tables, { title: `${org.name}: ${kind} (${p.label})`, creator: 'Krama' });
    const rows = tables[0]!.rows.length;

    await this.audit.record({
      action: 'export.run',
      entityType: 'Export',
      after: { kind, format, period: p.label, branchId: p.branchId ?? null, rows },
    });
    return {
      fileName: `${stem}.${format}`,
      contentType:
        format === 'csv'
          ? 'text/csv; charset=utf-8'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      body,
      rows,
    };
  }

  private branch(p: Period) {
    return { ...branchScope(), ...(p.branchId ? { branchId: p.branchId } : {}) };
  }

  /** Students whose cases were opened in the period, one row per case. */
  private async studentData(p: Period): Promise<Table> {
    const cases = await this.prisma.db.case.findMany({
      where: { ...this.branch(p), createdAt: within(p) },
      orderBy: { createdAt: 'asc' },
      select: {
        caseNumber: true,
        stage: true,
        destinationCountry: true,
        intakeYear: true,
        intakeMonth: true,
        studyLevel: true,
        createdAt: true,
        branch: { select: { name: true } },
        counsellor: { select: { name: true } },
        student: {
          select: {
            firstName: true,
            middleName: true,
            lastName: true,
            gender: true,
            dateOfBirth: true,
            phone: true,
            email: true,
            address: true,
            passportNumber: true,
            passportExpiry: true,
            guardianName: true,
          },
        },
        agreements: {
          where: { acknowledgedAt: { not: null } },
          orderBy: { version: 'desc' },
          take: 1,
          select: { acknowledgedAt: true, totalFeePaisa: true },
        },
        payments: { where: { voidedAt: null }, select: { amountPaisa: true } },
      },
    });
    return {
      name: 'Student data',
      columns: [
        { header: 'Case no.', key: 'caseNumber', width: 10 },
        { header: 'Student name', key: 'name', width: 26 },
        { header: 'Gender', key: 'gender', width: 9 },
        { header: 'Date of birth (AD)', key: 'dob', width: 13 },
        { header: 'Phone', key: 'phone', width: 16 },
        { header: 'Email', key: 'email', width: 26 },
        { header: 'Address', key: 'address', width: 26 },
        { header: 'Guardian', key: 'guardian', width: 20 },
        { header: 'Passport no.', key: 'passport', width: 13 },
        { header: 'Passport expiry', key: 'passportExpiry', width: 13 },
        { header: 'Destination', key: 'destination', width: 15 },
        { header: 'Study level', key: 'level', width: 12 },
        { header: 'Intake', key: 'intake', width: 9 },
        { header: 'Stage', key: 'stage', width: 13 },
        { header: 'Branch', key: 'branch', width: 14 },
        { header: 'Counsellor', key: 'counsellor', width: 18 },
        { header: 'Case opened (AD)', key: 'openedAd', width: 13 },
        { header: 'Case opened (BS)', key: 'openedBs', width: 13 },
        { header: 'Agreement acknowledged (AD)', key: 'ackAd', width: 14 },
        { header: 'Agreed fees (NPR)', key: 'fees', width: 14 },
        { header: 'Fees received (NPR)', key: 'received', width: 14 },
      ],
      rows: cases.map((c): Record<string, Cell> => ({
        caseNumber: c.caseNumber,
        name: studentFullName(c.student),
        gender: c.student.gender,
        dob: dateOnly(c.student.dateOfBirth),
        phone: c.student.phone,
        email: c.student.email,
        address: c.student.address,
        guardian: c.student.guardianName,
        passport: c.student.passportNumber,
        passportExpiry: dateOnly(c.student.passportExpiry),
        destination: destinationName(c.destinationCountry),
        level: c.studyLevel ? title(c.studyLevel) : null,
        intake: `${c.intakeYear}-${String(c.intakeMonth).padStart(2, '0')}`,
        stage: title(c.stage),
        branch: c.branch.name,
        counsellor: c.counsellor?.name ?? null,
        openedAd: ad(c.createdAt),
        openedBs: bs(c.createdAt),
        ackAd: ad(c.agreements[0]?.acknowledgedAt),
        fees: c.agreements[0] ? money(c.agreements[0].totalFeePaisa) : null,
        received: money(c.payments.reduce((s, x) => s + x.amountPaisa, 0)),
      })),
    };
  }

  /** Payments received and refunds paid in the period. XLSX adds a BS monthly summary. */
  private async incomeRefunds(p: Period, format: 'csv' | 'xlsx'): Promise<Table[]> {
    const branch = this.branch(p);
    const caseSelect = {
      caseNumber: true,
      student: { select: { firstName: true, middleName: true, lastName: true } },
    } as const;
    const [payments, refunds] = await Promise.all([
      this.prisma.db.payment.findMany({
        where: { ...branch, receivedAt: within(p) },
        orderBy: { receivedAt: 'asc' },
        select: {
          receiptNumber: true,
          receivedAt: true,
          method: true,
          referenceNumber: true,
          payerName: true,
          amountPaisa: true,
          voidedAt: true,
          voidReason: true,
          branch: { select: { name: true } },
          case: { select: caseSelect },
        },
      }),
      this.prisma.db.refund.findMany({
        where: { status: 'PAID', paidAt: within(p), case: branch },
        orderBy: { paidAt: 'asc' },
        select: {
          paidAt: true,
          method: true,
          referenceNumber: true,
          amountPaisa: true,
          reason: true,
          payment: { select: { receiptNumber: true } },
          case: { select: caseSelect },
        },
      }),
    ]);

    const valid = payments.filter((x) => !x.voidedAt);
    const received = valid.reduce((s, x) => s + x.amountPaisa, 0);
    const refunded = refunds.reduce((s, x) => s + x.amountPaisa, 0);

    if (format === 'csv') {
      // One ledger: payments positive, refunds negative.
      return [
        {
          name: 'Ledger',
          columns: [
            { header: 'Type', key: 'type' },
            { header: 'Date (AD)', key: 'ad' },
            { header: 'Date (BS)', key: 'bs' },
            { header: 'Receipt no.', key: 'receipt' },
            { header: 'Case no.', key: 'caseNumber' },
            { header: 'Student', key: 'student' },
            { header: 'Method', key: 'method' },
            { header: 'Reference', key: 'reference' },
            { header: 'Amount (NPR)', key: 'amount' },
            { header: 'Status', key: 'status' },
          ],
          rows: [
            ...payments.map((x) => ({
              type: 'Payment',
              ad: ad(x.receivedAt),
              bs: bs(x.receivedAt),
              receipt: x.receiptNumber,
              caseNumber: x.case.caseNumber,
              student: studentFullName(x.case.student),
              method: METHOD[x.method] ?? x.method,
              reference: x.referenceNumber,
              amount: money(x.amountPaisa),
              status: x.voidedAt ? `Void: ${x.voidReason}` : 'Received',
            })),
            ...refunds.map((r) => ({
              type: 'Refund',
              ad: ad(r.paidAt),
              bs: bs(r.paidAt),
              receipt: r.payment.receiptNumber,
              caseNumber: r.case.caseNumber,
              student: studentFullName(r.case.student),
              method: r.method ? (METHOD[r.method] ?? r.method) : null,
              reference: r.referenceNumber,
              amount: money(-r.amountPaisa),
              status: 'Paid out',
            })),
          ],
          totals: { type: 'Net (excluding void)', amount: money(received - refunded) },
        },
      ];
    }

    const months = new Map(
      p.months.map((m) => [m.key, { label: m.label, received: 0, refunded: 0 }]),
    );
    const monthOf = (d: Date) => {
      const key = bs(d)?.slice(0, 7);
      return key ? months.get(key) : undefined;
    };
    for (const x of valid) {
      const slot = monthOf(x.receivedAt);
      if (slot) slot.received += x.amountPaisa;
    }
    for (const r of refunds) {
      const slot = r.paidAt && monthOf(r.paidAt);
      if (slot) slot.refunded += r.amountPaisa;
    }

    return [
      {
        name: 'Summary by month',
        columns: [
          { header: 'Month (BS)', key: 'month', width: 16 },
          { header: 'Received (NPR)', key: 'received' },
          { header: 'Refunded (NPR)', key: 'refunded' },
          { header: 'Net (NPR)', key: 'net' },
        ],
        rows: [...months.values()].map((m) => ({
          month: m.label,
          received: money(m.received),
          refunded: money(m.refunded),
          net: money(m.received - m.refunded),
        })),
        totals: {
          month: 'Total',
          received: money(received),
          refunded: money(refunded),
          net: money(received - refunded),
        },
      },
      {
        name: 'Payments',
        columns: [
          { header: 'Receipt no.', key: 'receipt', width: 20 },
          { header: 'Date (AD)', key: 'ad', width: 12 },
          { header: 'Date (BS)', key: 'bs', width: 12 },
          { header: 'Case no.', key: 'caseNumber', width: 10 },
          { header: 'Student', key: 'student', width: 24 },
          { header: 'Paid by', key: 'payer', width: 18 },
          { header: 'Branch', key: 'branch', width: 14 },
          { header: 'Method', key: 'method', width: 13 },
          { header: 'Reference', key: 'reference', width: 20 },
          { header: 'Amount (NPR)', key: 'amount', width: 14 },
          { header: 'Status', key: 'status', width: 22 },
        ],
        rows: payments.map((x) => ({
          receipt: x.receiptNumber,
          ad: ad(x.receivedAt),
          bs: bs(x.receivedAt),
          caseNumber: x.case.caseNumber,
          student: studentFullName(x.case.student),
          payer: x.payerName,
          branch: x.branch.name,
          method: METHOD[x.method] ?? x.method,
          reference: x.referenceNumber,
          amount: money(x.amountPaisa),
          status: x.voidedAt ? `Void: ${x.voidReason}` : 'Received',
        })),
        totals: { receipt: 'Total (excluding void)', amount: money(received) },
      },
      {
        name: 'Refunds',
        columns: [
          { header: 'Paid (AD)', key: 'ad', width: 12 },
          { header: 'Paid (BS)', key: 'bs', width: 12 },
          { header: 'Case no.', key: 'caseNumber', width: 10 },
          { header: 'Student', key: 'student', width: 24 },
          { header: 'Original receipt', key: 'receipt', width: 20 },
          { header: 'Method', key: 'method', width: 13 },
          { header: 'Reference', key: 'reference', width: 20 },
          { header: 'Amount (NPR)', key: 'amount', width: 14 },
          { header: 'Reason', key: 'reason', width: 30 },
        ],
        rows: refunds.map((r) => ({
          ad: ad(r.paidAt),
          bs: bs(r.paidAt),
          caseNumber: r.case.caseNumber,
          student: studentFullName(r.case.student),
          receipt: r.payment.receiptNumber,
          method: r.method ? (METHOD[r.method] ?? r.method) : null,
          reference: r.referenceNumber,
          amount: money(r.amountPaisa),
          reason: r.reason,
        })),
        totals: { ad: 'Total', amount: money(refunded) },
      },
    ];
  }

  private async complaints(p: Period): Promise<Table> {
    const rows = await this.prisma.db.complaint.findMany({
      where: { ...this.branch(p), receivedAt: within(p) },
      orderBy: { receivedAt: 'asc' },
      select: {
        referenceNumber: true,
        receivedAt: true,
        complainantName: true,
        complainantContact: true,
        channel: true,
        category: true,
        description: true,
        status: true,
        resolution: true,
        resolvedAt: true,
        branch: { select: { name: true } },
        case: { select: { caseNumber: true } },
        assignedTo: { select: { name: true } },
      },
    });
    return {
      name: 'Complaints register',
      columns: [
        { header: 'Reference', key: 'ref', width: 18 },
        { header: 'Received (AD)', key: 'ad', width: 12 },
        { header: 'Received (BS)', key: 'bs', width: 12 },
        { header: 'Complainant', key: 'name', width: 22 },
        { header: 'Contact', key: 'contact', width: 18 },
        { header: 'Channel', key: 'channel', width: 14 },
        { header: 'Category', key: 'category', width: 16 },
        { header: 'Case no.', key: 'caseNumber', width: 10 },
        { header: 'Branch', key: 'branch', width: 14 },
        { header: 'Description', key: 'description', width: 40 },
        { header: 'Status', key: 'status', width: 12 },
        { header: 'Assigned to', key: 'assigned', width: 18 },
        { header: 'Resolution', key: 'resolution', width: 40 },
        { header: 'Resolved (AD)', key: 'resolvedAd', width: 12 },
      ],
      rows: rows.map((c) => ({
        ref: c.referenceNumber,
        ad: ad(c.receivedAt),
        bs: bs(c.receivedAt),
        name: c.complainantName,
        contact: c.complainantContact,
        channel: title(c.channel),
        category: title(c.category),
        caseNumber: c.case?.caseNumber ?? null,
        branch: c.branch.name,
        description: c.description,
        status: title(c.status),
        assigned: c.assignedTo?.name ?? null,
        resolution: c.resolution,
        resolvedAd: ad(c.resolvedAt),
      })),
    };
  }
}
