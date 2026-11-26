import type { UpdateOrganizationInput } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input } from '../../components/ui/field';
import { Card, CardHeader } from '../../components/ui/layout';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { toDateInput } from '../../lib/format';
import { applyServerErrors } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';

interface Organization {
  name: string;
  legalName: string;
  companyRegistrationNumber: string;
  panVatNumber: string;
  isVatRegistered: boolean;
  ministryRegistrationNumber: string | null;
  ministryRegisteredOn: string | null;
  ministryPermitExpiresOn: string | null;
  address: string;
  phone: string;
  email: string;
  website: string | null;
  staleCaseDays: number;
}

/** Form values are all strings/booleans; empty optional fields become null on save. */
type FormValues = Omit<
  Organization,
  | 'ministryRegistrationNumber'
  | 'ministryRegisteredOn'
  | 'ministryPermitExpiresOn'
  | 'website'
  | 'staleCaseDays'
> & {
  ministryRegistrationNumber: string;
  ministryRegisteredOn: string;
  ministryPermitExpiresOn: string;
  website: string;
  staleCaseDays: string;
};

function toForm(o: Organization): FormValues {
  return {
    ...o,
    ministryRegistrationNumber: o.ministryRegistrationNumber ?? '',
    ministryRegisteredOn: toDateInput(o.ministryRegisteredOn),
    ministryPermitExpiresOn: toDateInput(o.ministryPermitExpiresOn),
    website: o.website ?? '',
    staleCaseDays: String(o.staleCaseDays),
  };
}

function toPayload(v: FormValues): UpdateOrganizationInput {
  const orNull = (s: string) => (s.trim() === '' ? null : s.trim());
  return {
    name: v.name,
    legalName: v.legalName,
    companyRegistrationNumber: v.companyRegistrationNumber,
    panVatNumber: v.panVatNumber,
    isVatRegistered: v.isVatRegistered,
    ministryRegistrationNumber: orNull(v.ministryRegistrationNumber),
    ministryRegisteredOn: orNull(v.ministryRegisteredOn),
    ministryPermitExpiresOn: orNull(v.ministryPermitExpiresOn),
    address: v.address,
    phone: v.phone,
    email: v.email,
    website: orNull(v.website),
    staleCaseDays: Number(v.staleCaseDays),
  };
}

export function OrganizationSettings() {
  const { t } = useTranslation();
  const canEdit = useCan('org.update');
  const queryClient = useQueryClient();
  const org = useQuery({
    queryKey: queryKeys.organization,
    queryFn: () => api<Organization>('/organization'),
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<FormValues>();

  useEffect(() => {
    if (org.data) reset(toForm(org.data));
  }, [org.data, reset]);

  const save = useMutation({
    mutationFn: (values: FormValues) =>
      api<Organization>('/organization', { method: 'PATCH', body: toPayload(values) }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKeys.organization, data);
      setSaved(true);
    },
    onError: (err) => setFormError(applyServerErrors(err, setError)),
  });

  if (org.isPending) return <LoadingState />;
  if (org.isError) return <ErrorState onRetry={() => void org.refetch()} />;

  const onSubmit = handleSubmit((values) => {
    setFormError(null);
    setSaved(false);
    save.mutate(values);
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <fieldset disabled={!canEdit} className="space-y-6">
        <FormError message={formError} />
        <Card>
          <CardHeader title={t('settings.orgDetails')} description={t('settings.orgDetailsBody')} />
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <Field label={t('signup.orgName')} error={errors.name?.message}>
              {(a) => <Input {...a} {...register('name')} />}
            </Field>
            <Field label={t('signup.legalName')} error={errors.legalName?.message}>
              {(a) => <Input {...a} {...register('legalName')} />}
            </Field>
            <Field label={t('signup.companyReg')} error={errors.companyRegistrationNumber?.message}>
              {(a) => <Input {...a} {...register('companyRegistrationNumber')} />}
            </Field>
            <Field label={t('signup.pan')} error={errors.panVatNumber?.message}>
              {(a) => (
                <Input
                  {...a}
                  className="tabular"
                  inputMode="numeric"
                  {...register('panVatNumber')}
                />
              )}
            </Field>
            <label className="flex items-center gap-2 text-sm text-ink sm:col-span-2">
              <input
                type="checkbox"
                className="size-4 accent-primary"
                {...register('isVatRegistered')}
              />
              {t('settings.vatRegistered')}
            </label>
            <Field
              label={t('signup.orgAddress')}
              error={errors.address?.message}
              className="sm:col-span-2"
            >
              {(a) => <Input {...a} {...register('address')} />}
            </Field>
            <Field label={t('signup.orgPhone')} error={errors.phone?.message}>
              {(a) => <Input {...a} type="tel" className="tabular" {...register('phone')} />}
            </Field>
            <Field label={t('signup.orgEmail')} error={errors.email?.message}>
              {(a) => <Input {...a} type="email" {...register('email')} />}
            </Field>
            <Field label={t('settings.website')} optional error={errors.website?.message}>
              {(a) => <Input {...a} type="url" placeholder="https://" {...register('website')} />}
            </Field>
            <Field label={t('settings.staleDays')} error={errors.staleCaseDays?.message}>
              {(a) => (
                <Input
                  {...a}
                  type="number"
                  min={1}
                  max={365}
                  className="tabular"
                  {...register('staleCaseDays')}
                />
              )}
            </Field>
          </div>
        </Card>

        <Card>
          <CardHeader title={t('settings.ministry')} />
          <div className="grid gap-4 p-5 sm:grid-cols-3">
            <Field
              label={t('settings.ministryNumber')}
              optional
              error={errors.ministryRegistrationNumber?.message}
            >
              {(a) => <Input {...a} {...register('ministryRegistrationNumber')} />}
            </Field>
            <Field
              label={t('settings.ministryRegisteredOn')}
              optional
              error={errors.ministryRegisteredOn?.message}
            >
              {(a) => (
                <Input
                  {...a}
                  type="date"
                  className="tabular"
                  {...register('ministryRegisteredOn')}
                />
              )}
            </Field>
            <Field
              label={t('settings.ministryExpiresOn')}
              optional
              error={errors.ministryPermitExpiresOn?.message}
            >
              {(a) => (
                <Input
                  {...a}
                  type="date"
                  className="tabular"
                  {...register('ministryPermitExpiresOn')}
                />
              )}
            </Field>
          </div>
        </Card>

        {canEdit && (
          <div className="flex items-center justify-end gap-3">
            {saved && !isDirty && (
              <span role="status" className="text-sm text-success-ink">
                {t('common.saved')}
              </span>
            )}
            <Button type="submit" loading={save.isPending} disabled={!isDirty}>
              {save.isPending ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        )}
      </fieldset>
    </form>
  );
}
