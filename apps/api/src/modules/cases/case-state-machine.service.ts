import { HttpStatus, Injectable } from '@nestjs/common';
import {
  can,
  type CaseStage,
  decideTransition,
  listTransitions,
  type TransitionBlockCode,
  type TransitionOption,
} from '@krama/shared';
import { branchScope } from '../../common/auth/branch-scope';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException, notFound } from '../../common/errors';
import { PrismaService } from '../../infra/prisma/prisma.service';
import type { ScopedTx } from '../../infra/prisma/tenant.extension';
import { assertCanEditCase } from './case-access';

const STATUS_FOR: Record<TransitionBlockCode, HttpStatus> = {
  SAME_STAGE: HttpStatus.CONFLICT,
  TRANSITION_NOT_ALLOWED: HttpStatus.CONFLICT,
  PERMISSION_REQUIRED: HttpStatus.FORBIDDEN,
  AGREEMENT_NOT_ACKNOWLEDGED: HttpStatus.CONFLICT,
  NOTE_REQUIRED: HttpStatus.BAD_REQUEST,
};

/**
 * The ONLY code that changes `Case.stage`. Controllers and other services call this.
 *
 * The rules themselves live in @krama/shared (stages.ts) so the UI can explain them; this
 * service adds what only the server can know: the case's real current stage, whether an
 * agreement is actually acknowledged in the database, and who is asking.
 */
@Injectable()
export class CaseStateMachineService {
  constructor(private readonly prisma: PrismaService) {}

  async transition(actor: AuthPrincipal, caseId: string, to: CaseStage, note: string | null) {
    return this.prisma.transaction(async (tx) => {
      const current = await tx.case.findFirst({
        where: { id: caseId, ...branchScope() },
        select: { id: true, stage: true, counsellorId: true },
      });
      if (!current) throw notFound('Case');
      assertCanEditCase(actor, current);

      const decision = decideTransition({
        from: current.stage,
        to,
        note,
        hasAcknowledgedAgreement: await this.hasAcknowledgedAgreement(tx, caseId),
        canMoveBackward: can(actor.role, 'case.transition.backward'),
      });
      if (!decision.allowed) {
        throw new AppException(STATUS_FOR[decision.code], decision.code, decision.message);
      }

      // Optimistic lock: only succeeds if nobody moved the case since we read it.
      const now = new Date();
      const { count } = await tx.case.updateMany({
        where: { id: caseId, stage: current.stage },
        data: { stage: to, stageEnteredAt: now },
      });
      if (count !== 1) {
        throw new AppException(
          HttpStatus.CONFLICT,
          'STAGE_CHANGED',
          'Someone else just moved this case. Refresh and try again.',
        );
      }

      await tx.caseStageEvent.create({
        data: {
          organizationId: actor.organizationId,
          caseId,
          fromStage: current.stage,
          toStage: to,
          actorId: actor.userId,
          note: note?.trim() || null,
          createdAt: now,
        },
      });

      return { id: caseId, stage: to, stageEnteredAt: now, kind: decision.kind };
    });
  }

  /** What the stepper shows: each possible move and, if blocked, why. */
  async options(
    actor: AuthPrincipal,
    c: { id: string; stage: CaseStage; counsellorId: string | null },
  ) {
    const canEdit =
      can(actor.role, 'case.transition') &&
      (actor.role !== 'COUNSELLOR' || c.counsellorId === actor.userId);
    const hasAck = await this.hasAcknowledgedAgreement(this.prisma.db, c.id);
    const options: TransitionOption[] = listTransitions(c.stage, {
      hasAcknowledgedAgreement: hasAck,
      canMoveBackward: can(actor.role, 'case.transition.backward'),
    });
    return { canEdit, hasAcknowledgedAgreement: hasAck, options };
  }

  private async hasAcknowledgedAgreement(db: ScopedTx | PrismaService['db'], caseId: string) {
    const count = await db.agreement.count({ where: { caseId, status: 'ACKNOWLEDGED' } });
    return count > 0;
  }
}
