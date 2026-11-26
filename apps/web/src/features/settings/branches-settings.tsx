import { zodResolver } from '@hookform/resolvers/zod';
import { createBranchSchema } from '@krama/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2, Plus } from 'lucide-react';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { applyServerErrors } from '../../lib/forms';
import { type Branch, queryKeys, useBranches } from '../../lib/queries';

export function BranchesSettings() {
  const { t } = useTranslation();
  const canManage = useCan('branch.manage');
  const branches = useBranches();
  const queryClient = useQueryClient();
  const [adding, setAdding] = useState(false);

  const archive = useMutation({
    mutationFn: (id: string) => api<Branch>(`/branches/${id}/archive`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.branches }),
  });

  const addButton = canManage && (
    <Button size="sm" onClick={() => setAdding(true)}>
      <Plus className="size-4" aria-hidden="true" />
      {t('settings.addBranch')}
    </Button>
  );

  return (
    <Card>
      <CardHeader title={t('settings.branches')} actions={addButton} />
      {branches.isPending ? (
        <LoadingState />
      ) : branches.isError ? (
        <ErrorState onRetry={() => void branches.refetch()} />
      ) : branches.data.length === 0 ? (
        <EmptyState icon={Building2} title={t('settings.noBranches')} />
      ) : (
        <ul className="divide-y divide-border">
          {branches.data.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium text-ink">
                  {b.name}
                  <span className="font-mono text-xs text-subtle">{b.code}</span>
                  {b.isHeadOffice && <Badge tone="primary">{t('settings.headOffice')}</Badge>}
                </p>
                <p className="truncate text-sm text-muted">{b.address}</p>
              </div>
              {canManage && !b.isHeadOffice && (
                <Button
                  variant="ghost"
                  size="sm"
                  loading={archive.isPending && archive.variables === b.id}
                  onClick={() => archive.mutate(b.id)}
                >
                  {t('settings.archive')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <AddBranchModal open={adding} onOpenChange={setAdding} />
    </Card>
  );
}

type FormIn = z.input<typeof createBranchSchema>;
type FormOut = z.output<typeof createBranchSchema>;

function AddBranchModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(createBranchSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/branches', { method: 'POST', body: values });
      await queryClient.invalidateQueries({ queryKey: queryKeys.branches });
      reset();
      onOpenChange(false);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('settings.addBranch')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field label={t('signup.branchName')} error={errors.name?.message}>
          {(a) => <Input {...a} autoFocus {...register('name')} />}
        </Field>
        <Field
          label={t('signup.branchCode')}
          hint={t('signup.branchCodeHint')}
          error={errors.code?.message}
        >
          {(a) => <Input {...a} className="uppercase" maxLength={6} {...register('code')} />}
        </Field>
        <Field label={t('signup.branchAddress')} error={errors.address?.message}>
          {(a) => <Input {...a} {...register('address')} />}
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {t('settings.addBranch')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
