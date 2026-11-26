import { documentTypeLabel, type Paginated } from '@krama/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FolderCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useBranchFilter } from '../../app/branch-context';
import { Badge, Card, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { daysSince, formatDate } from '../../lib/format';
import { cn } from '../../lib/forms';
import { queryKeys, toQueryString } from '../../lib/queries';
import type { QueueDocument } from '../../lib/types';
import { useNow } from '../../lib/use-now';
import { DOCUMENT_TONE } from './documents-card';

const TABS = {
  verify: { status: 'UPLOADED' },
  expiring: { expiringWithinDays: 30 },
} as const;
type Tab = keyof typeof TABS;

/** The documentation officer's queue: files to check, and documents about to expire. */
export function DocumentsPage() {
  const { t } = useTranslation();
  const now = useNow();
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'expiring' ? 'expiring' : 'verify';
  const page = Number(params.get('page') ?? 1);

  const qs = toQueryString({ ...TABS[tab], branchId, page, pageSize: 25 });
  const docs = useQuery({
    queryKey: [...queryKeys.documents, qs],
    queryFn: () => api<Paginated<QueueDocument>>(`/documents${qs}`),
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('documents.title')} description={t('documents.description')} />
      <nav className="flex gap-1 border-b border-border" aria-label={t('documents.title')}>
        {(Object.keys(TABS) as Tab[]).map((key) => (
          <button
            key={key}
            type="button"
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => setParams(key === 'verify' ? {} : { tab: key })}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              tab === key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {t(`documents.tab.${key}`)}
          </button>
        ))}
      </nav>
      <Card>
        {docs.isPending ? (
          <LoadingState />
        ) : docs.isError ? (
          <ErrorState onRetry={() => void docs.refetch()} />
        ) : docs.data.items.length === 0 ? (
          <EmptyState
            icon={FolderCheck}
            title={t(`documents.empty.${tab}`)}
            body={t(`documents.emptyBody.${tab}`)}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th className={table.th}>{t('documents.type')}</th>
                    <th className={table.th}>{t('payments.student')}</th>
                    <th className={table.th}>
                      {tab === 'verify' ? t('documents.uploaded') : t('documents.expiryDate')}
                    </th>
                    <th className={table.th}>{t('documents.status')}</th>
                  </tr>
                </thead>
                <tbody className={table.tbody}>
                  {docs.data.items.map((d) => {
                    const daysLeft = d.expiresOn
                      ? Math.ceil((new Date(d.expiresOn).getTime() - now) / 86_400_000)
                      : null;
                    return (
                      <tr key={d.id} className={table.tr}>
                        <td className={table.td}>
                          <p className="font-medium text-ink">
                            {documentTypeLabel(d.documentType)}
                          </p>
                          <p className="text-xs text-subtle">{d.fileName}</p>
                        </td>
                        <td className={table.td}>
                          <Link to={`/cases/${d.case.id}`} className="text-ink hover:underline">
                            {d.case.student.firstName} {d.case.student.lastName}
                          </Link>
                          <span className="block font-mono text-xs text-subtle">
                            {d.case.caseNumber}
                          </span>
                        </td>
                        <td className={cn(table.td, 'tabular')}>
                          {tab === 'verify' ? (
                            <>
                              {formatDate(d.uploadedAt)}
                              {d.uploadedAt && (
                                <span className="block text-xs text-subtle">
                                  {t('documents.waitingDays', { count: daysSince(d.uploadedAt) })}
                                </span>
                              )}
                            </>
                          ) : (
                            <>
                              {formatDate(d.expiresOn)}
                              {daysLeft !== null && (
                                <span className="block text-xs text-warning-ink">
                                  {t('documents.daysLeft', { count: daysLeft })}
                                </span>
                              )}
                            </>
                          )}
                        </td>
                        <td className={table.td}>
                          <Badge tone={DOCUMENT_TONE[d.status]}>
                            {t(`documentStatus.${d.status}`)}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pagination
              page={docs.data.page}
              pageSize={docs.data.pageSize}
              total={docs.data.total}
              onPage={(p) => setParams({ ...(tab === 'verify' ? {} : { tab }), page: String(p) })}
            />
          </>
        )}
      </Card>
    </div>
  );
}
