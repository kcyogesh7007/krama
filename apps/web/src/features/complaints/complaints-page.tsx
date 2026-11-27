import {
  COMPLAINT_CATEGORIES,
  COMPLAINT_CHANNELS,
  COMPLAINT_STATUSES,
  type ComplaintCategory,
  type ComplaintStatus,
  type Paginated,
} from '@krama/shared';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareWarning, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useBranchFilter } from '../../app/branch-context';
import { Button } from '../../components/ui/button';
import { Field, FormError, Input, Select } from '../../components/ui/field';
import { Badge, Card, Modal, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { ApiError, api } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatBsDate, formatDate, instantForNepalDate, todayInNepal } from '../../lib/format';
import { cn, errorMessage } from '../../lib/forms';
import { toQueryString, useAssignableStaff } from '../../lib/queries';
import { useNow } from '../../lib/use-now';

interface Complaint {
  id: string;
  referenceNumber: string;
  complainantName: string;
  complainantContact: string | null;
  channel: string;
  receivedAt: string;
  category: ComplaintCategory;
  description: string;
  status: ComplaintStatus;
  resolution: string | null;
  resolvedAt: string | null;
  branchId: string;
  branch: { id: string; name: string };
  student: { id: string; firstName: string; lastName: string } | null;
  case: { id: string; caseNumber: string } | null;
  assignedTo: { id: string; name: string } | null;
}

const KEY = ['complaints'] as const;
const TONE: Record<ComplaintStatus, 'warning' | 'primary' | 'success' | 'neutral'> = {
  OPEN: 'warning',
  IN_PROGRESS: 'primary',
  RESOLVED: 'success',
  CLOSED: 'neutral',
};
const textarea =
  'block w-full rounded-md border border-border px-3 py-2 text-sm focus:border-primary focus:ring-2 focus:ring-primary/20 focus:outline-none';

