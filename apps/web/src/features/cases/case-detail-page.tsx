import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import {
  destinationName,
  isTerminal,
  type PipelineStage,
  type TransitionOption,
} from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, ChevronDown, FileSignature } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router';
import { StageBadge } from '../../components/stage/stage-badge';
import { StageStepper } from '../../components/stage/stage-stepper';
import { Button } from '../../components/ui/button';
import { Field, FormError } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { daysSince, formatDate, formatDateTime, formatIntake } from '../../lib/format';
import { queryKeys } from '../../lib/queries';
import type { CaseDetail } from '../../lib/types';

export function CaseDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const kase = useQuery({
    queryKey: queryKeys.case(id),
    queryFn: () => api<CaseDetail>(`/cases/${id}`),
  });
  const [moving, setMoving] = useState<TransitionOption | null>(null);

  if (kase.isPending) return <LoadingState />;
  if (kase.isError) {
    const notFound = kase.error instanceof ApiError && kase.error.status === 404;
    return (
      <ErrorState
        message={notFound ? t('notFound.body') : undefined}
        onRetry={() => void kase.refetch()}
      />
    );
  }

  const c = kase.data;
  const closed = isTerminal(c.stage);
  // For closed cases, the stepper shows how far the case got before it closed.
  const reached = closed
    ? (c.stageEvents.find((e) => e.toStage === c.stage)?.fromStage as PipelineStage | null)
    : null;
  const { options, canEdit } = c.transitions;
  const forward = options.find((o) => o.kind === 'FORWARD');
  const others = options.filter((o) => o.kind !== 'FORWARD');

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs text-subtle">{c.caseNumber}</p>
          <h1 className="text-xl font-semibold text-ink">
            <Link to={`/students/${c.student.id}`} className="hover:underline">
              {c.student.firstName} {c.student.lastName}
            </Link>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {destinationName(c.destinationCountry)} ·{' '}
            <span className="tabular">{formatIntake(c.intakeYear, c.intakeMonth)}</span>
            {c.studyLevel && ` · ${t(`levels.${c.studyLevel}`)}`} · {c.branch.name}
          </p>
        </div>
        {canEdit && (
          <div className="flex items-center gap-2">
            {others.length > 0 && <MoreActions options={others} onPick={setMoving} />}
            {forward && (
              <Button
                onClick={() => setMoving(forward)}
                disabled={!forward.allowed}
                title={forward.allowed ? undefined : t(`transitionBlocks.${forward.blockedBy}`)}
              >
                {t('cases.moveTo', { stage: t(`stages.${forward.to}`) })}
                <ArrowRight className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
        )}
      </div>

      {/* Stepper */}
      <Card className="p-5">
        {closed && (
          <div className="mb-4">
            <StageBadge stage={c.stage} />{' '}
            <span className="text-sm text-muted">
              {t('cases.closedBanner', { stage: t(`stages.${c.stage}`) })}
            </span>
          </div>
        )}
        <StageStepper stage={c.stage} reached={reached} options={options} />
        {!closed && (
          <p className="tabular mt-4 text-xs text-subtle">
            {t('fields.inStageSince')} {formatDate(c.stageEnteredAt)} ({daysSince(c.stageEnteredAt)}
            d)
          </p>
        )}
        {!canEdit && <p className="mt-3 text-sm text-muted">{t('cases.readOnly')}</p>}
      </Card>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <HistoryCard events={c.stageEvents} />
        </div>
        <div className="space-y-6">
          <AgreementCard kase={c} />
          <Card>
            <CardHeader title={t('cases.details')} />
            <dl className="grid grid-cols-3 gap-x-3 gap-y-2 p-5 text-sm">
              <dt className="text-subtle">{t('fields.counsellor')}</dt>
              <dd className="col-span-2 text-ink">
                {c.counsellor?.name ?? t('common.unassigned')}
              </dd>
              <dt className="text-subtle">{t('fields.phone')}</dt>
              <dd className="tabular col-span-2 text-ink">{c.student.phone}</dd>
              <dt className="text-subtle">{t('fields.email')}</dt>
              <dd className="col-span-2 break-all text-ink">
                {c.student.email ?? t('common.notSet')}
              </dd>
              {c.enquiry && (
                <>
                  <dt className="text-subtle">{t('fields.source')}</dt>
                  <dd className="col-span-2 text-ink">{t(`sources.${c.enquiry.source}`)}</dd>
                </>
              )}
              <dt className="text-subtle">{t('fields.created')}</dt>
              <dd className="tabular col-span-2 text-ink">{formatDate(c.createdAt)}</dd>
            </dl>
          </Card>
        </div>
      </div>

      {moving && <TransitionModal caseId={c.id} option={moving} onClose={() => setMoving(null)} />}
    </div>
  );
}

