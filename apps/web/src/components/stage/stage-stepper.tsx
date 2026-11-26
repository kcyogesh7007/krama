import {
  type CaseStage,
  isTerminal,
  PIPELINE_STAGES,
  type PipelineStage,
  type TransitionOption,
} from '@krama/shared';
import { Check, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/forms';

interface StageStepperProps {
  /** The case's current stage (may be a closed state). */
  stage: CaseStage;
  /** For closed cases: the last pipeline stage reached before closing. */
  reached?: PipelineStage | null;
  /** From GET /cases/:id `transitions.options`. Used to explain a blocked next step. */
  options?: TransitionOption[];
}

/**
 * Krama's signature component: where a case is in its journey.
 *  - done steps: filled indigo with a check
 *  - current step: indigo ring, bold label
 *  - blocked next step: lock icon and the reason (e.g. "Agreement not acknowledged")
 * Screen readers get the same information as text (aria-current, visually hidden status).
 */
export function StageStepper({ stage, reached, options = [] }: StageStepperProps) {
  const { t } = useTranslation();
  const closed = isTerminal(stage);
  const currentIndex = closed
    ? PIPELINE_STAGES.indexOf(reached ?? 'ENQUIRY')
    : PIPELINE_STAGES.indexOf(stage as PipelineStage);
  const next = closed ? undefined : PIPELINE_STAGES[currentIndex + 1];
  const nextOption = next ? options.find((o) => o.to === next) : undefined;
  const blocked =
    nextOption && !nextOption.allowed && nextOption.blockedBy === 'AGREEMENT_NOT_ACKNOWLEDGED';

  return (
    <nav aria-label={t('cases.progress')} className="overflow-x-auto">
      <ol className="flex min-w-max items-start">
        {PIPELINE_STAGES.map((s, i) => {
          const done = i < currentIndex || (closed && i === currentIndex);
          const current = !closed && i === currentIndex;
          const isBlocked = blocked && s === next;
          const status = done
            ? t('cases.completed')
            : current
              ? t('cases.current')
              : isBlocked
                ? t('cases.blocked')
                : '';

          return (
            <li
              key={s}
              aria-current={current ? 'step' : undefined}
              className="relative flex w-28 flex-col items-center text-center"
            >
              {/* Connector to the previous step */}
              {i > 0 && (
                <span
                  aria-hidden="true"
                  className={cn(
                    'absolute top-3.5 right-1/2 h-0.5 w-full -translate-x-3.5',
                    i <= currentIndex ? 'bg-primary' : 'bg-border',
                  )}
                />
              )}
              <span
                aria-hidden="true"
                className={cn(
                  'relative z-10 flex size-7 items-center justify-center rounded-full border-2 text-xs font-semibold',
                  done && 'border-primary bg-primary text-white',
                  current && 'border-primary bg-white text-primary ring-4 ring-primary/15',
                  isBlocked && 'border-warning bg-amber-50 text-warning-ink',
                  !done && !current && !isBlocked && 'border-border bg-white text-subtle',
                )}
              >
                {done ? (
                  <Check className="size-4" />
                ) : isBlocked ? (
                  <Lock className="size-3.5" />
                ) : (
                  i + 1
                )}
              </span>
              <span
                className={cn(
                  'mt-2 px-1 text-xs leading-tight',
                  current ? 'font-semibold text-ink' : done ? 'text-ink' : 'text-subtle',
                )}
              >
                {t(`stages.${s}`)}
              </span>
              {status && <span className="sr-only">{status}</span>}
              {isBlocked && (
                <span className="mt-1 px-1 text-[11px] leading-tight font-medium text-warning-ink">
                  {t(`transitionBlocks.${nextOption!.blockedBy}`)}
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
