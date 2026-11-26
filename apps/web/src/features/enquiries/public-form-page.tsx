import { zodResolver } from '@hookform/resolvers/zod';
import { DESTINATIONS, publicEnquirySchema, STUDY_LEVELS } from '@krama/shared';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router';
import type { z } from 'zod';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { applyServerErrors } from '../../lib/forms';

type FormIn = z.input<typeof publicEnquirySchema>;
type FormOut = z.output<typeof publicEnquirySchema>;

/**
 * Public enquiry form at /f/:slug. Designed to be linked from social media or embedded in an
 * <iframe> on the consultancy's website, so it has no app chrome and no sign-in.
 */
export function PublicFormPage() {
  const { t } = useTranslation();
  const { slug = '' } = useParams();
  const [sent, setSent] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const form = useQuery({
    queryKey: ['public-form', slug],
    queryFn: () =>
      api<{ organizationName: string; branches: { id: string; name: string }[] }>(
        `/public/forms/${slug}`,
        { noRetry: true },
      ),
    retry: false,
  });

  const {
    register,
    handleSubmit,
    control,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(publicEnquirySchema),
    defaultValues: { interestedCountries: [] },
  });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api(`/public/forms/${slug}/enquiries`, { method: 'POST', body: values, noRetry: true });
      setSent(true);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const year = new Date().getFullYear();

  return (
    <main className="mx-auto max-w-lg px-4 py-8">
      {form.isPending ? (
        <LoadingState />
      ) : form.isError ? (
        <p className="py-16 text-center text-sm text-muted">{t('publicForm.notFound')}</p>
      ) : sent ? (
        <div role="status" className="flex flex-col items-center py-16 text-center">
          <CheckCircle2 className="mb-3 size-10 text-success" aria-hidden="true" />
          <p className="text-base text-ink">{t('publicForm.thanks')}</p>
        </div>
      ) : (
        <>
          <h1 className="text-xl font-semibold text-ink">{t('publicForm.title')}</h1>
          <p className="mt-1 mb-6 text-sm text-muted">
            {t('publicForm.body', { org: form.data.organizationName })}
          </p>
          <form onSubmit={onSubmit} noValidate className="space-y-4">
            <FormError message={formError} />
            <Field label={t('fields.fullName')} error={errors.fullName?.message}>
              {(a) => <Input {...a} autoComplete="name" {...register('fullName')} />}
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t('fields.phone')} error={errors.phone?.message}>
                {(a) => (
                  <Input
                    {...a}
                    type="tel"
                    autoComplete="tel"
                    placeholder="98XXXXXXXX"
                    {...register('phone')}
                  />
                )}
              </Field>
              <Field label={t('fields.email')} optional error={errors.email?.message}>
                {(a) => <Input {...a} type="email" autoComplete="email" {...register('email')} />}
              </Field>
            </div>
            <Controller
              control={control}
              name="interestedCountries"
              render={({ field }) => (
                <fieldset>
                  <legend className="mb-1 text-sm font-medium text-ink">
                    {t('fields.destinations')}
                  </legend>
                  <div className="flex flex-wrap gap-1.5">
                    {DESTINATIONS.slice(0, 10).map((d) => {
                      const on = field.value?.includes(d.code) ?? false;
                      return (
                        <label
                          key={d.code}
                          className={`cursor-pointer rounded-full border px-2.5 py-1 text-xs has-focus-visible:ring-2 has-focus-visible:ring-primary ${on ? 'border-primary bg-primary-soft text-primary' : 'border-border text-muted'}`}
                        >
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={on}
                            onChange={() =>
                              field.onChange(
                                on
                                  ? field.value!.filter((c) => c !== d.code)
                                  : [...(field.value ?? []), d.code],
                              )
                            }
                          />
                          {d.name}
                        </label>
                      );
                    })}
                  </div>
                </fieldset>
              )}
            />
            <div className="grid grid-cols-3 gap-3">
              <Field label={t('fields.level')} optional>
                {(a) => (
                  <Select {...a} {...register('interestedLevel', { setValueAs: (v) => v || null })}>
                    <option value="">–</option>
                    {STUDY_LEVELS.map((l) => (
                      <option key={l} value={l}>
                        {t(`levels.${l}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('fields.intakeYear')} optional>
                {(a) => (
                  <Select
                    {...a}
                    {...register('intakeYear', { setValueAs: (v) => (v ? Number(v) : null) })}
                  >
                    <option value="">–</option>
                    {[year, year + 1, year + 2].map((y) => (
                      <option key={y}>{y}</option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('fields.intakeMonth')} optional>
                {(a) => (
                  <Select
                    {...a}
                    {...register('intakeMonth', { setValueAs: (v) => (v ? Number(v) : null) })}
                  >
                    <option value="">–</option>
                    {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                      <option key={m} value={m}>
                        {t(`months.${m}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            {form.data.branches.length > 1 && (
              <Field label={t('publicForm.branchLabel')} optional>
                {(a) => (
                  <Select {...a} {...register('branchId', { setValueAs: (v) => v || null })}>
                    {form.data.branches.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            <Field label={t('fields.message')} optional>
              {(a) => (
                <textarea
                  {...a}
                  rows={3}
                  className="block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                  {...register('message')}
                />
              )}
            </Field>
            {/* Honeypot: hidden from people and screen readers; bots fill it in. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-0 overflow-hidden">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" {...register('website')} />
              </label>
            </div>
            <Button type="submit" className="w-full" loading={isSubmitting}>
              {t('publicForm.submit')}
            </Button>
          </form>
        </>
      )}
    </main>
  );
}
