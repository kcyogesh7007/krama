import type { CaseStage } from '@krama/shared';
import type { AuthPrincipal } from '../../common/auth/decorators';
import { AppException } from '../../common/errors';
import { requestContext } from '../../infra/context/request-context';
import type { PrismaService } from '../../infra/prisma/prisma.service';
import { CaseStateMachineService } from './case-state-machine.service';

/**
 * Unit tests with an in-memory stand-in for the database, so they run in milliseconds.
 * The full rule table is tested in @krama/shared (stages.spec.ts); these prove the service
 * applies it with the real agreement status, permissions, ownership and concurrency checks.
 */
const ORG = 'org-1';
const owner: AuthPrincipal = {
  userId: 'owner',
  organizationId: ORG,
  role: 'OWNER',
  branchId: null,
};
const counsellor: AuthPrincipal = {
  userId: 'c1',
  organizationId: ORG,
  role: 'COUNSELLOR',
  branchId: 'b1',
};

function setup(opts: {
  stage: CaseStage;
  acknowledged?: boolean;
  counsellorId?: string | null;
  raceLost?: boolean;
}) {
  const state = {
    stage: opts.stage,
    events: [] as { fromStage: CaseStage | null; toStage: CaseStage; note: string | null }[],
  };
  const db = {
    case: {
      findFirst: jest.fn(async () => ({
        id: 'case-1',
        stage: state.stage,
        counsellorId: opts.counsellorId ?? 'c1',
      })),
      updateMany: jest.fn(
        async ({ where, data }: { where: { stage: CaseStage }; data: { stage: CaseStage } }) => {
          if (opts.raceLost || where.stage !== state.stage) return { count: 0 };
          state.stage = data.stage;
          return { count: 1 };
        },
      ),
    },
    agreement: { count: jest.fn(async () => (opts.acknowledged ? 1 : 0)) },
    caseStageEvent: {
      create: jest.fn(async ({ data }: { data: (typeof state.events)[number] }) => {
        state.events.push(data);
        return data;
      }),
    },
  };
  const prisma = {
    db,
    transaction: (fn: (tx: typeof db) => unknown) => fn(db),
  } as unknown as PrismaService;
  return { service: new CaseStateMachineService(prisma), state, db };
}

/** Run as `actor`, the way an HTTP request would (branch scoping reads the context). */
function as<T>(actor: AuthPrincipal, fn: () => Promise<T>) {
  return requestContext.run({ actorType: 'USER', ...actor }, fn);
}

async function expectCode(promise: Promise<unknown>, code: string) {
  await expect(promise).rejects.toBeInstanceOf(AppException);
  await expect(promise).rejects.toMatchObject({ code });
}

