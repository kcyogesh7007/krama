import {
  CASE_STAGES,
  type CaseStage,
  classifyTransition,
  decideTransition,
  listTransitions,
  PIPELINE_STAGES,
  requiresAcknowledgedAgreement,
  TERMINAL_STAGES,
  type TransitionKind,
} from './stages.js';

/**
 * The complete transition table. Rows = from, columns = to, in CASE_STAGES order:
 *
 *   EN CO AG AP OF PA VL DE DP | WON LOST REF
 *
 * F = forward, B = backward, C = close, R = reopen, . = impossible, = = same stage.
 * If you change the rules, change this table first: it is the specification.
 */
const TABLE = `
EN  =  F  .  .  .  .  .  .  .    .   C   .
CO  B  =  F  .  .  .  .  .  .    .   C   .
AG  B  B  =  F  .  .  .  .  .    .   C   .
AP  B  B  B  =  F  .  .  .  .    .   C   .
OF  B  B  B  B  =  F  .  .  .    .   C   .
PA  B  B  B  B  B  =  F  .  .    .   C   .
VL  B  B  B  B  B  B  =  F  .    .   C   C
DE  B  B  B  B  B  B  B  =  F    .   C   C
DP  B  B  B  B  B  B  B  B  =    C   C   .
WON R  R  R  R  R  R  R  R  R    =   .   .
LST R  R  R  R  R  R  R  R  R    .   =   .
REF R  R  R  R  R  R  R  R  R    .   .   =
`;

const SYMBOL: Record<string, TransitionKind | null> = {
  F: 'FORWARD',
  B: 'BACKWARD',
  C: 'CLOSE',
  R: 'REOPEN',
  '.': null,
  '=': null,
};

const expected = TABLE.trim()
  .split('\n')
  .map((line) => line.trim().split(/\s+/).slice(1));

/** All 144 (from, to) pairs. */
const PAIRS = CASE_STAGES.flatMap((from, i) =>
  CASE_STAGES.map((to, j) => ({ from, to, cell: expected[i]![j]! })),
);

const allowAll = { hasAcknowledgedAgreement: true, canMoveBackward: true, note: 'reason' };

describe('stage transition table', () => {
  it('has one row and one column per stage', () => {
    expect(expected).toHaveLength(CASE_STAGES.length);
    for (const row of expected) expect(row).toHaveLength(CASE_STAGES.length);
  });

  it.each(PAIRS)('$from -> $to is "$cell"', ({ from, to, cell }) => {
    expect(classifyTransition(from, to)).toBe(SYMBOL[cell]);
    const decision = decideTransition({ ...allowAll, from, to });
    expect(decision.allowed).toBe(SYMBOL[cell] !== null);
  });
});

describe('the agreement gate', () => {
  const gated = CASE_STAGES.filter(requiresAcknowledgedAgreement);

  it('covers every stage after AGREEMENT, plus CLOSED_WON', () => {
    expect(gated).toEqual([
      'APPLICATION',
      'OFFER',
      'PAYMENT',
      'VISA_LODGED',
      'DECISION',
      'DEPARTED',
      'CLOSED_WON',
    ]);
  });

  it('does not gate ENQUIRY, COUNSELLING, AGREEMENT, CLOSED_LOST or VISA_REFUSED', () => {
    for (const s of [
      'ENQUIRY',
      'COUNSELLING',
      'AGREEMENT',
      'CLOSED_LOST',
      'VISA_REFUSED',
    ] as CaseStage[]) {
      expect(requiresAcknowledgedAgreement(s)).toBe(false);
    }
  });

  // Every structurally valid move into a gated stage, by any route.
  const gatedMoves = PAIRS.filter(
    ({ cell, to }) => SYMBOL[cell] && requiresAcknowledgedAgreement(to),
  );

  it.each(gatedMoves)('blocks $from -> $to without an acknowledged agreement', ({ from, to }) => {
    const decision = decideTransition({ ...allowAll, hasAcknowledgedAgreement: false, from, to });
    expect(decision).toMatchObject({ allowed: false, code: 'AGREEMENT_NOT_ACKNOWLEDGED' });
  });

  it.each(gatedMoves)('allows $from -> $to with an acknowledged agreement', ({ from, to }) => {
    expect(decideTransition({ ...allowAll, from, to }).allowed).toBe(true);
  });

  it('blocks AGREEMENT -> APPLICATION, the main path, with the stepper message', () => {
    expect(
      decideTransition({
        from: 'AGREEMENT',
        to: 'APPLICATION',
        hasAcknowledgedAgreement: false,
        canMoveBackward: true,
      }),
    ).toEqual({
      allowed: false,
      kind: 'FORWARD',
      code: 'AGREEMENT_NOT_ACKNOWLEDGED',
      message: 'Agreement not acknowledged',
    });
  });

  it('still lets a case without an agreement be closed as lost', () => {
    for (const from of PIPELINE_STAGES) {
      const d = decideTransition({
        from,
        to: 'CLOSED_LOST',
        hasAcknowledgedAgreement: false,
        canMoveBackward: false,
        note: 'Student chose another agency',
      });
      expect(d.allowed).toBe(true);
    }
  });
});

