import { zodResolver } from '@hookform/resolvers/zod';
import {
  AGREEMENT_PLACEHOLDERS,
  agreementTemplateSchema,
  type AgreementTemplateInput,
  STARTER_AGREEMENT_TEMPLATE,
} from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FileSignature, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatDate } from '../../lib/format';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type { AgreementTemplate, AgreementTemplateListItem } from '../../lib/types';

const textarea =
  'block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none';

type Editing = { mode: 'new'; initial: AgreementTemplateInput } | { mode: 'version'; id: string };

export function AgreementTemplatesSettings() {
  const { t } = useTranslation();
  const canManage = useCan('agreementTemplate.manage');
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<Editing | null>(null);
  const templates = useQuery({
    queryKey: queryKeys.agreementTemplates,
    queryFn: () => api<AgreementTemplateListItem[]>('/agreement-templates'),
  });
  const archive = useMutation({
    mutationFn: (id: string) => api(`/agreement-templates/${id}/archive`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.agreementTemplates }),
  });

  const startNew = () => setEditing({ mode: 'new', initial: STARTER_AGREEMENT_TEMPLATE });

  return (
    <Card>
      <CardHeader
        title={t('settings.agreements')}
        description={t('templates.description')}
        actions={
          canManage && (
            <Button size="sm" onClick={startNew}>
              <Plus className="size-4" aria-hidden="true" />
              {t('templates.new')}
            </Button>
          )
        }
      />
      <FormError message={errorMessage(archive.error, t)} />
      {templates.isPending ? (
        <LoadingState />
      ) : templates.isError ? (
        <ErrorState onRetry={() => void templates.refetch()} />
      ) : templates.data.length === 0 ? (
        <EmptyState
          icon={FileSignature}
          title={t('templates.empty')}
          body={t('templates.emptyBody')}
          action={canManage && <Button onClick={startNew}>{t('templates.useStarter')}</Button>}
        />
      ) : (
        <ul className="divide-y divide-border">
          {templates.data.map((tpl) => (
            <li key={tpl.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-medium text-ink">
                  {tpl.name} <span className="font-normal text-subtle">v{tpl.version}</span>
                </p>
                <p className="text-xs text-muted">
                  {t('templates.used', { count: tpl._count.agreements })} ·{' '}
                  {t('templates.updated', { date: formatDate(tpl.createdAt) })}
                </p>
              </div>
              {canManage && (
                <div className="flex gap-1">
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setEditing({ mode: 'version', id: tpl.id })}
                  >
                    {t('common.edit')}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={archive.isPending && archive.variables === tpl.id}
                    onClick={() => archive.mutate(tpl.id)}
                  >
                    {t('settings.archive')}
                  </Button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editing && <TemplateEditor editing={editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function TemplateEditor({ editing, onClose }: { editing: Editing; onClose: () => void }) {
  const { t } = useTranslation();
  const existing = useQuery({
    queryKey: ['agreement-templates', editing.mode === 'version' ? editing.id : 'new'],
    queryFn: () => api<AgreementTemplate>(`/agreement-templates/${(editing as { id: string }).id}`),
    enabled: editing.mode === 'version',
  });
  if (editing.mode === 'version' && existing.isPending) {
    return (
      <Modal open size="lg" onOpenChange={(o) => !o && onClose()} title={t('templates.editTitle')}>
        <LoadingState />
      </Modal>
    );
  }
  const initial: AgreementTemplateInput =
    editing.mode === 'new'
      ? editing.initial
      : {
          name: existing.data!.name,
          body: existing.data!.body,
          defaultRefundPolicy: existing.data!.defaultRefundPolicy,
          defaultAdmissionConditions: existing.data!.defaultAdmissionConditions,
          defaultScholarshipTerms: existing.data!.defaultScholarshipTerms,
        };
  return <TemplateForm editing={editing} initial={initial} onClose={onClose} />;
}

function TemplateForm({
  editing,
  initial,
  onClose,
}: {
  editing: Editing;
  initial: AgreementTemplateInput;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<AgreementTemplateInput>({
    resolver: zodResolver(agreementTemplateSchema),
    defaultValues: initial,
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api(
        editing.mode === 'new'
          ? '/agreement-templates'
          : `/agreement-templates/${editing.id}/versions`,
        {
          method: 'POST',
          body: values,
        },
      );
      await queryClient.invalidateQueries({ queryKey: queryKeys.agreementTemplates });
      onClose();
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title={editing.mode === 'new' ? t('templates.newTitle') : t('templates.editTitle')}
      description={editing.mode === 'new' ? t('templates.starterHint') : t('templates.versionHint')}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field label={t('templates.name')} error={errors.name?.message}>
          {(a) => <Input {...a} {...register('name')} />}
        </Field>
        <Field
          label={t('templates.body')}
          error={errors.body?.message}
          hint={t('templates.bodyHint')}
        >
          {(a) => (
            <textarea
              {...a}
              rows={14}
              className={`${textarea} font-mono text-xs`}
              {...register('body')}
            />
          )}
        </Field>
        <details className="rounded-md bg-surface px-3 py-2 text-xs text-muted">
          <summary className="cursor-pointer font-medium text-ink">
            {t('templates.placeholders')}
          </summary>
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            {Object.entries(AGREEMENT_PLACEHOLDERS).map(([key, label]) => (
              <div key={key} className="contents">
                <dt className="font-mono text-ink">{`{{${key}}}`}</dt>
                <dd>{label}</dd>
              </div>
            ))}
          </dl>
        </details>
        <Field
          label={t('agreements.admissionConditions')}
          error={errors.defaultAdmissionConditions?.message}
        >
          {(a) => (
            <textarea
              {...a}
              rows={3}
              className={textarea}
              {...register('defaultAdmissionConditions')}
            />
          )}
        </Field>
        <Field
          label={t('agreements.scholarshipTerms')}
          error={errors.defaultScholarshipTerms?.message}
        >
          {(a) => (
            <textarea
              {...a}
              rows={3}
              className={textarea}
              {...register('defaultScholarshipTerms')}
            />
          )}
        </Field>
        <Field label={t('agreements.refundPolicy')} error={errors.defaultRefundPolicy?.message}>
          {(a) => (
            <textarea {...a} rows={6} className={textarea} {...register('defaultRefundPolicy')} />
          )}
        </Field>
        <p className="text-xs text-subtle">{t('templates.legalNote')}</p>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {editing.mode === 'new' ? t('common.create') : t('templates.saveVersion')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
