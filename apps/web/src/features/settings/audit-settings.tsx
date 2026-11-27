import type { Paginated } from '@krama/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ScrollText } from 'lucide-react';
import { Fragment, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import { Input, Select } from '../../components/ui/field';
import { Card, CardHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { formatDateTime } from '../../lib/format';
import { cn } from '../../lib/forms';
import { toQueryString } from '../../lib/queries';

interface AuditEntry {
  id: string;
  action: string;
  entityType: string;
  entityId: string | null;
  actorType: 'USER' | 'STUDENT' | 'SYSTEM' | 'PUBLIC';
  actorStudentId: string | null;
  actorUser: { id: string; name: string } | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
  ip: string | null;
  createdAt: string;
}

const ENTITY_TYPES = [
  'Case',
  'Student',
  'Enquiry',
  'Agreement',
  'Payment',
  'Refund',
  'Document',
  'Complaint',
  'User',
  'Branch',
  'Organization',
  'Export',
];

const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));

/** Owners only: every change, sign-in and export, with before/after values. */
export function AuditSettings() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  const [expanded, setExpanded] = useState<string | null>(null);
  const filters = {
    entityType: params.get('entityType') ?? '',
    action: params.get('action') ?? '',
    from: params.get('from') ?? '',
    to: params.get('to') ?? '',
    page: Number(params.get('page') ?? 1),
  };
  const set = (patch: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v) next.set(k, v);
      else next.delete(k);
    }
    if (!('page' in patch)) next.delete('page');
    setParams(next);
  };
  const qs = toQueryString({ ...filters, pageSize: 50 });
  const log = useQuery({
    queryKey: ['audit-logs', qs],
    queryFn: () => api<Paginated<AuditEntry>>(`/audit-logs${qs}`),
    placeholderData: keepPreviousData,
  });

  const actor = (e: AuditEntry) =>
    e.actorUser?.name ??
    (e.actorType === 'STUDENT'
      ? t('audit.student')
      : e.actorType === 'SYSTEM'
        ? t('cases.system')
        : t('audit.public'));

  return (
    <Card>
      <CardHeader title={t('settings.audit')} description={t('audit.description')} />
      <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('audit.record')}</span>
          <Select value={filters.entityType} onChange={(e) => set({ entityType: e.target.value })}>
            <option value="">{t('common.all')}</option>
            {ENTITY_TYPES.map((x) => (
              <option key={x} value={x}>
                {x}
              </option>
            ))}
          </Select>
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('audit.action')}</span>
          <Input
            placeholder="payment.void"
            defaultValue={filters.action}
            onChange={(e) => set({ action: e.target.value })}
          />
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('payments.from')}</span>
          <Input type="date" value={filters.from} onChange={(e) => set({ from: e.target.value })} />
        </label>
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('payments.to')}</span>
          <Input type="date" value={filters.to} onChange={(e) => set({ to: e.target.value })} />
        </label>
      </div>
      {log.isPending ? (
        <LoadingState />
      ) : log.isError ? (
        <ErrorState onRetry={() => void log.refetch()} />
      ) : log.data.items.length === 0 ? (
        <EmptyState icon={ScrollText} title={t('audit.empty')} />
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead className={table.thead}>
                <tr>
                  <th className={table.th}>{t('audit.when')}</th>
                  <th className={table.th}>{t('audit.who')}</th>
                  <th className={table.th}>{t('audit.action')}</th>
                  <th className={table.th}>{t('audit.record')}</th>
                </tr>
              </thead>
              <tbody className={table.tbody}>
                {log.data.items.map((e) => {
                  const changed = Object.keys({ ...(e.before ?? {}), ...(e.after ?? {}) });
                  return (
                    <Fragment key={e.id}>
                      <tr className={table.tr}>
                        <td className={cn(table.td, 'tabular whitespace-nowrap')}>
                          {formatDateTime(e.createdAt)}
                        </td>
                        <td className={table.td}>
                          {actor(e)}
                          {e.ip && <span className="block text-xs text-subtle">{e.ip}</span>}
                        </td>
                        <td className={cn(table.td, 'font-mono text-xs')}>{e.action}</td>
                        <td className={table.td}>
                          {e.entityType}
                          {changed.length > 0 && (
                            <button
                              type="button"
                              aria-expanded={expanded === e.id}
                              className="ml-2 text-xs font-medium text-primary hover:underline"
                              onClick={() => setExpanded(expanded === e.id ? null : e.id)}
                            >
                              {t('audit.changes', { count: changed.length })}
                            </button>
                          )}
                        </td>
                      </tr>
                      {expanded === e.id && (
                        <tr>
                          <td colSpan={4} className="bg-surface px-4 py-3">
                            <table className="w-full text-xs">
                              <thead className="text-left text-subtle">
                                <tr>
                                  <th className="pb-1 font-medium">{t('audit.field')}</th>
                                  <th className="pb-1 font-medium">{t('audit.before')}</th>
                                  <th className="pb-1 font-medium">{t('audit.after')}</th>
                                </tr>
                              </thead>
                              <tbody>
                                {changed.map((k) => (
                                  <tr key={k} className="align-top">
                                    <td className="py-0.5 pr-3 font-mono text-ink">{k}</td>
                                    <td className="py-0.5 pr-3 break-all text-muted">
                                      {e.before ? show(e.before[k]) : ''}
                                    </td>
                                    <td className="py-0.5 break-all text-ink">
                                      {e.after ? show(e.after[k]) : ''}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination
            page={log.data.page}
            pageSize={log.data.pageSize}
            total={log.data.total}
            onPage={(p) => set({ page: String(p) })}
          />
        </>
      )}
    </Card>
  );
}
