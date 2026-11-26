import { DESTINATIONS, destinationName, STUDY_LEVELS } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FolderKanban, Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { StageBadge } from '../../components/stage/stage-badge';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatIntake, toDateInput } from '../../lib/format';
import { applyServerErrors, errorMessage } from '../../lib/forms';
import { queryKeys } from '../../lib/queries';
import type { StudentDetail } from '../../lib/types';

type ProfileForm = {
  firstName: string;
  middleName: string;
  lastName: string;
  phone: string;
  email: string;
  dateOfBirth: string;
  gender: string;
  address: string;
  guardianName: string;
  guardianPhone: string;
  passportNumber: string;
  passportExpiry: string;
  notes: string;
};

function toForm(s: StudentDetail): ProfileForm {
  return {
    firstName: s.firstName,
    middleName: s.middleName ?? '',
    lastName: s.lastName,
    phone: s.phone,
    email: s.email ?? '',
    dateOfBirth: toDateInput(s.dateOfBirth),
    gender: s.gender ?? '',
    address: s.address ?? '',
    guardianName: s.guardianName ?? '',
    guardianPhone: s.guardianPhone ?? '',
    passportNumber: s.passportNumber ?? '',
    passportExpiry: toDateInput(s.passportExpiry),
    notes: s.notes ?? '',
  };
}

/** Empty strings become null so optional fields can be cleared. */
function toPayload(v: ProfileForm) {
  const n = (s: string) => (s.trim() ? s.trim() : null);
  return {
    firstName: v.firstName,
    middleName: n(v.middleName),
    lastName: v.lastName,
    phone: v.phone,
    email: n(v.email),
    dateOfBirth: n(v.dateOfBirth),
    gender: n(v.gender),
    address: n(v.address),
    guardianName: n(v.guardianName),
    guardianPhone: n(v.guardianPhone),
    passportNumber: n(v.passportNumber),
    passportExpiry: n(v.passportExpiry),
    notes: n(v.notes),
  };
}

