import { zodResolver } from '@hookform/resolvers/zod';
import { createInviteSchema, isBranchScoped, type Role, ROLES } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MailPlus, UserPlus, Users } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import type { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan, useUser } from '../../lib/auth';
import { formatDate, formatDateTime } from '../../lib/format';
import { applyServerErrors } from '../../lib/forms';
import { queryKeys, useBranches } from '../../lib/queries';

interface Member {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'ACTIVE' | 'DISABLED';
  branch: { id: string; name: string } | null;
  lastLoginAt: string | null;
}

interface Invite {
  id: string;
  email: string;
  role: Role;
  expiresAt: string;
  branch: { id: string; name: string } | null;
}

export function TeamSettings() {
  const { t } = useTranslation();
  const me = useUser();
  const canManage = useCan('user.manage');
  const queryClient = useQueryClient();
  const [inviting, setInviting] = useState(false);

  const members = useQuery({ queryKey: queryKeys.users, queryFn: () => api<Member[]>('/users') });
  const invites = useQuery({
    queryKey: queryKeys.invites,
    queryFn: () => api<Invite[]>('/invites'),
    enabled: canManage,
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: string; status: Member['status'] }) =>
      api(`/users/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.users }),
  });
  const revoke = useMutation({
    mutationFn: (id: string) => api(`/invites/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.invites }),
  });

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={t('settings.members')}
          actions={
            canManage && (
              <Button size="sm" onClick={() => setInviting(true)}>
                <UserPlus className="size-4" aria-hidden="true" />
                {t('settings.inviteStaff')}
              </Button>
            )
          }
        />
        {members.isPending ? (
          <LoadingState />
        ) : members.isError ? (
          <ErrorState onRetry={() => void members.refetch()} />
        ) : members.data.length === 0 ? (
          <EmptyState icon={Users} title={t('settings.members')} />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border text-left text-xs text-subtle">
                <tr>
                  <th scope="col" className="px-5 py-2 font-medium">
                    {t('auth.name')}
                  </th>
                  <th scope="col" className="px-5 py-2 font-medium">
                    {t('settings.role')}
                  </th>
                  <th scope="col" className="px-5 py-2 font-medium">
                    {t('topbar.branch')}
                  </th>
                  <th scope="col" className="px-5 py-2 font-medium">
                    {t('settings.lastSeen')}
                  </th>
                  <th scope="col" className="px-5 py-2 font-medium">
                    {t('settings.status')}
                  </th>
                  {canManage && (
                    <th scope="col" className="px-5 py-2">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {members.data.map((m) => (
                  <tr key={m.id}>
                    <td className="px-5 py-3">
                      <p className="font-medium text-ink">
                        {m.name}
                        {m.id === me.id && (
                          <span className="ml-1 font-normal text-subtle">
                            ({t('settings.you')})
                          </span>
                        )}
                      </p>
                      <p className="text-subtle">{m.email}</p>
                    </td>
                    <td className="px-5 py-3 text-muted">{t(`roles.${m.role}`)}</td>
                    <td className="px-5 py-3 text-muted">
                      {m.branch?.name ?? t('topbar.allBranches')}
                    </td>
                    <td className="tabular px-5 py-3 text-muted">
                      {m.lastLoginAt ? formatDateTime(m.lastLoginAt) : t('settings.never')}
                    </td>
                    <td className="px-5 py-3">
                      <Badge tone={m.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {m.status === 'ACTIVE' ? t('settings.active') : t('settings.disabled')}
                      </Badge>
                    </td>
                    {canManage && (
                      <td className="px-5 py-3 text-right">
                        {m.id !== me.id && (
                          <Button
                            variant="ghost"
                            size="sm"
                            loading={setStatus.isPending && setStatus.variables?.id === m.id}
                            onClick={() =>
                              setStatus.mutate({
                                id: m.id,
                                status: m.status === 'ACTIVE' ? 'DISABLED' : 'ACTIVE',
                              })
                            }
                          >
                            {m.status === 'ACTIVE' ? t('settings.disable') : t('settings.enable')}
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {setStatus.isError && (
          <div className="px-5 pb-4">
            <FormError message={applyServerErrors(setStatus.error, () => undefined)} />
          </div>
        )}
      </Card>

      {canManage && (
        <Card>
          <CardHeader title={t('settings.pendingInvites')} />
          {invites.isPending ? (
            <LoadingState />
          ) : invites.isError ? (
            <ErrorState onRetry={() => void invites.refetch()} />
          ) : invites.data.length === 0 ? (
            <EmptyState icon={MailPlus} title={t('settings.noInvites')} />
          ) : (
            <ul className="divide-y divide-border">
              {invites.data.map((i) => (
                <li
                  key={i.id}
                  className="flex items-center justify-between gap-4 px-5 py-3 text-sm"
                >
                  <div>
                    <p className="font-medium text-ink">{i.email}</p>
                    <p className="text-subtle">
                      {t(`roles.${i.role}`)}
                      {i.branch && ` · ${i.branch.name}`} ·{' '}
                      <span className="tabular">
                        {t('settings.expires', { date: formatDate(i.expiresAt) })}
                      </span>
                    </p>
                  </div>
                  <Button
                    variant="ghost"
                    size="sm"
                    loading={revoke.isPending && revoke.variables === i.id}
                    onClick={() => revoke.mutate(i.id)}
                  >
                    {t('settings.revoke')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      <InviteModal open={inviting} onOpenChange={setInviting} />
    </div>
  );
}

type FormIn = z.input<typeof createInviteSchema>;
type FormOut = z.output<typeof createInviteSchema>;

/** Roles each role may hand out. The API enforces the same rules (staff-rules.ts). */
function assignableRoles(role: Role): readonly Role[] {
  if (role === 'OWNER') return ROLES;
  if (role === 'BRANCH_MANAGER') return ['COUNSELLOR', 'DOC_OFFICER'];
  return [];
}

function InviteModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const me = useUser();
  const queryClient = useQueryClient();
  const branches = useBranches();
  const [formError, setFormError] = useState<string | null>(null);
  const roles = assignableRoles(me.role);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    control,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(createInviteSchema),
    defaultValues: {
      role: roles.includes('COUNSELLOR') ? 'COUNSELLOR' : roles[0],
      branchId: me.branchId ?? undefined,
    },
  });
  const role = useWatch({ control, name: 'role' });
  const needsBranch = role ? isBranchScoped(role) : false;

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/invites', {
        method: 'POST',
        body: { ...values, branchId: needsBranch ? values.branchId : undefined },
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.invites });
      reset();
      onOpenChange(false);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('settings.inviteStaff')}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field label={t('auth.email')} error={errors.email?.message}>
          {(a) => <Input {...a} type="email" autoFocus {...register('email')} />}
        </Field>
        <Field label={t('settings.role')} error={errors.role?.message}>
          {(a) => (
            <Select {...a} {...register('role')}>
              {roles.map((r) => (
                <option key={r} value={r}>
                  {t(`roles.${r}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {needsBranch ? (
          <Field label={t('topbar.branch')} error={errors.branchId?.message}>
            {(a) => (
              <Select {...a} disabled={me.role === 'BRANCH_MANAGER'} {...register('branchId')}>
                {(branches.data ?? [])
                  .filter((b) => !b.archivedAt)
                  .map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
              </Select>
            )}
          </Field>
        ) : (
          <p className="text-sm text-subtle">{t('settings.allBranchesRole')}</p>
        )}
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {isSubmitting ? t('settings.inviting') : t('settings.invite')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