describe('CaseStateMachineService', () => {
  describe('the agreement gate', () => {
    it('refuses AGREEMENT -> APPLICATION without an acknowledged agreement', async () => {
      const { service, state, db } = setup({ stage: 'AGREEMENT', acknowledged: false });
      await expectCode(
        as(owner, () => service.transition(owner, 'case-1', 'APPLICATION', null)),
        'AGREEMENT_NOT_ACKNOWLEDGED',
      );
      expect(state.stage).toBe('AGREEMENT');
      expect(db.case.updateMany).not.toHaveBeenCalled();
      expect(state.events).toHaveLength(0);
    });

    it('allows AGREEMENT -> APPLICATION once the agreement is acknowledged', async () => {
      const { service, state } = setup({ stage: 'AGREEMENT', acknowledged: true });
      const result = await as(owner, () =>
        service.transition(owner, 'case-1', 'APPLICATION', null),
      );
      expect(result).toMatchObject({ stage: 'APPLICATION', kind: 'FORWARD' });
      expect(state.events).toEqual([
        expect.objectContaining({ fromStage: 'AGREEMENT', toStage: 'APPLICATION' }),
      ]);
    });

    it('also blocks reopening a lost case straight into a gated stage', async () => {
      const { service } = setup({ stage: 'CLOSED_LOST', acknowledged: false });
      await expectCode(
        as(owner, () => service.transition(owner, 'case-1', 'OFFER', 'Student came back')),
        'AGREEMENT_NOT_ACKNOWLEDGED',
      );
    });

    it('checks the agreement in the database on every move, not a cached flag', async () => {
      const { service, db } = setup({ stage: 'APPLICATION', acknowledged: true });
      await as(owner, () => service.transition(owner, 'case-1', 'OFFER', null));
      expect(db.agreement.count).toHaveBeenCalledWith({
        where: { caseId: 'case-1', status: 'ACKNOWLEDGED' },
      });
    });
  });

  describe('rules and permissions', () => {
    it('refuses to skip stages', async () => {
      const { service } = setup({ stage: 'COUNSELLING', acknowledged: true });
      await expectCode(
        as(owner, () => service.transition(owner, 'case-1', 'OFFER', null)),
        'TRANSITION_NOT_ALLOWED',
      );
    });

    it('refuses backward moves for counsellors', async () => {
      const { service } = setup({ stage: 'AGREEMENT' });
      await expectCode(
        as(counsellor, () => service.transition(counsellor, 'case-1', 'COUNSELLING', 'Re-counsel')),
        'PERMISSION_REQUIRED',
      );
    });

    it('lets an owner move backward with a note, and records the note', async () => {
      const { service, state } = setup({ stage: 'AGREEMENT' });
      await as(owner, () =>
        service.transition(owner, 'case-1', 'COUNSELLING', '  Changed course  '),
      );
      expect(state.events[0]).toMatchObject({ toStage: 'COUNSELLING', note: 'Changed course' });
    });

    it('requires a note to close a case as lost', async () => {
      const { service } = setup({ stage: 'COUNSELLING' });
      await expectCode(
        as(owner, () => service.transition(owner, 'case-1', 'CLOSED_LOST', null)),
        'NOTE_REQUIRED',
      );
    });

    it("stops a counsellor from moving another counsellor's case", async () => {
      const { service } = setup({ stage: 'COUNSELLING', counsellorId: 'someone-else' });
      await expectCode(
        as(counsellor, () => service.transition(counsellor, 'case-1', 'AGREEMENT', null)),
        'NOT_YOUR_CASE',
      );
    });

    it('lets the assigned counsellor move their own case forward', async () => {
      const { service, state } = setup({ stage: 'COUNSELLING', counsellorId: 'c1' });
      await as(counsellor, () => service.transition(counsellor, 'case-1', 'AGREEMENT', null));
      expect(state.stage).toBe('AGREEMENT');
    });
  });

  describe('concurrency', () => {
    it('fails cleanly if someone else moved the case first', async () => {
      const { service, state } = setup({ stage: 'COUNSELLING', raceLost: true });
      await expectCode(
        as(owner, () => service.transition(owner, 'case-1', 'AGREEMENT', null)),
        'STAGE_CHANGED',
      );
      expect(state.events).toHaveLength(0);
    });
  });

  describe('options for the stepper', () => {
    it('marks the next step as blocked by the agreement, with the reason', async () => {
      const { service } = setup({ stage: 'AGREEMENT', acknowledged: false });
      const result = await as(owner, () =>
        service.options(owner, { id: 'case-1', stage: 'AGREEMENT', counsellorId: 'c1' }),
      );
      expect(result.hasAcknowledgedAgreement).toBe(false);
      expect(result.options.find((o) => o.to === 'APPLICATION')).toMatchObject({
        allowed: false,
        blockedBy: 'AGREEMENT_NOT_ACKNOWLEDGED',
        blockedMessage: 'Agreement not acknowledged',
      });
    });

    it("says a counsellor can't edit someone else's case", async () => {
      const { service } = setup({ stage: 'COUNSELLING' });
      const result = await as(counsellor, () =>
        service.options(counsellor, { id: 'case-1', stage: 'COUNSELLING', counsellorId: 'other' }),
      );
      expect(result.canEdit).toBe(false);
    });
  });
});
