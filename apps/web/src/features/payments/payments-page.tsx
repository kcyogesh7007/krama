import { type Paginated, PAYMENT_METHODS, REFUND_STATUSES } from '@krama/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Banknote } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useBranchFilter } from '../../app/branch-context';
import { Input, Select } from '../../components/ui/field';
import { Badge, Card, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { formatBsDate, formatDate, formatMoney } from '../../lib/format';
import { cn } from '../../lib/forms';
import { queryKeys, toQueryString } from '../../lib/queries';
import type { LedgerPayment, Refund } from '../../lib/types';
import { REFUND_TONE } from './finance-card';

/** The payments ledger, and the refunds waiting for someone. */
export function PaymentsPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'refunds' ? 'refunds' : 'ledger';

  const setTab = (next: string) => setParams(next === 'ledger' ? {} : { tab: next });
  return (
    <div className="space-y-6">
      <PageHeader title={t('payments.title')} description={t('payments.description')} />
      <nav className="flex gap-1 border-b border-border" aria-label={t('payments.title')}>
        {(['ledger', 'refunds'] as const).map((key) => (
          <button
            key={key}
            type="button"
            aria-current={tab === key ? 'page' : undefined}
            onClick={() => setTab(key)}
            className={cn(
              '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
              tab === key
                ? 'border-primary text-primary'
                : 'border-transparent text-muted hover:text-ink',
            )}
          >
            {t(`payments.tab.${key}`)}
          </button>
        ))}
      </nav>
      {tab === 'ledger' ? <Ledger /> : <RefundsQueue />}
    </div>
  );
}

