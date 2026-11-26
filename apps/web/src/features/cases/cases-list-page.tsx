import {
  CASE_STAGES,
  type CaseStage,
  DESTINATIONS,
  destinationName,
  type Paginated,
} from '@krama/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { FolderKanban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { useBranchFilter } from '../../app/branch-context';
import { StageBadge } from '../../components/stage/stage-badge';
import { Input, Select } from '../../components/ui/field';
import { Card, PageHeader } from '../../components/ui/layout';
import { Pagination, table } from '../../components/ui/pagination';
import { EmptyState, ErrorState, LoadingState } from '../../components/ui/states';
import { api } from '../../lib/api';
import { daysSince, formatIntake } from '../../lib/format';
import { queryKeys, toQueryString, useAssignableStaff } from '../../lib/queries';
import type { CaseListItem } from '../../lib/types';

/** Filters live in the URL, so a filtered view can be bookmarked or shared. */
export function CasesListPage() {
  const { t } = useTranslation();
  const { branchId } = useBranchFilter();
  const [params, setParams] = useSearchParams();
  const { staff } = useAssignableStaff(branchId);

  const filters = {
    q: params.get('q') ?? '',
    stage: params.get('stage') ?? '',
    counsellorId: params.get('counsellorId') ?? '',
    destination: params.get('destination') ?? '',
    intakeYear: params.get('intakeYear') ?? '',
    open: params.get('open') !== 'false',
    page: Number(params.get('page') ?? 1),
  };
  const set = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: true });
  };

  const qs = toQueryString({ ...filters, branchId, open: filters.open, pageSize: 25 });
  const cases = useQuery({
    queryKey: [...queryKeys.cases, qs],
    queryFn: () => api<Paginated<CaseListItem>>(`/cases${qs}`),
    placeholderData: keepPreviousData,
  });
  const filtered = Boolean(
    filters.q || filters.stage || filters.counsellorId || filters.destination || filters.intakeYear,
  );

  const year = new Date().getFullYear();

  return (
    <>
      <PageHeader title={t('cases.title')} description={t('cases.description')} />
      <Card>
        <div className="flex flex-wrap items-end gap-3 border-b border-border p-4">
          <label className="min-w-48 flex-1">
            <span className="sr-only">{t('common.search')}</span>
            <Input
              type="search"
              placeholder={t('topbar.search')}
              defaultValue={filters.q}
              onChange={(e) => set('q', e.target.value)}
            />
          </label>
          <FilterSelect
            label={t('fields.stage')}
            value={filters.stage}
            onChange={(v) => set('stage', v)}
          >
            {CASE_STAGES.map((s) => (
              <option key={s} value={s}>
                {t(`stages.${s}`)}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label={t('fields.counsellor')}
            value={filters.counsellorId}
            onChange={(v) => set('counsellorId', v)}
          >
            {staff.map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label={t('fields.destination')}
            value={filters.destination}
            onChange={(v) => set('destination', v)}
          >
            {DESTINATIONS.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect
            label={t('fields.intakeYear')}
            value={filters.intakeYear}
            onChange={(v) => set('intakeYear', v)}
          >
            {[year - 1, year, year + 1, year + 2].map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </FilterSelect>
          <label className="flex h-9 items-center gap-2 text-sm text-muted">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={filters.open}
              onChange={(e) => set('open', e.target.checked ? null : 'false')}
            />
            {t('cases.openOnly')}
          </label>
        </div>

        {cases.isPending ? (
          <LoadingState />
        ) : cases.isError ? (
          <ErrorState onRetry={() => void cases.refetch()} />
        ) : cases.data.items.length === 0 ? (
          <EmptyState
            icon={FolderKanban}
            title={filtered ? t('cases.noMatch') : t('cases.empty')}
            body={filtered ? undefined : t('cases.emptyBody')}
          />
        ) : (
          <>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead className={table.thead}>
                  <tr>
                    <th scope="col" className={table.th}>
                      {t('fields.case')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.student')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.stage')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.destination')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.intake')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.counsellor')}
                    </th>
                    <th scope="col" className={table.th}>
                      {t('fields.branch')}
                    </th>
                  </tr>
                </thead>
                <tbody className={table.tbody}>
                  {cases.data.items.map((c) => (
                    <tr key={c.id} className={table.tr}>
                      <td className={table.td}>
                        <Link
                          to={`/cases/${c.id}`}
                          className="font-mono text-xs font-medium text-primary hover:underline"
                        >
                          {c.caseNumber}
                        </Link>
                      </td>
                      <td className={table.td}>
                        <Link
                          to={`/cases/${c.id}`}
                          className="font-medium text-ink hover:underline"
                        >
                          {c.student.firstName} {c.student.lastName}
                        </Link>
                        <p className="tabular text-xs text-subtle">{c.student.phone}</p>
                      </td>
                      <td className={table.td}>
                        <StageBadge stage={c.stage as CaseStage} />
                        <p className="tabular mt-0.5 text-xs text-subtle">
                          {daysSince(c.stageEnteredAt)}d
                        </p>
                      </td>
                      <td className={table.td}>{destinationName(c.destinationCountry)}</td>
                      <td className={`${table.td} tabular`}>
                        {formatIntake(c.intakeYear, c.intakeMonth)}
                      </td>
                      <td className={table.td}>
                        {c.counsellor?.name ?? (
                          <span className="text-subtle">{t('common.unassigned')}</span>
                        )}
                      </td>
                      <td className={table.td}>{c.branch.code}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={cases.data.page}
              pageSize={cases.data.pageSize}
              total={cases.data.total}
              onPage={(p) => set('page', String(p))}
            />
          </>
        )}
      </Card>
    </>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  children,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  children: React.ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <label className="w-40">
      <span className="mb-1 block text-xs font-medium text-subtle">{label}</span>
      <Select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{t('common.all')}</option>
        {children}
      </Select>
    </label>
  );
}
