import { destinationName, ENQUIRY_STATUSES, type Paginated } from '@krama/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Check, Copy, Inbox, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useBranchFilter } from '../../app/branch-context';
import { Button } from '../../components/ui/button';
import { Input, Select } from '../../components/ui/field';
import { Badge, Card, CardHeader, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { useCan, useUser } from '../../lib/auth';
import { formatDate, formatDateTime } from '../../lib/format';
import { queryKeys, toQueryString } from '../../lib/queries';
import type { EnquiryListItem } from '../../lib/types';
import { useNow } from '../../lib/use-now';
import { NewEnquiryModal } from './enquiry-form';

export const STATUS_TONE = {
  NEW: 'primary',
  CONTACTED: 'neutral',
  FOLLOW_UP: 'warning',
  CONVERTED: 'success',
  LOST: 'danger',
} as const;

export function EnquiriesListPage() {
  const { t } = useTranslation();
  const canWrite = useCan('enquiry.write');
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const [creating, setCreating] = useState(false);

  const filters = {
    q: params.get('q') ?? '',
    status: params.get('status') ?? 'NEW,CONTACTED,FOLLOW_UP',
    overdue: params.get('overdue') === 'true',
    page: Number(params.get('page') ?? 1),
  };
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const qs = toQueryString({ ...filters, branchId, pageSize: 25 });
  const enquiries = useQuery({
    queryKey: [...queryKeys.enquiries, qs],
    queryFn: () => api<Paginated<EnquiryListItem>>(`/enquiries${qs}`),
    placeholderData: keepPreviousData,
  });
  const now = useNow();

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('enquiries.title')}
        description={t('enquiries.description')}
        actions={
          canWrite && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" aria-hidden="true" />
              {t('enquiries.new')}
            </Button>
          )
        }
      />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <label className="min-w-48 flex-1">
            <span className="sr-only">{t('common.search')}</span>
            <Input
              type="search"
              placeholder={t('common.search')}
              defaultValue={filters.q}
              onChange={(e) => set('q', e.target.value)}
            />
          </label>
          <label className="w-48">
            <span className="mb-1 block text-xs font-medium text-subtle">{t('fields.status')}</span>
            <Select value={filters.status} onChange={(e) => set('status', e.target.value)}>
              <option value="NEW,CONTACTED,FOLLOW_UP">{t('cases.openOnly')}</option>
              <option value="">{t('common.all')}</option>
              {ENQUIRY_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`enquiryStatus.${s}`)}
                </option>
              ))}
            </Select>
          </label>
          <label className="flex h-9 items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={filters.overdue}
              onChange={(e) => set('overdue', e.target.checked ? 'true' : null)}
            />
            {t('enquiries.overdueOnly')}
          </label>
        </div>

        {enquiries.isPending ? (
          <LoadingState />
        ) : enquiries.isError ? (
          <ErrorState onRetry={() => void enquiries.refetch()} />
        ) : enquiries.data.items.length === 0 ? (
          <EmptyState
            icon={Inbox}
            title={params.size ? t('enquiries.noMatch') : t('enquiries.empty')}
            body={params.size ? undefined : t('enquiries.emptyBody')}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th scope="col" className={table.th}>
                      {t('fields.fullName')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.status')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.destinations')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.source')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.nextFollowUp')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.assignedTo')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.created')}
                    </th>
                  </tr>
                </thead>
                <tbody className={table.tbody}>
                  {enquiries.data.items.map((e) => {
                    const overdue = e.nextFollowUpAt && new Date(e.nextFollowUpAt).getTime() < now;
                    return (
                      <tr key={e.id} className={table.tr}>
                        <td className={table.td}>
                          <Link
                            to={`/enquiries/${e.id}`}
                            className="font-medium text-ink hover:underline"
                          >
                            {e.fullName}
                          </Link>
                          <p className="tabular text-xs text-subtle">{e.phone}</p>
                        </td>
                        <td className={table.td}>
                          <Badge tone={STATUS_TONE[e.status]}>
                            {t(`enquiryStatus.${e.status}`)}
                          </Badge>
                        </td>
                        <td className={table.td}>
                          {e.interestedCountries.map(destinationName).join(', ') || '–'}
                        </td>
                        <td className={table.td}>{t(`sources.${e.source}`)}</td>
                        <td className={`${table.td} tabular`}>
                          {e.nextFollowUpAt ? (
                            <span className={overdue ? 'font-medium text-danger-ink' : ''}>
                              {formatDateTime(e.nextFollowUpAt)}
                              {overdue && (
                                <span className="sr-only"> ({t('enquiries.overdue')})</span>
                              )}
                            </span>
                          ) : (
                            '–'
                          )}
                        </td>
                        <td className={table.td}>
                          {e.assignedTo?.name ?? (
                            <span className="text-subtle">{t('common.unassigned')}</span>
                          )}
                        </td>
                        <td className={`${table.td} tabular`}>{formatDate(e.createdAt)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={enquiries.data.page}
              pageSize={enquiries.data.pageSize}
              total={enquiries.data.total}
              onPage={(p) => set('page', String(p))}
            />
          </>
        )}
      </Card>

      <PublicFormCard />
      <NewEnquiryModal open={creating} onOpenChange={setCreating} />
    </div>
  );
}

function PublicFormCard() {
  const { t } = useTranslation();
  const user = useUser();
  const [copied, setCopied] = useState(false);
  const url = `${window.location.origin}/f/${user.organization.slug}`;
  return (
    <Card>
      <CardHeader title={t('enquiries.publicForm')} description={t('enquiries.publicFormBody')} />
      <div className="flex flex-wrap items-center gap-2 p-5">
        <code className="flex-1 truncate rounded bg-surface px-3 py-2 text-sm text-ink">{url}</code>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => {
            void navigator.clipboard.writeText(url).then(() => setCopied(true));
          }}
        >
          {copied ? (
            <Check className="size-4" aria-hidden="true" />
          ) : (
            <Copy className="size-4" aria-hidden="true" />
          )}
          {copied ? t('enquiries.copied') : t('enquiries.copy')}
        </Button>
      </div>
    </Card>
  );
}