export function StudentDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const canWrite = useCan('student.write');
  const canOpenCase = useCan('case.write');
  const queryClient = useQueryClient();
  const student = useQuery({
    queryKey: queryKeys.student(id),
    queryFn: () => api<StudentDetail>(`/students/${id}`),
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [newCase, setNewCase] = useState(false);

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isDirty },
  } = useForm<ProfileForm>();
  useEffect(() => {
    if (student.data) reset(toForm(student.data));
  }, [student.data, reset]);

  const save = useMutation({
    mutationFn: (v: ProfileForm) => api(`/students/${id}`, { method: 'PATCH', body: toPayload(v) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.students }),
    onError: (err) => setFormError(applyServerErrors(err, setError)),
  });

  if (student.isPending) return <LoadingState />;
  if (student.isError) return <ErrorState onRetry={() => void student.refetch()} />;
  const s = student.data;

  const text = (
    name: keyof ProfileForm,
    label: string,
    opts: { optional?: boolean; type?: string; span?: boolean } = {},
  ) => (
    <Field
      label={label}
      optional={opts.optional}
      error={errors[name]?.message}
      className={opts.span ? 'sm:col-span-2' : undefined}
    >
      {(a) => <Input {...a} type={opts.type ?? 'text'} {...register(name)} />}
    </Field>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-ink">
            {s.firstName} {s.middleName ? `${s.middleName} ` : ''}
            {s.lastName}
          </h1>
          <p className="tabular mt-1 text-sm text-muted">
            {s.phone} · {s.branch.name}
          </p>
        </div>
        {canWrite && <PortalInvite studentId={s.id} email={s.email} />}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <form
          className="lg:col-span-2"
          noValidate
          onSubmit={handleSubmit((v) => {
            setFormError(null);
            save.mutate(v);
          })}
        >
          <Card>
            <CardHeader title={t('students.profile')} />
            <fieldset disabled={!canWrite} className="grid gap-4 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <FormError message={formError} />
              </div>
              {text('firstName', t('fields.firstName'))}
              {text('middleName', t('fields.middleName'), { optional: true })}
              {text('lastName', t('fields.lastName'))}
              {text('phone', t('fields.phone'), { type: 'tel' })}
              {text('email', t('fields.email'), { optional: true, type: 'email' })}
              {text('dateOfBirth', t('fields.dateOfBirth'), { optional: true, type: 'date' })}
              {text('gender', t('fields.gender'), { optional: true })}
              {text('address', t('fields.address'), { optional: true, span: true })}
              {text('guardianName', t('fields.guardianName'), { optional: true })}
              {text('guardianPhone', t('fields.guardianPhone'), { optional: true, type: 'tel' })}
              {text('passportNumber', t('fields.passportNumber'), { optional: true })}
              {text('passportExpiry', t('fields.passportExpiry'), { optional: true, type: 'date' })}
              <Field label={t('fields.notes')} optional className="sm:col-span-2">
                {(a) => (
                  <textarea
                    {...a}
                    rows={3}
                    className="block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none"
                    {...register('notes')}
                  />
                )}
              </Field>
              {canWrite && (
                <div className="flex justify-end sm:col-span-2">
                  <Button type="submit" loading={save.isPending} disabled={!isDirty}>
                    {save.isPending ? t('common.saving') : t('common.save')}
                  </Button>
                </div>
              )}
            </fieldset>
          </Card>
        </form>

        <Card>
          <CardHeader
            title={t('students.cases')}
            actions={
              canOpenCase && (
                <Button size="sm" variant="secondary" onClick={() => setNewCase(true)}>
                  <Plus className="size-4" aria-hidden="true" />
                  {t('cases.newCase')}
                </Button>
              )
            }
          />
          {s.cases.length === 0 ? (
            <EmptyState icon={FolderKanban} title={t('students.noCases')} />
          ) : (
            <ul className="divide-y divide-border">
              {s.cases.map((c) => (
                <li key={c.id} className="px-5 py-3 text-sm">
                  <Link
                    to={`/cases/${c.id}`}
                    className="flex items-center justify-between gap-2 hover:underline"
                  >
                    <span>
                      <span className="font-mono text-xs text-subtle">{c.caseNumber}</span>{' '}
                      {destinationName(c.destinationCountry)} ·{' '}
                      <span className="tabular">{formatIntake(c.intakeYear, c.intakeMonth)}</span>
                    </span>
                    <StageBadge stage={c.stage} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      {newCase && <NewCaseModal studentId={s.id} onClose={() => setNewCase(false)} />}
    </div>
  );
}

function NewCaseModal({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();
  const [form, setForm] = useState({
    destinationCountry: 'AU',
    intakeYear: year + 1,
    intakeMonth: 2,
    studyLevel: '',
  });
  const create = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/cases', {
        method: 'POST',
        body: { studentId, ...form, studyLevel: form.studyLevel || null },
      }),
    onSuccess: async (c) => {
      await queryClient.invalidateQueries();
      navigate(`/cases/${c.id}`);
    },
  });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('cases.newCase')}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          create.mutate();
        }}
      >
        <FormError message={create.error ? (create.error as Error).message : null} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.destination')}>
            {(a) => (
              <Select
                {...a}
                value={form.destinationCountry}
                onChange={(e) => setForm({ ...form, destinationCountry: e.target.value })}
              >
                {DESTINATIONS.map((d) => (
                  <option key={d.code} value={d.code}>
                    {d.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.level')} optional>
            {(a) => (
              <Select
                {...a}
                value={form.studyLevel}
                onChange={(e) => setForm({ ...form, studyLevel: e.target.value })}
              >
                <option value="">{t('common.notSet')}</option>
                {STUDY_LEVELS.map((l) => (
                  <option key={l} value={l}>
                    {t(`levels.${l}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.intakeYear')}>
            {(a) => (
              <Select
                {...a}
                value={form.intakeYear}
                onChange={(e) => setForm({ ...form, intakeYear: Number(e.target.value) })}
              >
                {[year, year + 1, year + 2].map((y) => (
                  <option key={y}>{y}</option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('fields.intakeMonth')}>
            {(a) => (
              <Select
                {...a}
                value={form.intakeMonth}
                onChange={(e) => setForm({ ...form, intakeMonth: Number(e.target.value) })}
              >
                {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
                  <option key={m} value={m}>
                    {t(`months.${m}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={create.isPending}>
            {t('common.create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Sends the student a sign-in link for the portal (needs an email address). */
function PortalInvite({ studentId, email }: { studentId: string; email: string | null }) {
  const { t } = useTranslation();
  const invite = useMutation({
    mutationFn: () => api(`/students/${studentId}/portal-invite`, { method: 'POST' }),
  });
  return (
    <div className="text-right">
      <Button
        variant="secondary"
        size="sm"
        disabled={!email}
        title={email ? undefined : t('portal.inviteNeedsEmail')}
        loading={invite.isPending}
        onClick={() => invite.mutate()}
      >
        {t('portal.invite')}
      </Button>
      {invite.isSuccess && (
        <p className="mt-1 text-xs text-success-ink">{t('portal.invited', { email })}</p>
      )}
      {invite.error && (
        <p className="mt-1 text-xs text-danger-ink">{errorMessage(invite.error, t)}</p>
      )}
    </div>
  );
}
