import { DESTINATIONS, destinationName, STUDY_LEVELS } from '@krama/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, CalendarPlus, Check } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, Modal } from '../../components/ui/layout';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatDate, formatDateTime, formatIntake } from '../../lib/format';
import { queryKeys, useAssignableStaff } from '../../lib/queries';
import type { EnquiryDetail } from '../../lib/types';
import { useNow } from '../../lib/use-now';
import { STATUS_TONE } from './enquiries-list-page';

const textarea =
  'block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none';

export function EnquiryDetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  const canWrite = useCan('enquiry.write');
  const canWriteCases = useCan('case.write');
  const canWriteStudents = useCan('student.write');
  const canConvert = canWriteCases && canWriteStudents;
  const queryClient = useQueryClient();
  const enquiry = useQuery({
    queryKey: queryKeys.enquiry(id),
    queryFn: () => api<EnquiryDetail>(`/enquiries/${id}`),
  });
  const { staff } = useAssignableStaff(enquiry.data?.branchId);
  const [modal, setModal] = useState<'followUp' | 'convert' | 'lost' | null>(null);
  const now = useNow();

  const refresh = () => queryClient.invalidateQueries({ queryKey: queryKeys.enquiries });
  const assign = useMutation({
    mutationFn: (userId: string | null) =>
      api(`/enquiries/${id}/assign`, { method: 'POST', body: { userId } }),
    onSuccess: refresh,
  });
  const setStatus = useMutation({
    mutationFn: (status: string) => api(`/enquiries/${id}`, { method: 'PATCH', body: { status } }),
    onSuccess: refresh,
  });
  const complete = useMutation({
    mutationFn: (followUpId: string) =>
      api(`/enquiries/${id}/follow-ups/${followUpId}/complete`, { method: 'POST', body: {} }),
    onSuccess: refresh,
  });

  if (enquiry.isPending) return <LoadingState />;
  if (enquiry.isError) return <ErrorState onRetry={() => void enquiry.refetch()} />;
  const e = enquiry.data;
  const open = e.status !== 'CONVERTED';
  const editable = open && canWrite;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-ink">
            {e.fullName}
            <Badge tone={STATUS_TONE[e.status]}>{t(`enquiryStatus.${e.status}`)}</Badge>
          </h1>
          <p className="mt-1 text-sm text-muted">
            {t(`sources.${e.source}`)} · {e.branch.name} ·{' '}
            <span className="tabular">{formatDate(e.createdAt)}</span>
          </p>
        </div>
        {editable && (
          <div className="flex gap-2">
            {e.status !== 'LOST' && (
              <Button variant="danger" onClick={() => setModal('lost')}>
                {t('enquiries.markLost')}
              </Button>
            )}
            {canConvert && (
              <Button onClick={() => setModal('convert')}>
                <ArrowRightLeft className="size-4" aria-hidden="true" />
                {t('enquiries.convert')}
              </Button>
            )}
          </div>
        )}
      </div>

      {e.convertedCase && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-md border border-green-200 bg-green-50 px-4 py-3 text-sm text-success-ink"
        >
          {t('enquiries.converted', { number: e.convertedCase.caseNumber })}
          <Link to={`/cases/${e.convertedCase.id}`} className="font-medium underline">
            {t('enquiries.openCase')}
          </Link>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader
            title={t('enquiries.followUps')}
            actions={
              editable && (
                <Button size="sm" variant="secondary" onClick={() => setModal('followUp')}>
                  <CalendarPlus className="size-4" aria-hidden="true" />
                  {t('enquiries.addFollowUp')}
                </Button>
              )
            }
          />
          {e.followUps.length === 0 ? (
            <EmptyState icon={CalendarPlus} title={t('enquiries.noFollowUps')} />
          ) : (
            <ul className="divide-y divide-border">
              {e.followUps.map((f) => {
                const overdue = !f.completedAt && new Date(f.dueAt).getTime() < now;
                return (
                  <li
                    key={f.id}
                    className="flex items-start justify-between gap-3 px-5 py-3 text-sm"
                  >
                    <div>
                      <p
                        className={`tabular font-medium ${overdue ? 'text-danger-ink' : 'text-ink'}`}
                      >
                        {formatDateTime(f.dueAt)}
                        {overdue && (
                          <span className="ml-2 text-xs">({t('enquiries.overdue')})</span>
                        )}
                      </p>
                      {f.note && <p className="text-muted">{f.note}</p>}
                      {f.outcome && (
                        <p className="text-muted">
                          {t('enquiries.outcome')}: {f.outcome}
                        </p>
                      )}
                      <p className="text-xs text-subtle">{f.user.name}</p>
                    </div>
                    {f.completedAt ? (
                      <Badge tone="success">{t('enquiries.done')}</Badge>
                    ) : (
                      editable && (
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={complete.isPending && complete.variables === f.id}
                          onClick={() => complete.mutate(f.id)}
                        >
                          <Check className="size-4" aria-hidden="true" />
                          {t('enquiries.complete')}
                        </Button>
                      )
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <CardHeader title={t('cases.details')} />
          <dl className="grid grid-cols-3 gap-x-3 gap-y-2 p-5 text-sm">
            <dt className="text-subtle">{t('fields.phone')}</dt>
            <dd className="tabular col-span-2">{e.phone}</dd>
            <dt className="text-subtle">{t('fields.email')}</dt>
            <dd className="col-span-2 break-all">{e.email ?? t('common.notSet')}</dd>
            <dt className="text-subtle">{t('fields.destinations')}</dt>
            <dd className="col-span-2">
              {e.interestedCountries.map(destinationName).join(', ') || t('common.notSet')}
            </dd>
            <dt className="text-subtle">{t('fields.level')}</dt>
            <dd className="col-span-2">
              {e.interestedLevel ? t(`levels.${e.interestedLevel}`) : t('common.notSet')}
            </dd>
            <dt className="text-subtle">{t('fields.intake')}</dt>
            <dd className="tabular col-span-2">
              {formatIntake(e.intakeYear, e.intakeMonth) || t('common.notSet')}
            </dd>
            {e.message && (
              <>
                <dt className="text-subtle">{t('fields.message')}</dt>
                <dd className="col-span-2 whitespace-pre-line">{e.message}</dd>
              </>
            )}
            {e.lostReason && (
              <>
                <dt className="text-subtle">{t('fields.lostReason')}</dt>
                <dd className="col-span-2">{e.lostReason}</dd>
              </>
            )}
          </dl>
          <div className="space-y-3 border-t border-border p-5">
            <label className="block text-sm">
              <span className="mb-1 block font-medium text-ink">{t('fields.assignedTo')}</span>
              <Select
                value={e.assignedTo?.id ?? ''}
                disabled={!editable || assign.isPending}
                onChange={(ev) => assign.mutate(ev.target.value || null)}
              >
                <option value="">{t('common.unassigned')}</option>
                {staff.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.name}
                  </option>
                ))}
              </Select>
            </label>
            {editable && e.status !== 'LOST' && (
              <label className="block text-sm">
                <span className="mb-1 block font-medium text-ink">{t('fields.status')}</span>
                <Select
                  value={e.status}
                  disabled={setStatus.isPending}
                  onChange={(ev) => setStatus.mutate(ev.target.value)}
                >
                  {(['NEW', 'CONTACTED', 'FOLLOW_UP'] as const).map((s) => (
                    <option key={s} value={s}>
                      {t(`enquiryStatus.${s}`)}
                    </option>
                  ))}
                </Select>
              </label>
            )}
          </div>
        </Card>
      </div>

      {modal === 'followUp' && <FollowUpModal enquiryId={id} onClose={() => setModal(null)} />}
      {modal === 'lost' && <LostModal enquiryId={id} onClose={() => setModal(null)} />}
      {modal === 'convert' && <ConvertModal enquiry={e} onClose={() => setModal(null)} />}
    </div>
  );
}

function FollowUpModal({ enquiryId, onClose }: { enquiryId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [dueAt, setDueAt] = useState('');
  const [note, setNote] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api(`/enquiries/${enquiryId}/follow-ups`, {
        method: 'POST',
        body: { dueAt: new Date(dueAt).toISOString(), note: note || null },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.enquiries });
      onClose();
    },
  });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('enquiries.addFollowUp')}>
      <form
        className="space-y-4"
        onSubmit={(ev: FormEvent) => {
          ev.preventDefault();
          save.mutate();
        }}
      >
        <FormError message={save.error ? (save.error as Error).message : null} />
        <Field label={t('enquiries.dueAt')}>
          {(a) => (
            <Input
              {...a}
              type="datetime-local"
              required
              autoFocus
              value={dueAt}
              onChange={(ev) => setDueAt(ev.target.value)}
            />
          )}
        </Field>
        <Field label={t('fields.notes')} optional>
          {(a) => (
            <textarea
              {...a}
              rows={2}
              className={textarea}
              value={note}
              onChange={(ev) => setNote(ev.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending} disabled={!dueAt}>
            {t('enquiries.addFollowUp')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function LostModal({ enquiryId, onClose }: { enquiryId: string; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const save = useMutation({
    mutationFn: () =>
      api(`/enquiries/${enquiryId}`, {
        method: 'PATCH',
        body: { status: 'LOST', lostReason: reason },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.enquiries });
      onClose();
    },
  });
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('enquiries.markLost')}>
      <form
        className="space-y-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          save.mutate();
        }}
      >
        <FormError message={save.error ? (save.error as Error).message : null} />
        <Field label={t('fields.lostReason')}>
          {(a) => (
            <textarea
              {...a}
              rows={3}
              required
              autoFocus
              className={textarea}
              value={reason}
              onChange={(ev) => setReason(ev.target.value)}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" variant="danger" loading={save.isPending} disabled={!reason.trim()}>
            {t('enquiries.markLost')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Creates student + case. If the student already exists, offers to link instead of duplicating. */
function ConvertModal({ enquiry, onClose }: { enquiry: EnquiryDetail; onClose: () => void }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const year = new Date().getFullYear();
  const [form, setForm] = useState({
    destinationCountry: enquiry.interestedCountries[0] ?? 'AU',
    intakeYear: enquiry.intakeYear ?? year + 1,
    intakeMonth: enquiry.intakeMonth ?? 2,
    studyLevel: enquiry.interestedLevel ?? '',
  });
  const [existing, setExisting] = useState<{ id: string; name: string } | null>(null);

  const convert = useMutation({
    mutationFn: (existingStudentId?: string) =>
      api<{ caseId: string }>(`/enquiries/${enquiry.id}/convert`, {
        method: 'POST',
        body: { existingStudentId, case: { ...form, studyLevel: form.studyLevel || null } },
      }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries();
      navigate(`/cases/${res.caseId}`);
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'STUDENT_EXISTS' && err.body.meta) {
        setExisting({
          id: String(err.body.meta.studentId),
          name: String(err.body.meta.studentName),
        });
      }
    },
  });
  const error =
    convert.error instanceof ApiError && convert.error.code !== 'STUDENT_EXISTS'
      ? convert.error.message
      : null;

  return (
    <Modal
      open
      onOpenChange={(o) => !o && onClose()}
      title={t('enquiries.convertTitle')}
      description={t('enquiries.convertBody')}
    >
      <form
        className="space-y-4"
        onSubmit={(ev) => {
          ev.preventDefault();
          convert.mutate(undefined);
        }}
      >
        <FormError message={error} />
        <div className="grid grid-cols-2 gap-3">
          <Field label={t('fields.destination')}>
            {(a) => (
              <Select
                {...a}
                value={form.destinationCountry}
                onChange={(ev) => setForm({ ...form, destinationCountry: ev.target.value })}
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
                onChange={(ev) => setForm({ ...form, studyLevel: ev.target.value })}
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
                onChange={(ev) => setForm({ ...form, intakeYear: Number(ev.target.value) })}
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
                onChange={(ev) => setForm({ ...form, intakeMonth: Number(ev.target.value) })}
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

        {existing && (
          <div
            role="alert"
            className="space-y-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-warning-ink"
          >
            <p>{t('enquiries.studentExists', { name: existing.name })}</p>
            <Button
              size="sm"
              variant="secondary"
              loading={convert.isPending}
              onClick={() => convert.mutate(existing.id)}
            >
              {t('enquiries.linkExisting', { name: existing.name })}
            </Button>
          </div>
        )}

        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          {!existing && (
            <Button type="submit" loading={convert.isPending}>
              {t('enquiries.convert')}
            </Button>
          )}
        </div>
      </form>
    </Modal>
  );
}
