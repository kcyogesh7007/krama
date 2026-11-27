import { Injectable } from '@nestjs/common';
import { bsMonthKey } from '@krama/bs-date';
import { CASE_STAGES, destinationName } from '@krama/shared';
import { branchScope } from '../../common/auth/branch-scope';
import { PrismaService } from '../../infra/prisma/prisma.service';
import { type Period, within } from './period';

const WON = new Set(['DEPARTED', 'CLOSED_WON']);
const LOST = new Set(['CLOSED_LOST', 'VISA_REFUSED']);

interface Funnel {
  enquiries: number;
  converted: number;
  cases: number;
  signed: number;
  won: number;
  lost: number;
}
const emptyFunnel = (): Funnel => ({
  enquiries: 0,
  converted: 0,
  cases: 0,
  signed: 0,
  won: 0,
  lost: 0,
});

/**
 * The owner dashboard. Everything goes through the tenant-scoped client (no raw SQL needed at
 * this size); branch managers automatically see only their branch via branchScope().
 *
 * Definitions (shown in the UI too):
 *  - signed: the case has an acknowledged agreement
 *  - won: reached DEPARTED (or closed as won)
 *  - lost: closed as lost or visa refused
 */
@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  async dashboard(p: Period) {
    const db = this.prisma.db;
    const branch = { ...branchScope(), ...(p.branchId ? { branchId: p.branchId } : {}) };
    const period = within(p);

    const [stages, enquiries, cases, wonEvents, payments, refunds, complaintsOpen, complaintsIn] =
      await Promise.all([
        db.case.groupBy({ by: ['stage'], where: branch, _count: { _all: true } }),
        db.enquiry.findMany({
          where: { ...branch, createdAt: period },
          select: {
            status: true,
            branchId: true,
            assignedToId: true,
            branch: { select: { name: true } },
            assignedTo: { select: { name: true } },
          },
        }),
        db.case.findMany({
          where: { ...branch, createdAt: period },
          select: {
            stage: true,
            destinationCountry: true,
            branchId: true,
            counsellorId: true,
            branch: { select: { name: true } },
            counsellor: { select: { name: true } },
            agreements: { where: { acknowledgedAt: { not: null } }, select: { id: true }, take: 1 },
          },
        }),
        db.caseStageEvent.groupBy({
          by: ['toStage'],
          where: {
            createdAt: period,
            toStage: { in: ['DEPARTED', 'CLOSED_WON', 'CLOSED_LOST', 'VISA_REFUSED'] },
            case: branch,
          },
          _count: { _all: true },
        }),
        db.payment.findMany({
          where: { ...branch, voidedAt: null, receivedAt: period },
          select: { amountPaisa: true, receivedAt: true },
        }),
        db.refund.findMany({
          where: { status: 'PAID', paidAt: period, case: branch },
          select: { amountPaisa: true, paidAt: true },
        }),
        db.complaint.count({ where: { ...branch, status: { in: ['OPEN', 'IN_PROGRESS'] } } }),
        db.complaint.groupBy({
          by: ['category'],
          where: { ...branch, receivedAt: period },
          _count: { _all: true },
        }),
      ]);

    // Funnels by counsellor, branch and destination.
    const byCounsellor = new Map<string, Funnel & { name: string }>();
    const byBranch = new Map<string, Funnel & { name: string }>();
    const byDestination = new Map<string, Funnel & { name: string }>();
    const bucket = <T extends Funnel & { name: string }>(
      m: Map<string, T>,
      id: string,
      name: string,
    ) => {
      if (!m.has(id)) m.set(id, { ...emptyFunnel(), name } as T);
      return m.get(id)!;
    };
    for (const e of enquiries) {
      const groups = [
        bucket(byBranch, e.branchId, e.branch.name),
        bucket(byCounsellor, e.assignedToId ?? 'none', e.assignedTo?.name ?? ''),
      ];
      for (const g of groups) {
        g.enquiries += 1;
        if (e.status === 'CONVERTED') g.converted += 1;
      }
    }
    for (const c of cases) {
      const groups = [
        bucket(byBranch, c.branchId, c.branch.name),
        bucket(byCounsellor, c.counsellorId ?? 'none', c.counsellor?.name ?? ''),
        bucket(byDestination, c.destinationCountry, destinationName(c.destinationCountry)),
      ];
      for (const g of groups) {
        g.cases += 1;
        if (c.agreements.length) g.signed += 1;
        if (WON.has(c.stage)) g.won += 1;
        if (LOST.has(c.stage)) g.lost += 1;
      }
    }
    const rows = (m: Map<string, Funnel & { name: string }>) =>
      [...m.entries()]
        .map(([id, f]) => ({ id: id === 'none' ? null : id, ...f }))
        .sort((a, b) => b.cases - a.cases || b.enquiries - a.enquiries);

    // Money by BS month.
    const money = new Map(p.months.map((m) => [m.key, { received: 0, refunded: 0 }]));
    for (const pay of payments) {
      const slot = money.get(bsMonthKey(pay.receivedAt));
      if (slot) slot.received += pay.amountPaisa;
    }
    for (const r of refunds) {
      const slot = r.paidAt && money.get(bsMonthKey(r.paidAt));
      if (slot) slot.refunded += r.amountPaisa;
    }
    const receivedPaisa = payments.reduce((s, x) => s + x.amountPaisa, 0);
    const refundedPaisa = refunds.reduce((s, x) => s + x.amountPaisa, 0);

    const stageCount = new Map(stages.map((s) => [s.stage, s._count._all]));
    const outcome = new Map(wonEvents.map((e) => [e.toStage, e._count._all]));

    return {
      period: { label: p.label, start: p.start, end: p.end },
      casesByStage: CASE_STAGES.map((stage) => ({ stage, count: stageCount.get(stage) ?? 0 })),
      totals: {
        newEnquiries: enquiries.length,
        convertedEnquiries: enquiries.filter((e) => e.status === 'CONVERTED').length,
        newCases: cases.length,
        departed: outcome.get('DEPARTED') ?? 0,
        visaRefused: outcome.get('VISA_REFUSED') ?? 0,
        lost: outcome.get('CLOSED_LOST') ?? 0,
        receivedPaisa,
        refundedPaisa,
        netPaisa: receivedPaisa - refundedPaisa,
        outstandingPaisa: await this.outstanding(branch),
        openComplaints: complaintsOpen,
        complaintsReceived: complaintsIn.reduce((s, c) => s + c._count._all, 0),
      },
      conversion: {
        byCounsellor: rows(byCounsellor),
        byBranch: rows(byBranch),
        byDestination: rows(byDestination),
      },
      moneyByMonth: p.months.map((m) => ({
        month: m.key,
        label: m.label,
        receivedPaisa: money.get(m.key)!.received,
        refundedPaisa: money.get(m.key)!.refunded,
      })),
      complaintsByCategory: complaintsIn.map((c) => ({
        category: c.category,
        count: c._count._all,
      })),
    };
  }

  /** Still owed today across all acknowledged agreements (each case floored at zero). */
  private async outstanding(branch: { branchId?: string }) {
    const db = this.prisma.db;
    const [agreements, paid, refunded] = await Promise.all([
      db.agreement.findMany({
        where: { status: 'ACKNOWLEDGED', case: branch },
        select: { caseId: true, totalFeePaisa: true },
      }),
      db.payment.groupBy({
        by: ['caseId'],
        where: { ...branch, voidedAt: null },
        _sum: { amountPaisa: true },
      }),
      db.refund.groupBy({
        by: ['caseId'],
        where: { status: 'PAID', case: branch },
        _sum: { amountPaisa: true },
      }),
    ]);
    const paidBy = new Map(paid.map((r) => [r.caseId, r._sum.amountPaisa ?? 0]));
    const refundedBy = new Map(refunded.map((r) => [r.caseId, r._sum.amountPaisa ?? 0]));
    return agreements.reduce((sum, a) => {
      const net = (paidBy.get(a.caseId) ?? 0) - (refundedBy.get(a.caseId) ?? 0);
      return sum + Math.max(0, a.totalFeePaisa - net);
    }, 0);
  }
}
