import { zodResolver } from '@hookform/resolvers/zod';
import { signupSchema } from '@krama/shared';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router';
import type { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { useAuth } from '../../lib/auth';
import { applyServerErrors } from '../../lib/forms';
import { AuthShell } from './auth-shell';

type FormIn = z.input<typeof signupSchema>;
type FormOut = z.output<typeof signupSchema>;

/** Onboarding step 1: the consultancy, its first branch and the owner's account, in one go. */
export function SignupPage() {
  const { t } = useTranslation();
  const { signup } = useAuth();
  const navigate = useNavigate();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({ resolver: zodResolver(signupSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await signup(values);
      // Next onboarding step: invite the team.
      navigate('/settings/team', { replace: true });
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const o = errors.organization;
  const b = errors.branch;
  const w = errors.owner;

  return (
    <AuthShell
      wide
      title={t('signup.title')}
      description={t('signup.body')}
      footer={
        <>
          {t('auth.haveAccount')}{' '}
          <Link to="/login" className="font-medium text-primary hover:underline">
            {t('auth.signIn')}
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="space-y-8">
        <FormError message={formError} />

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold text-ink">{t('signup.orgSection')}</legend>
          <Field label={t('signup.orgName')} error={o?.name?.message}>
            {(a) => <Input {...a} autoFocus {...register('organization.name')} />}
          </Field>
          <Field label={t('signup.legalName')} error={o?.legalName?.message}>
            {(a) => <Input {...a} {...register('organization.legalName')} />}
          </Field>
          <Field label={t('signup.companyReg')} error={o?.companyRegistrationNumber?.message}>
            {(a) => <Input {...a} {...register('organization.companyRegistrationNumber')} />}
          </Field>
          <Field label={t('signup.pan')} error={o?.panVatNumber?.message}>
            {(a) => (
              <Input
                {...a}
                inputMode="numeric"
                className="tabular"
                {...register('organization.panVatNumber')}
              />
            )}
          </Field>
          <Field
            label={t('signup.orgAddress')}
            error={o?.address?.message}
            className="sm:col-span-2"
          >
            {(a) => (
              <Input {...a} autoComplete="street-address" {...register('organization.address')} />
            )}
          </Field>
          <Field label={t('signup.orgPhone')} error={o?.phone?.message}>
            {(a) => (
              <Input {...a} type="tel" className="tabular" {...register('organization.phone')} />
            )}
          </Field>
          <Field label={t('signup.orgEmail')} error={o?.email?.message}>
            {(a) => <Input {...a} type="email" {...register('organization.email')} />}
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold text-ink">
            {t('signup.branchSection')}
          </legend>
          <Field label={t('signup.branchName')} error={b?.name?.message}>
            {(a) => <Input {...a} {...register('branch.name')} />}
          </Field>
          <Field
            label={t('signup.branchCode')}
            hint={t('signup.branchCodeHint')}
            error={b?.code?.message}
          >
            {(a) => (
              <Input {...a} className="uppercase" maxLength={6} {...register('branch.code')} />
            )}
          </Field>
          <Field
            label={t('signup.branchAddress')}
            error={b?.address?.message}
            className="sm:col-span-2"
          >
            {(a) => <Input {...a} {...register('branch.address')} />}
          </Field>
        </fieldset>

        <fieldset className="grid gap-4 sm:grid-cols-2">
          <legend className="mb-3 text-sm font-semibold text-ink">
            {t('signup.ownerSection')}
          </legend>
          <Field label={t('auth.name')} error={w?.name?.message}>
            {(a) => <Input {...a} autoComplete="name" {...register('owner.name')} />}
          </Field>
          <Field label={t('auth.email')} error={w?.email?.message}>
            {(a) => <Input {...a} type="email" autoComplete="email" {...register('owner.email')} />}
          </Field>
          <Field
            label={t('auth.password')}
            hint={t('auth.passwordHint')}
            error={w?.password?.message}
            className="sm:col-span-2"
          >
            {(a) => (
              <Input
                {...a}
                type="password"
                autoComplete="new-password"
                {...register('owner.password')}
              />
            )}
          </Field>
        </fieldset>

        <Button type="submit" className="w-full" loading={isSubmitting}>
          {isSubmitting ? t('signup.submitting') : t('signup.submit')}
        </Button>
      </form>
    </AuthShell>
  );
}
