import { zodResolver } from '@hookform/resolvers/zod';
import { createEnquirySchema, DESTINATIONS, ENQUIRY_SOURCES, STUDY_LEVELS } from '@krama/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import type { z } from 'zod';
import { useBranchFilter } from '../../app/branch-context';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Modal } from '../../components/ui/layout';
import { api } from '../../lib/api';
import { applyServerErrors } from '../../lib/forms';
import { queryKeys, useAssignableStaff, useBranches } from '../../lib/queries';

type FormIn = z.input<typeof createEnquirySchema>;
type FormOut = z.output<typeof createEnquirySchema>;

export function NewEnquiryModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { branchId: selectedBranch, locked } = useBranchFilter();
  const branches = useBranches();
  const [formError, setFormError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError,
    control,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(createEnquirySchema),
    defaultValues: {
      source: 'WALK_IN',
      interestedCountries: [],
      branchId: selectedBranch ?? undefined,
    },
  });
  // The branch picker narrows the "assigned to" list.
  const branchId = useWatch({ control, name: 'branchId' });
  const { staff } = useAssignableStaff(branchId);

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      const created = await api<{ id: string }>('/enquiries', {
        method: 'POST',
        body: {
          ...values,
          nextFollowUpAt: values.nextFollowUpAt
            ? new Date(values.nextFollowUpAt).toISOString()
            : null,
        },
      });
      await queryClient.invalidateQueries({ queryKey: queryKeys.enquiries });
      reset();
      onOpenChange(false);
      navigate(`/enquiries/${created.id}`);
    } catch (err) {
      setFormError(applyServerErrors(err, setError));
    }
  });

  const year = new Date().getFullYear();

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('enquiries.new')}>
      <form onSubmit={onSubmit} noValidate className="max-h-[70vh] space-y-4 overflow-y-auto pr-1">
        <FormError message={formError} />
        <Field label={t('fields.fullName')} error={errors.fullName?.message}>
          {(a) => <Input {...a} autoFocus {...register('fullName')} />}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.phone')} error={errors.phone?.message}>
            {(a) => (
              <Input
                {...a}
                type="tel"
                className="tabular"
                placeholder="98XXXXXXXX"
                {...register('phone')}
              />
            )}
          </Field>
          <Field label={t('fields.email')} optional error={errors.email?.message}>
            {(a) => <Input {...a} type="email" {...register('email')} />}
          </Field>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.source')} error={errors.source?.message}>
            {(a) => (
              <Select {...a} {...register('source')}>
                {ENQUIRY_SOURCES.map((s) => (
                  <option key={s} value={s}>
                    {t(`sources.${s}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.level')} optional>
            {(a) => (
              <Select {...a} {...register('interestedLevel', { setValueAs: (v) => v || null })}>
                <option value="">{t('common.notSet')}</option>
                {STUDY_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {t(`levels.${l}`)}
                  </option>
                ))}
              </Select>
            )}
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
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.intakeYear')} optional>
            {(a) => (
              <Select
                {...a}
                {...register('intakeYear', { setValueAs: (v) => (v ? Number(v) : null) })}
              >
                <option value="">{t('common.notSet')}</option>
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
                <option value="">{t('common.notSet')}</option>
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {t(`months.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {!locked && (
          <Field label={t('fields.branch')} error={errors.branchId?.message}>
            {(a) => (
              <Select {...a} {...register('branchId', { setValueAs: (v) => v || undefined })}>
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
        )}
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.assignedTo')} optional error={errors.assignedToId?.message}>
            {(a) => (
              <Select {...a} {...register('assignedToId', { setValueAs: (v) => v || undefined })}>
                <option value="">{t('common.unassigned')}</option>
                {staff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.nextFollowUp')} optional error={errors.nextFollowUpAt?.message}>
            {(a) => (
              <Input
                {...a}
                type="datetime-local"
                {...register('nextFollowUpAt', { setValueAs: (v) => v || null })}
              />
            )}
          </Field>
        </div>
        <Field label={t('fields.message')} optional>
          {(a) => (
            <textarea
              {...a}
              rows={2}
              className="block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
              {...register('message')}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2 pt-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={isSubmitting}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