function Ledger() {
  const { t } = useTranslation();
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const filters = {
    q: params.get('q') ?? '',
    method: params.get('method') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    includeVoided: params.get('includeVoided') === 'true',
    page: Number(params.get('page') ?? 1),
  };
  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };

  const qs = toQueryString({ ...filters, branchId, pageSize: 50 });
  const ledger = useQuery({
    queryKey: [...queryKeys.payments, qs],
    queryFn: () => api<Paginated<LedgerPayment> & { totalPaisa: number }>(`/payments${qs}`),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
        <label className="min-w-48 flex-1">
          <span className="mb-1 block text-xs text-subtle">{t('common.search')}</span>
          <Input
            type="search"
            placeholder={t('payments.searchPlaceholder')}
            defaultValue={filters.q}
            onChange={(e) => set({ q: e.target.value })}
          />
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('payments.method')}</span>
          <Select value={filters.method} onChange={(e) => set({ method: e.target.value })}>
            <option value="">{t('common.any')}</option>
            {PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {t(`paymentMethods.${m}`)}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('payments.from')}</span>
          <Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('payments.to')}</span>
          <Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
        <label className="flex h-9 items-center gap-2 text-sm text-muted">
          <input
            type="checkbox"
            checked={filters.includeVoided}
            onChange={(e) => set({ includeVoided: e.target.checked ? 'true' : null })}
          />
          {t('payments.includeVoided')}
        </label>
      </div>

      {ledger.isPending ? (
        <LoadingState />
      ) : ledger.isError ? (
        <ErrorState onRetry={() => void ledger.refetch()} />
      ) : ledger.data.items.length === 0 ? (
        <EmptyState icon={Banknote} title={t('payments.empty')} body={t('payments.emptyBody')} />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>{t('payments.receiptNo')}</th>
                  <th className={table.th}>{t('payments.date')}</th>
                  <th className={table.th}>{t('payments.student')}</th>
                  <th className={table.th}>{t('payments.method')}</th>
                  <th className={table.th}>{t('payments.reference')}</th>
                  <th className={cn(table.th, 'text-right')}>{t('payments.amount')}</th>
                </tr>
              </thead>
              <tbody className={table.tbody}>
                {ledger.data.items.map((p) => (
                  <tr key={p.id} className={cn(table.tr, p.voidedAt && 'text-subtle')}>
                    <td className={cn(table.td, 'tabular font-mono text-xs')}>
                      {p.receiptNumber}
                      {p.voidedAt && (
                        <span className="ml-2">
                          <Badge>{t('payments.voided')}</Badge>
                        </span>
                      )}
                    </td>
                    <td className={cn(table.td, 'tabular whitespace-nowrap')}>
                      {formatDate(p.receivedAt)}
                      <span className="block text-xs text-subtle">
                        {formatBsDate(p.receivedAt)} BS
                      </span>
                    </td>
                    <td className={table.td}>
                      <Link
                        to={`/cases/${p.case.id}`}
                        className="font-medium text-ink hover:underline"
                      >
                        {p.case.student.firstName} {p.case.student.lastName}
                      </Link>
                      <span className="block font-mono text-xs text-subtle">
                        {p.case.caseNumber}
                      </span>
                    </td>
                    <td className={table.td}>{t(`paymentMethods.${p.method}`)}</td>
                    <td className={cn(table.td, 'font-mono text-xs')}>{p.referenceNumber}</td>
                    <td
                      className={cn(table.td, 'tabular text-right', p.voidedAt && 'line-through')}
                    >
                      {formatMoney(p.amountPaisa)}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t border-border font-medium">
                  <td className={table.td} colSpan={5}>
                    {t('payments.totalFiltered')}
                  </td>
                  <td className={cn(table.td, 'tabular text-right')}>
                    {formatMoney(ledger.data.totalPaisa)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <Pagination
            page={ledger.data.page}
            pageSize={ledger.data.pageSize}
            total={ledger.data.total}
            onPage={(page) => set({ page: String(page) })}
          />
        </>
      )}
    </Card>
  );
}

function RefundsQueue() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const status = params.get('status') ?? 'REQUESTED';
  const page = Number(params.get('page') ?? 1);
  const qs = toQueryString({ status, page, pageSize: 25 });
  const refunds = useQuery({
    queryKey: [...queryKeys.refunds, qs],
    queryFn: () => api<Paginated<Refund>>(`/refunds${qs}`),
    placeholderData: keepPreviousData,
  });

  return (
    <Card>
      <div className="border-b border-border p-4">
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('refunds.status')}</span>
          <Select
            value={status}
            onChange={(e) => setParams({ tab: 'refunds', status: e.target.value })}
            className="max-w-48"
          >
            {REFUND_STATUSES.map((s) => (
              <option key={s} value={s}>
                {t(`refundStatus.${s}`)}
              </option>
            ))}
          </Select>
        </label>
      </div>
      {refunds.isPending ? (
        <LoadingState />
      ) : refunds.isError ? (
        <ErrorState onRetry={() => void refunds.refetch()} />
      ) : refunds.data.items.length === 0 ? (
        <EmptyState icon={Banknote} title={t('refunds.empty')} body={t('refunds.emptyBody')} />
      ) : (
        <>
          <ul className="divide-y divide-border">
            {refunds.data.items.map((r) => (
              <li
                key={r.id}
                className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm"
              >
                <div>
                  {r.case && (
                    <Link
                      to={`/cases/${r.case.id}`}
                      className="font-medium text-ink hover:underline"
                    >
                      {r.case.student.firstName} {r.case.student.lastName} · {r.case.caseNumber}
                    </Link>
                  )}
                  <p className="text-muted">
                    {r.reason} · {t('cases.by', { name: r.requestedBy.name })} ·{' '}
                    {formatDate(r.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className="tabular font-medium text-ink">{formatMoney(r.amountPaisa)}</span>
                  <Badge tone={REFUND_TONE[r.status]}>{t(`refundStatus.${r.status}`)}</Badge>
                </div>
              </li>
            ))}
          </ul>
          <p className="border-t border-border px-5 py-3 text-xs text-subtle">
            {t('refunds.actOnCase')}
          </p>
          <Pagination
            page={refunds.data.page}
            pageSize={refunds.data.pageSize}
            total={refunds.data.total}
            onPage={(p) => setParams({ tab: 'refunds', status, page: String(p) })}
          />
        </>
      )}
    </Card>
  );
}
