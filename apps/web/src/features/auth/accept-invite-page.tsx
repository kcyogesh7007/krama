import { zodResolver } from '@hookform/resolvers/zod';
import { acceptInviteSchema, type Role } from '@krama/shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { applyServerErrors } from '../../lib/forms';
import { AuthShell } from './auth-shell';

interface InvitePreview {
  email: string;
  role: Role;
  organizationName: string;
  branchName: string | null;
}

const formSchema = acceptInviteSchema.omit({ token: true });

export function AcceptInvitePage() {
  const { t } = useTranslation();
  const token = useSearchParams()[0].get('token') ?? '';
  const { acceptInvite } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const preview = useQuery({
    queryKey: ['invite-preview', token],
    queryFn: () =>
      api<InvitePreview>('/auth/invites/preview', {
        method: 'POST',
        body: { token },
        noRetry: true,
      }),
    enabled: token.length > 0,
    retry: false,
  });

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<{ name: string; password: string }>({ resolver: zodResolver(formSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await acceptInvite({ ...values, token });
      navigate('/cases', { replace: true });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const back = (
    <Link to="/login" className="font-medium text-primary hover:underline">
      {t('auth.backToSignIn')}
    </Link>
  );

  if (!token || preview.isError) {
    return (
      <AuthShell title={t('auth.invalidLink')} footer={back}>
        <FormError message={t('auth.invalidLink')} />
      </AuthShell>
    );
  }
  if (!preview.data) return <LoadingState />;

  const invite = preview.data;
  return (
    <AuthShell
      title={t('auth.inviteTitle', { org: invite.organizationName })}
      description={t('auth.inviteBody', {
        role: t(`roles.${invite.role}`).toLowerCase(),
        branch: invite.branchName ? ` (${invite.branchName})` : '',
      })}
      footer={back}
    >
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field label={t('auth.email')}>
          {(a) => <Input {...a} value={invite.email} readOnly disabled />}
        </Field>
        <Field label={t('auth.name')} error={errors.name?.message}>
          {(a) => <Input {...a} autoComplete="name" autoFocus {...register('name')} />}
        </Field>
        <Field
          label={t('auth.password')}
          hint={t('auth.passwordHint')}
          error={errors.password?.message}
        >
          {(a) => (
            <Input {...a} type="password" autoComplete="new-password" {...register('password')} />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {t('auth.acceptInvite')}
        </Button>
      </form>
    </AuthShell>
  );
}
