import { zodResolver } from '@hookform/resolvers/zod';
import { type ForgotPasswordInput, forgotPasswordSchema, passwordSchema } from '@krama/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { api } from '../../lib/api';
import { applyServerErrors } from '../../lib/forms';
import { AuthShell } from './auth-shell';

export function ForgotPasswordPage() {
  const { t } = useTranslation();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<ForgotPasswordInput>({ resolver: zodResolver(forgotPasswordSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api('/auth/forgot-password', { method: 'POST', body: values, noRetry: true });
      setSent(true);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const back = (
    <Link to="/login" className="font-medium text-primary hover:underline">
      {t('auth.backToSignIn')}
    </Link>
  );

  if (sent) {
    return (
      <AuthShell title={t('auth.forgotTitle')} footer={back}>
        <p role="status" className="text-sm text-muted">
          {t('auth.linkSent')}
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('auth.forgotTitle')} description={t('auth.forgotBody')} footer={back}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field label={t('auth.email')} error={errors.email?.message}>
          {(a) => (
            <Input {...a} type="email" autoComplete="email" autoFocus {...register('email')} />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {t('auth.sendLink')}
        </Button>
      </form>
    </AuthShell>
  );
}

const newPasswordSchema = z.object({ password: passwordSchema });

export function ResetPasswordPage() {
  const { t } = useTranslation();
  const token = useSearchParams()[0].get('token') ?? '';
  const [done, setDone] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof newPasswordSchema>>({ resolver: zodResolver(newPasswordSchema) });

  const onSubmit = handleSubmit(async ({ password }) => {
    setFormError(null);
    try {
      await api('/auth/reset-password', {
        method: 'POST',
        body: { token, password },
        noRetry: true,
      });
      setDone(true);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const back = (
    <Link to="/login" className="font-medium text-primary hover:underline">
      {t('auth.backToSignIn')}
    </Link>
  );

  if (!token) {
    return (
      <AuthShell title={t('auth.resetTitle')} footer={back}>
        <FormError message={t('auth.invalidLink')} />
      </AuthShell>
    );
  }
  if (done) {
    return (
      <AuthShell title={t('auth.resetTitle')} footer={back}>
        <p role="status" className="text-sm text-muted">
          {t('auth.resetDone')}
        </p>
      </AuthShell>
    );
  }

  return (
    <AuthShell title={t('auth.resetTitle')} footer={back}>
      <form onSubmit={onSubmit} noValidate className="space-y-4">
        <FormError message={formError} />
        <Field
          label={t('auth.newPassword')}
          hint={t('auth.passwordHint')}
          error={errors.password?.message}
        >
          {(a) => (
            <Input
              {...a}
              type="password"
              autoComplete="new-password"
              autoFocus
              {...register('password')}
            />
          )}
        </Field>
        <Button type="submit" className="w-full" loading={isSubmitting}>
          {t('auth.setPassword')}
        </Button>
      </form>
    </AuthShell>
  );
}
