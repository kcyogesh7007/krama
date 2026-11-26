/**
 * Case stages and the rules for moving between them.
 *
 * This file is the single definition of the rules. The API's CaseStateMachineService is the only
 * code allowed to change a case's stage, and it calls decideTransition(); the web app uses
 * listTransitions() so the stage stepper can explain why a step is blocked.
 *
 * Rules:
 *  - FORWARD   one pipeline step at a time, never skipping.
 *  - BACKWARD  to any earlier pipeline stage. Needs `case.transition.backward` and a note.
 *  - CLOSE     CLOSED_LOST from any open stage (note required);
 *              VISA_REFUSED from VISA_LODGED or DECISION;
 *              CLOSED_WON from DEPARTED.
 *  - REOPEN    a closed case back into the pipeline. Needs `case.transition.backward` and a note.
 *  - THE AGREEMENT GATE: no case may enter a stage after AGREEMENT (or CLOSED_WON) unless it has
 *    an ACKNOWLEDGED agreement. This applies to every kind of move, including going backward
 *    and reopening.
 */

export const PIPELINE_STAGES = [
  'ENQUIRY',
  'COUNSELLING',
  'AGREEMENT',
  'APPLICATION',
  'OFFER',
  'PAYMENT',
  'VISA_LODGED',
  'DECISION',
  'DEPARTED',
] as const;

export const TERMINAL_STAGES = ['CLOSED_WON', 'CLOSED_LOST', 'VISA_REFUSED'] as const;

export const CASE_STAGES = [...PIPELINE_STAGES, ...TERMINAL_STAGES] as const;

export type PipelineStage = (typeof PIPELINE_STAGES)[number];
export type TerminalStage = (typeof TERMINAL_STAGES)[number];
export type CaseStage = (typeof CASE_STAGES)[number];

export type TransitionKind = 'FORWARD' | 'BACKWARD' | 'CLOSE' | 'REOPEN';

export type TransitionBlockCode =
  | 'SAME_STAGE'
  | 'TRANSITION_NOT_ALLOWED'
  | 'PERMISSION_REQUIRED'
  | 'AGREEMENT_NOT_ACKNOWLEDGED'
  | 'NOTE_REQUIRED';

export const TRANSITION_BLOCK_MESSAGES: Record<TransitionBlockCode, string> = {
  SAME_STAGE: 'The case is already in this stage',
  TRANSITION_NOT_ALLOWED: 'A case cannot move directly between these stages',
  PERMISSION_REQUIRED: 'Only owners and branch managers can move a case backwards or reopen it',
  AGREEMENT_NOT_ACKNOWLEDGED: 'Agreement not acknowledged',
  NOTE_REQUIRED: 'Add a note explaining this change',
};

export function isTerminal(stage: CaseStage): stage is TerminalStage {
  return (TERMINAL_STAGES as readonly string[]).includes(stage);
}

function pipelineIndex(stage: CaseStage): number {
  return (PIPELINE_STAGES as readonly string[]).indexOf(stage);
}

const AGREEMENT_INDEX = pipelineIndex('AGREEMENT');

/** The gate: stages a case can only be in once its agreement is acknowledged. */
export function requiresAcknowledgedAgreement(stage: CaseStage): boolean {
  if (stage === 'CLOSED_WON') return true;
  const i = pipelineIndex(stage);
  return i > AGREEMENT_INDEX;
}

/** Structural shape of a move, ignoring permissions and the agreement gate. null = impossible. */
export function classifyTransition(from: CaseStage, to: CaseStage): TransitionKind | null {
  if (from === to) return null;

  if (isTerminal(from)) return isTerminal(to) ? null : 'REOPEN';

  if (to === 'CLOSED_LOST') return 'CLOSE';
  if (to === 'VISA_REFUSED') return from === 'VISA_LODGED' || from === 'DECISION' ? 'CLOSE' : null;
  if (to === 'CLOSED_WON') return from === 'DEPARTED' ? 'CLOSE' : null;

  const a = pipelineIndex(from);
  const b = pipelineIndex(to);
  if (b === a + 1) return 'FORWARD';
  if (b < a) return 'BACKWARD';
  return null; // skipping ahead
}

/** Moves that must be explained in the stage history. */
export function transitionNeedsNote(kind: TransitionKind, to: CaseStage): boolean {
  return kind === 'BACKWARD' || kind === 'REOPEN' || to === 'CLOSED_LOST';
}

export interface TransitionContext {
  hasAcknowledgedAgreement: boolean;
  /** The actor has the `case.transition.backward` permission. */
  canMoveBackward: boolean;
}

export type TransitionDecision =
  | { allowed: true; kind: TransitionKind }
  | { allowed: false; kind: TransitionKind | null; code: TransitionBlockCode; message: string };

function block(kind: TransitionKind | null, code: TransitionBlockCode): TransitionDecision {
  return { allowed: false, kind, code, message: TRANSITION_BLOCK_MESSAGES[code] };
}

export function decideTransition(
  input: TransitionContext & { from: CaseStage; to: CaseStage; note?: string | null },
): TransitionDecision {
  const { from, to } = input;
  if (from === to) return block(null, 'SAME_STAGE');

  const kind = classifyTransition(from, to);
  if (!kind) return block(null, 'TRANSITION_NOT_ALLOWED');

  if ((kind === 'BACKWARD' || kind === 'REOPEN') && !input.canMoveBackward) {
    return block(kind, 'PERMISSION_REQUIRED');
  }
  if (requiresAcknowledgedAgreement(to) && !input.hasAcknowledgedAgreement) {
    return block(kind, 'AGREEMENT_NOT_ACKNOWLEDGED');
  }
  if (transitionNeedsNote(kind, to) && !input.note?.trim()) {
    return block(kind, 'NOTE_REQUIRED');
  }
  return { allowed: true, kind };
}

export interface TransitionOption {
  to: CaseStage;
  kind: TransitionKind;
  allowed: boolean;
  needsNote: boolean;
  /** Why it's blocked (never NOTE_REQUIRED: the UI asks for the note). */
  blockedBy?: Exclude<
    TransitionBlockCode,
    'NOTE_REQUIRED' | 'SAME_STAGE' | 'TRANSITION_NOT_ALLOWED'
  >;
  blockedMessage?: string;
}

/** Every structurally possible move from `from`, with whether this actor can make it now. */
export function listTransitions(from: CaseStage, ctx: TransitionContext): TransitionOption[] {
  const options: TransitionOption[] = [];
  for (const to of CASE_STAGES) {
    const kind = classifyTransition(from, to);
    if (!kind) continue;
    const decision = decideTransition({ ...ctx, from, to, note: 'provided by the user' });
    const needsNote = transitionNeedsNote(kind, to);
    if (decision.allowed) {
      options.push({ to, kind, allowed: true, needsNote });
    } else {
      options.push({
        to,
        kind,
        allowed: false,
        needsNote,
        blockedBy: decision.code as TransitionOption['blockedBy'],
        blockedMessage: decision.message,
      });
    }
  }
  return options;
}