/** The complaints register: every complaint as received, and what was done about it. */
export function ComplaintsPage() {
  const { t } = useTranslation();
  const canWrite = useCan('complaint.write');
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<Complaint | null>(null);
  const status = params.get('status') ?? '';
  const page = Number(params.get('page') ?? 1);
  const qs = toQueryString({ status, branchId, page, pageSize: 25, q: params.get('q') });
  const list = useQuery({
    queryKey: [...KEY, qs],
    queryFn: () => api<Paginated<Complaint>>(`/complaints${qs}`),
    placeholderData: keepPreviousData,
  });
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('complaints.title')}
        description={t('complaints.description')}
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t('complaints.new')}
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <label className="min-w-48 flex-1">
            <span className="mb-1 block text-xs text-subtle">{t('common.search')}</span>
            <Input
              type="search"
              placeholder={t('complaints.searchPlaceholder')}
              defaultValue={params.get('q') ?? ''}
              onChange={(e) => set({ q: e.target.value })}
            />
          </label>
          <label>
            <span className="mb-1 block text-xs text-subtle">{t('complaints.status')}</span>
            <Select value={status} onChange={(e) => set({ status: e.target.value })}>
              <option value="">{t('common.all')}</option>
              {COMPLAINT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`complaintStatus.${s}`)}
                </option>
              ))}
            </Select>
          </label>
        </div>
        {list.isPending ? (
          <LoadingState />
        ) : list.isError ? (
          <ErrorState onRetry={() => void list.refetch()} />
        ) : list.data.items.length === 0 ? (
          <EmptyState
            icon={MessageSquareWarning}
            title={t('complaints.empty')}
            body={t('complaints.emptyBody')}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th className={table.th}>{t('complaints.reference')}</th>
                    <th className={table.th}>{t('complaints.received')}</th>
                    <th className={table.th}>{t('complaints.complainant')}</th>
                    <th className={table.th}>{t('complaints.category')}</th>
                    <th className={table.th}>{t('complaints.assignedTo')}</th>
                    <th className={table.th}>{t('complaints.status')}</th>
                  </tr>
                </thead>
                <tbody className={table.tbody}>
                  {list.data.items.map((c) => (
                    <tr
                      key={c.id}
                      className={cn(table.tr, 'cursor-pointer')}
                      onClick={() => setOpen(c)}
                    >
                      <td className={cn(table.td, 'font-mono text-xs')}>
                        <button
                          type="button"
                          className="hover:underline"
                          onClick={() => setOpen(c)}
                        >
                          {c.referenceNumber}
                        </button>
                      </td>
                      <td className={cn(table.td, 'tabular whitespace-nowrap')}>
                        {formatDate(c.receivedAt)}
                        <span className="block text-xs text-subtle">
                          {formatBsDate(c.receivedAt)} BS
                        </span>
                      </td>
                      <td className={table.td}>
                        <p className="text-ink">{c.complainantName}</p>
                        {c.case && (
                          <p className="font-mono text-xs text-subtle">{c.case.caseNumber}</p>
                        )}
                      </td>
                      <td className={table.td}>{t(`complaintCategory.${c.category}`)}</td>
                      <td className={table.td}>{c.assignedTo?.name ?? t('common.unassigned')}</td>
                      <td className={table.td}>
                        <Badge tone={TONE[c.status]}>{t(`complaintStatus.${c.status}`)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={list.data.page}
              pageSize={list.data.pageSize}
              total={list.data.total}
              onPage={(p) => set({ page: String(p) })}
            />
          </>
        )}
      </Card>
      {creating && <NewComplaintModal onClose={() => setCreating(false)} />}
      {open && (
        <ComplaintModal complaint={open} canWrite={canWrite} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}

function NewComplaintModal({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation();
  const now = useNow();
  const queryClient = useQueryClient();
  const [form, setForm] = useState({
    complainantName: '',
    complainantContact: '',
    channel: 'WALK_IN',
    date: todayInNepal(now),
    category: 'SERVICE_QUALITY',
    description: '',
    caseNumber: '',
  });
  const save = useMutation({
    mutationFn: () =>
      api('/complaints', {
        method: 'POST',
        body: {
          complainantName: form.complainantName.trim(),
          complainantContact: form.complainantContact.trim() || null,
          channel: form.channel,
          receivedAt: instantForNepalDate(form.date),
          category: form.category,
          description: form.description.trim(),
          caseNumber: form.caseNumber.trim() || null,
        },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
  });
  const fieldError = (name: string) =>
    save.error instanceof ApiError
      ? save.error.body.details?.find((d) => d.field === name)?.messages[0]
      : undefined;
  const upd = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  return (
    <Modal
      open
      size="lg"
      onOpenChange={(o) => !o && onClose()}
      title={t('complaints.new')}
      description={t('complaints.newHint')}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (form.complainantName.trim() && form.description.trim()) save.mutate();
        }}
      >
        <FormError
          message={save.error && !fieldError('caseNumber') ? errorMessage(save.error, t) : null}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('complaints.complainant')} hint={t('complaints.complainantHint')}>
            {(a) => (
              <Input
                {...a}
                required
                value={form.complainantName}
                onChange={upd('complainantName')}
              />
            )}
          </Field>
          <Field label={t('complaints.contact')} optional>
            {(a) => (
              <Input {...a} value={form.complainantContact} onChange={upd('complainantContact')} />
            )}
          </Field>
          <Field label={t('complaints.channel')}>
            {(a) => (
              <Select {...a} value={form.channel} onChange={upd('channel')}>
                {COMPLAINT_CHANNELS.map((c) => (
                  <option key={c} value={c}>
                    {t(`complaintChannel.${c}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t('complaints.received')}>
            {(a) => (
              <Input
                {...a}
                type="date"
                max={todayInNepal(now)}
                value={form.date}
                onChange={upd('date')}
              />
            )}
          </Field>
          <Field label={t('complaints.category')}>
            {(a) => (
              <Select {...a} value={form.category} onChange={upd('category')}>
                {COMPLAINT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {t(`complaintCategory.${c}`)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            label={t('complaints.case')}
            optional
            hint={t('complaints.caseHint')}
            error={fieldError('caseNumber')}
          >
            {(a) => (
              <Input
                {...a}
                placeholder="C-00042"
                value={form.caseNumber}
                onChange={upd('caseNumber')}
              />
            )}
          </Field>
        </div>
        <Field label={t('complaints.descriptionLabel')} hint={t('complaints.descriptionHint')}>
          {(a) => (
            <textarea
              {...a}
              rows={5}
              required
              className={textarea}
              value={form.description}
              onChange={upd('description')}
            />
          )}
        </Field>
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" loading={save.isPending}>
            {t('complaints.record')}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function ComplaintModal({
  complaint: c,
  canWrite,
  onClose,
}: {
  complaint: Complaint;
  canWrite: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { staff } = useAssignableStaff(c.branchId);
  const [status, setStatus] = useState<ComplaintStatus>(c.status);
  const [assignedToId, setAssignee] = useState(c.assignedTo?.id ?? '');
  const [resolution, setResolution] = useState(c.resolution ?? '');
  const closed = c.status === 'CLOSED';
  const needsResolution = (status === 'RESOLVED' || status === 'CLOSED') && !resolution.trim();
  const save = useMutation({
    mutationFn: () =>
      api(`/complaints/${c.id}`, {
        method: 'PATCH',
        body: { status, assignedToId: assignedToId || null, resolution: resolution.trim() || null },
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: KEY });
      onClose();
    },
  });

  return (
    <Modal open size="lg" onOpenChange={(o) => !o && onClose()} title={c.referenceNumber}>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
          <dt className="text-subtle">{t('complaints.received')}</dt>
          <dd className="tabular text-ink">
            {formatDate(c.receivedAt)} ({formatBsDate(c.receivedAt)} BS) ·{' '}
            {t(`complaintChannel.${c.channel}`)}
          </dd>
          <dt className="text-subtle">{t('complaints.complainant')}</dt>
          <dd className="text-ink">
            {c.complainantName}
            {c.complainantContact && ` · ${c.complainantContact}`}
          </dd>
          <dt className="text-subtle">{t('complaints.category')}</dt>
          <dd className="text-ink">{t(`complaintCategory.${c.category}`)}</dd>
          {c.case && (
            <>
              <dt className="text-subtle">{t('complaints.case')}</dt>
              <dd>
                <Link to={`/cases/${c.case.id}`} className="font-mono text-primary hover:underline">
                  {c.case.caseNumber}
                </Link>
                {c.student && ` · ${c.student.firstName} ${c.student.lastName}`}
              </dd>
            </>
          )}
          <dt className="text-subtle">{t('fields.branch')}</dt>
          <dd className="text-ink">{c.branch.name}</dd>
        </dl>
        <div>
          <p className="mb-1 text-xs font-medium text-subtle">{t('complaints.descriptionLabel')}</p>
          <p className="rounded-md bg-surface p-3 whitespace-pre-line text-ink">{c.description}</p>
        </div>

        {closed || !canWrite ? (
          c.resolution && (
            <div>
              <p className="mb-1 text-xs font-medium text-subtle">{t('complaints.resolution')}</p>
              <p className="whitespace-pre-line text-ink">{c.resolution}</p>
              {c.resolvedAt && <p className="text-xs text-subtle">{formatDate(c.resolvedAt)}</p>}
            </div>
          )
        ) : (
          <form
            className="space-y-4 border-t border-border pt-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!needsResolution) save.mutate();
            }}
          >
            <FormError message={errorMessage(save.error, t)} />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label={t('complaints.status')}>
                {(a) => (
                  <Select
                    {...a}
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ComplaintStatus)}
                  >
                    {COMPLAINT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {t(`complaintStatus.${s}`)}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t('complaints.assignedTo')}>
                {(a) => (
                  <Select {...a} value={assignedToId} onChange={(e) => setAssignee(e.target.value)}>
                    <option value="">{t('common.unassigned')}</option>
                    {staff.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            </div>
            <Field
              label={t('complaints.resolution')}
              optional={!(status === 'RESOLVED' || status === 'CLOSED')}
              error={needsResolution ? t('complaints.resolutionRequired') : undefined}
            >
              {(a) => (
                <textarea
                  {...a}
                  rows={4}
                  className={textarea}
                  value={resolution}
                  onChange={(e) => setResolution(e.target.value)}
                />
              )}
            </Field>
            <p className="text-xs text-subtle">{t('complaints.immutableNote')}</p>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={onClose}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={save.isPending} disabled={needsResolution}>
                {t('common.save')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