function MoreActions({
  options,
  onPick,
}: {
  options: TransitionOption[];
  onPick: (o: TransitionOption) => void;
}) {
  const { t } = useTranslation();
  const groups: { label: string; items: TransitionOption[] }[] = [
    { label: t('cases.goBack'), items: options.filter((o) => o.kind === 'BACKWARD') },
    { label: t('cases.close'), items: options.filter((o) => o.kind === 'CLOSE') },
    { label: t('cases.reopen'), items: options.filter((o) => o.kind === 'REOPEN') },
  ].filter((g) => g.items.length);

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button variant="secondary">
          {t('cases.moreActions')}
          <ChevronDown className="size-4" aria-hidden="true" />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-50 max-h-96 min-w-60 overflow-y-auto rounded-md border border-border bg-white p-1 shadow-lg"
        >
          {groups.map((g, gi) => (
            <DropdownMenu.Group key={g.label}>
              {gi > 0 && <DropdownMenu.Separator className="my-1 h-px bg-border" />}
              <DropdownMenu.Label className="px-2 py-1 text-xs font-medium text-subtle">
                {g.label}
              </DropdownMenu.Label>
              {g.items.map((o) => (
                <DropdownMenu.Item
                  key={o.to}
                  disabled={!o.allowed}
                  onSelect={() => onPick(o)}
                  className="flex cursor-pointer flex-col rounded px-2 py-1.5 text-sm text-ink outline-none data-[disabled]:cursor-not-allowed data-[disabled]:text-subtle data-[highlighted]:bg-surface"
                >
                  {t(`stages.${o.to}`)}
                  {!o.allowed && o.blockedBy && (
                    <span className="text-xs text-warning-ink">
                      {t(`transitionBlocks.${o.blockedBy}`)}
                    </span>
                  )}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

function TransitionModal({
  caseId,
  option,
  onClose,
}: {
  caseId: string;
  option: TransitionOption;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [note, setNote] = useState('');
  const move = useMutation({
    mutationFn: () =>
      api(`/cases/${caseId}/transition`, {
        method: 'POST',
        body: { to: option.to, note: note || null },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.cases });
      onClose();
    },
  });
  const error =
    move.error instanceof ApiError
      ? t(`transitionBlocks.${move.error.code}`, { defaultValue: move.error.message })
      : move.error
        ? t('common.errorBody')
        : null;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('cases.moveTitle', { stage: t(`stages.${option.to}`) })}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          move.mutate();
        }}
      >
        <FormError message={error} />
        <Field label={t('cases.noteLabel')} optional={!option.needsNote}>
          {(a) => (
            <textarea
              {...a}
              rows={3}
              required={option.needsNote}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t('cases.notePlaceholder')}
              autoFocus
              className="block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            type="submit"
            loading={move.isPending}
            variant={option.to === 'CLOSED_LOST' ? 'danger' : 'primary'}
          >
            {t('cases.confirmMove')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function HistoryCard({ events }: { events: CaseDetail['stageEvents'] }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader title={t('cases.history')} />
      <ol className="divide-y divide-border">
        {events.map((e) => (
          <li key={e.id} className="flex gap-3 px-5 py-3 text-sm">
            <div className="flex-1">
              <p className="text-ink">
                {e.fromStage ? (
                  <>
                    {t(`stages.${e.fromStage}`)} <span className="text-subtle">→</span>{' '}
                    <span className="font-medium">{t(`stages.${e.toStage}`)}</span>
                  </>
                ) : (
                  <>
                    {t('cases.created')}:{' '}
                    <span className="font-medium">{t(`stages.${e.toStage}`)}</span>
                  </>
                )}
              </p>
              {e.note && <p className="mt-0.5 text-muted">“{e.note}”</p>}
            </div>
            <div className="text-right text-xs text-subtle">
              <p className="tabular">{formatDateTime(e.createdAt)}</p>
              <p>{e.actor ? t('cases.by', { name: e.actor.name }) : t('cases.system')}</p>
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function AgreementCard({ kase }: { kase: CaseDetail }) {
  const { t } = useTranslation();
  const latest = kase.agreements[0];
  const tone = (s: string) =>
    s === 'ACKNOWLEDGED' ? 'success' : s === 'VOID' ? 'neutral' : 'warning';
  return (
    <Card>
      <CardHeader title={t('cases.agreement')} />
      <div className="space-y-3 p-5 text-sm">
        {latest ? (
          kase.agreements.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2">
              <span className="text-ink">
                {t('cases.agreementVersion', { version: a.version })}
              </span>
              <Badge tone={tone(a.status)}>{t(`agreementStatus.${a.status}`)}</Badge>
            </div>
          ))
        ) : (
          <div className="flex gap-3">
            <FileSignature className="size-5 shrink-0 text-warning" aria-hidden="true" />
            <p className="text-muted">{t('cases.agreementNone')}</p>
          </div>
        )}
        <p className="text-xs text-subtle">{t('cases.agreementComing')}</p>
      </div>
    </Card>
  );
}