describe('permissions and notes', () => {
  const backwardOrReopen = PAIRS.filter(({ cell }) => cell === 'B' || cell === 'R');

  it.each(backwardOrReopen)('$from -> $to needs the backward permission', ({ from, to }) => {
    const d = decideTransition({ ...allowAll, canMoveBackward: false, from, to });
    expect(d).toMatchObject({ allowed: false, code: 'PERMISSION_REQUIRED' });
  });

  it.each(backwardOrReopen)('$from -> $to needs a note', ({ from, to }) => {
    const d = decideTransition({ ...allowAll, note: '   ', from, to });
    expect(d).toMatchObject({ allowed: false, code: 'NOTE_REQUIRED' });
  });

  it('needs a note to close a case as lost, but not for forward moves', () => {
    expect(
      decideTransition({ ...allowAll, note: '', from: 'COUNSELLING', to: 'CLOSED_LOST' }),
    ).toMatchObject({
      code: 'NOTE_REQUIRED',
    });
    expect(
      decideTransition({ ...allowAll, note: '', from: 'COUNSELLING', to: 'AGREEMENT' }).allowed,
    ).toBe(true);
  });

  it('lets anyone with case.transition move forward', () => {
    for (let i = 0; i < PIPELINE_STAGES.length - 1; i++) {
      const d = decideTransition({
        ...allowAll,
        canMoveBackward: false,
        note: null,
        from: PIPELINE_STAGES[i]!,
        to: PIPELINE_STAGES[i + 1]!,
      });
      expect(d.allowed).toBe(true);
    }
  });

  it('rejects staying in the same stage', () => {
    for (const s of CASE_STAGES) {
      expect(decideTransition({ ...allowAll, from: s, to: s })).toMatchObject({
        code: 'SAME_STAGE',
      });
    }
  });
});

describe('listTransitions', () => {
  it('explains why the next step is blocked at AGREEMENT', () => {
    const options = listTransitions('AGREEMENT', {
      hasAcknowledgedAgreement: false,
      canMoveBackward: false,
    });
    expect(options.find((o) => o.to === 'APPLICATION')).toEqual({
      to: 'APPLICATION',
      kind: 'FORWARD',
      allowed: false,
      needsNote: false,
      blockedBy: 'AGREEMENT_NOT_ACKNOWLEDGED',
      blockedMessage: 'Agreement not acknowledged',
    });
    expect(options.find((o) => o.to === 'COUNSELLING')).toMatchObject({
      allowed: false,
      blockedBy: 'PERMISSION_REQUIRED',
    });
    expect(options.find((o) => o.to === 'CLOSED_LOST')).toMatchObject({
      allowed: true,
      needsNote: true,
    });
  });

  it('offers a closed case only reopen targets', () => {
    for (const from of TERMINAL_STAGES) {
      const options = listTransitions(from, {
        hasAcknowledgedAgreement: true,
        canMoveBackward: true,
      });
      expect(options.map((o) => o.kind)).toEqual(PIPELINE_STAGES.map(() => 'REOPEN'));
    }
  });
});
