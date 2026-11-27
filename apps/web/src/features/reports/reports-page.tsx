import { bsFiscalYear } from '@krama/bs-date';
import type { CaseStage } from '@krama/shared';
import { keepPreviousData, useMutation, useQuery } from '@tanstack/react-query';
import { Download } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useBranchFilter } from '../../app/branch-context';
import { Button } from '../../components/ui/button';
import { FormError, Input, Select } from '../../components/ui/field';
import { Card, CardHeader, PageHeader } from '../../components/ui/layout';
import { table } from '../../components/ui/pagination';
import { ErrorState, LoadingState } from '../../components/ui/states';
import { api, downloadFile } from '../../lib/api';
import { useCan } from '../../lib/auth';
import { formatMoney } from '../../lib/format';
import { cn, errorMessage } from '../../lib/forms';
import { toQueryString } from '../../lib/queries';
import { useNow } from '../../lib/use-now';

/** Chart colours: brand indigo + marigold, validated as a pair (CVD ΔE 40). Marigold is below 3:1
 *  on white, so the money chart always offers a table view. */
const RECEIVED = '#3F3CBB';
const REFUNDED = '#F2A33A';
const GRID = '#E5E7EB';
const AXIS = '#6B7280';

interface Funnel {
  id: string | null;
  name: string;
  enquiries: number;
  converted: number;
  cases: number;
  signed: number;
  won: number;
  lost: number;
}

interface Dashboard {
  period: { label: string };
  casesByStage: { stage: CaseStage; count: number }[];
  totals: {
    newEnquiries: number;
    convertedEnquiries: number;
    newCases: number;
    departed: number;
    visaRefused: number;
    lost: number;
    receivedPaisa: number;
    refundedPaisa: number;
    netPaisa: number;
    outstandingPaisa: number;
    openComplaints: number;
    complaintsReceived: number;
  };
  conversion: { byCounsellor: Funnel[]; byBranch: Funnel[]; byDestination: Funnel[] };
  moneyByMonth: { month: string; label: string; receivedPaisa: number; refundedPaisa: number }[];
}

const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');

export function ReportsPage() {
  const { t } = useTranslation();
  const now = useNow();
  const { branchId } = useBranchFilter();
  const canExport = useCan('export.run');
  const [mode, setMode] = useState<'fy' | 'range'>('fy');
  const [fy, setFy] = useState(() => bsFiscalYear(new Date(now)).label);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const years = useQuery({
    queryKey: ['reports', 'fiscal-years'],
    queryFn: () => api<{ startYear: number; label: string }[]>('/reports/fiscal-years'),
  });
  const period = mode === 'fy' ? { fy, branchId } : from && to ? { from, to, branchId } : null;
  const qs = period ? toQueryString(period) : '';
  const dash = useQuery({
    queryKey: ['reports', 'dashboard', qs],
    queryFn: () => api<Dashboard>(`/reports/dashboard${qs}`),
    enabled: !!period,
    placeholderData: keepPreviousData,
  });

  return (
    <div className="space-y-6">
      <PageHeader title={t('reports.title')} description={t('reports.description')} />

      {/* Filters: one row, above everything they affect. */}
      <Card className="flex flex-wrap items-end gap-3 p-4">
        <label>
          <span className="mb-1 block text-xs text-subtle">{t('reports.period')}</span>
          <Select value={mode} onChange={(e) => setMode(e.target.value as 'fy' | 'range')}>
            <option value="fy">{t('reports.fiscalYear')}</option>
            <option value="range">{t('reports.customRange')}</option>
          </Select>
        </label>
        {mode === 'fy' ? (
          <label>
            <span className="mb-1 block text-xs text-subtle">{t('reports.fiscalYear')}</span>
            <Select value={fy} onChange={(e) => setFy(e.target.value)}>
              {(years.data ?? [{ label: fy, startYear: 0 }]).map((y) => (
                <option key={y.label} value={y.label}>
                  {y.label}
                </option>
              ))}
            </Select>
          </label>
        ) : (
          <>
            <label>
              <span className="mb-1 block text-xs text-subtle">{t('payments.from')}</span>
              <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </label>
            <label>
              <span className="mb-1 block text-xs text-subtle">{t('payments.to')}</span>
              <Input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
            </label>
          </>
        )}
        <p className="pb-2 text-xs text-subtle">{t('reports.branchHint')}</p>
      </Card>

      {!period ? (
        <Card className="p-6 text-sm text-muted">{t('reports.pickRange')}</Card>
      ) : dash.isPending ? (
        <LoadingState />
      ) : dash.isError ? (
        <ErrorState
          message={errorMessage(dash.error, t) ?? undefined}
          onRetry={() => void dash.refetch()}
        />
      ) : (
        <Body data={dash.data} />
      )}

      {canExport && period && <ExportsCard qs={qs} />}
    </div>
  );
}

function Body({ data: d }: { data: Dashboard }) {
  const { t } = useTranslation();
  const tiles: [string, string, string?][] = [
    [
      t('reports.kpi.enquiries'),
      String(d.totals.newEnquiries),
      t('reports.kpi.converted', { rate: pct(d.totals.convertedEnquiries, d.totals.newEnquiries) }),
    ],
    [t('reports.kpi.cases'), String(d.totals.newCases)],
    [
      t('reports.kpi.departed'),
      String(d.totals.departed),
      t('reports.kpi.refused', { count: d.totals.visaRefused }),
    ],
    [t('reports.kpi.received'), formatMoney(d.totals.receivedPaisa)],
    [t('reports.kpi.refunded'), formatMoney(d.totals.refundedPaisa)],
    [t('reports.kpi.net'), formatMoney(d.totals.netPaisa)],
    [t('reports.kpi.outstanding'), formatMoney(d.totals.outstandingPaisa), t('reports.kpi.today')],
    [
      t('reports.kpi.complaints'),
      String(d.totals.openComplaints),
      t('reports.kpi.received_complaints', { count: d.totals.complaintsReceived }),
    ],
  ];
  return (
    <>
      <p className="text-sm font-medium text-ink">{d.period.label}</p>
      <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map(([label, value, sub]) => (
          <Card key={label} className="px-4 py-3">
            <dt className="text-xs text-subtle">{label}</dt>
            <dd className="tabular mt-1 text-lg font-semibold text-ink">{value}</dd>
            {sub && <dd className="text-xs text-muted">{sub}</dd>}
          </Card>
        ))}
      </dl>

      <div className="grid gap-6 lg:grid-cols-2">
        <StagesChart data={d.casesByStage} />
        <MoneyChart data={d.moneyByMonth} />
      </div>

      <ConversionCard conversion={d.conversion} />
    </>
  );
}

/** Single series: one hue, no legend (the title names it). */
function StagesChart({ data }: { data: Dashboard['casesByStage'] }) {
  const { t } = useTranslation();
  const rows = data.map((s) => ({ ...s, label: t(`stages.${s.stage}`) }));
  return (
    <Card>
      <CardHeader title={t('reports.casesByStage')} description={t('reports.casesByStageHint')} />
      <div
        className="h-72 p-4"
        role="img"
        aria-label={rows.map((r) => `${r.label}: ${r.count}`).join(', ')}
      >
        <ResponsiveContainer>
          <BarChart
            data={rows}
            layout="vertical"
            margin={{ left: 8, right: 16 }}
            barCategoryGap={2}
          >
            <CartesianGrid horizontal={false} stroke={GRID} />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: AXIS, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="label"
              width={110}
              tick={{ fill: AXIS, fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              cursor={{ fill: '#F8FAFC' }}
              formatter={(v) => [String(v), t('reports.cases')]}
            />
            <Bar dataKey="count" fill={RECEIVED} radius={[0, 4, 4, 0]} maxBarSize={14} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </Card>
  );
}

function MoneyChart({ data }: { data: Dashboard['moneyByMonth'] }) {
  const { t } = useTranslation();
  const [asTable, setAsTable] = useState(false);
  // Chart values in rupees for the axis; tooltips and the table use exact paisa formatting.
  const rows = data.map((m) => ({
    label: m.label.split(' ')[0]!.slice(0, 3),
    full: m.label,
    received: m.receivedPaisa / 100,
    refunded: m.refundedPaisa / 100,
    receivedPaisa: m.receivedPaisa,
    refundedPaisa: m.refundedPaisa,
  }));
  return (
    <Card>
      <CardHeader
        title={t('reports.moneyByMonth')}
        description={t('reports.moneyByMonthHint')}
        actions={
          <Button size="sm" variant="ghost" onClick={() => setAsTable((v) => !v)}>
            {asTable ? t('reports.showChart') : t('reports.showTable')}
          </Button>
        }
      />
      {asTable ? (
        <div className={cn(table.wrap, 'max-h-72 overflow-y-auto')}>
          <table className={table.table}>
            <thead className={table.thead}>
              <tr>
                <th className={table.th}>{t('reports.month')}</th>
                <th className={cn(table.th, 'text-right')}>{t('payments.received')}</th>
                <th className={cn(table.th, 'text-right')}>{t('payments.refunded')}</th>
              </tr>
            </thead>
            <tbody className={table.tbody}>
              {rows.map((r) => (
                <tr key={r.full}>
                  <td className={table.td}>{r.full}</td>
                  <td className={cn(table.td, 'tabular text-right')}>
                    {formatMoney(r.receivedPaisa)}
                  </td>
                  <td className={cn(table.td, 'tabular text-right')}>
                    {formatMoney(r.refundedPaisa)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="h-72 p-4" role="img" aria-label={t('reports.moneyByMonth')}>
          <ResponsiveContainer>
            <BarChart data={rows} barGap={2} margin={{ right: 8 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis
                dataKey="label"
                tick={{ fill: AXIS, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: AXIS, fontSize: 11 }}
                axisLine={false}
                tickLine={false}
                width={56}
                tickFormatter={(v: number) =>
                  v >= 100000 ? `${v / 100000}L` : v >= 1000 ? `${v / 1000}k` : String(v)
                }
              />
              <Tooltip
                cursor={{ fill: '#F8FAFC' }}
                labelFormatter={(_l, p) =>
                  (p?.[0]?.payload as { full?: string } | undefined)?.full ?? ''
                }
                formatter={(_v, name, item) => {
                  const row = item.payload as (typeof rows)[number];
                  return [
                    formatMoney(name === 'received' ? row.receivedPaisa : row.refundedPaisa),
                    t(`payments.${name}`),
                  ];
                }}
              />
              <Legend
                formatter={(name: string) => (
                  <span className="text-xs text-muted">{t(`payments.${name}`)}</span>
                )}
              />
              <Bar dataKey="received" fill={RECEIVED} radius={[4, 4, 0, 0]} maxBarSize={14} />
              <Bar dataKey="refunded" fill={REFUNDED} radius={[4, 4, 0, 0]} maxBarSize={14} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </Card>
  );
}

function ConversionCard({ conversion }: { conversion: Dashboard['conversion'] }) {
  const { t } = useTranslation();
  const [by, setBy] = useState<'byCounsellor' | 'byBranch' | 'byDestination'>('byCounsellor');
  const rows = conversion[by];
  const showEnquiries = by !== 'byDestination';
  return (
    <Card>
      <CardHeader
        title={t('reports.conversion')}
        description={t('reports.conversionHint')}
        actions={
          <Select
            aria-label={t('reports.groupBy')}
            value={by}
            onChange={(e) => setBy(e.target.value as typeof by)}
            className="h-8 w-44"
          >
            <option value="byCounsellor">{t('reports.by.counsellor')}</option>
            <option value="byBranch">{t('reports.by.branch')}</option>
            <option value="byDestination">{t('reports.by.destination')}</option>
          </Select>
        }
      />
      {rows.length === 0 ? (
        <p className="p-5 text-sm text-muted">{t('reports.noActivity')}</p>
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead className={table.thead}>
              <tr>
                <th className={table.th}>{t(`reports.by.${by.slice(2).toLowerCase()}`)}</th>
                {showEnquiries && (
                  <th className={cn(table.th, 'text-right')}>{t('reports.col.enquiries')}</th>
                )}
                {showEnquiries && (
                  <th className={cn(table.th, 'text-right')}>{t('reports.col.converted')}</th>
                )}
                <th className={cn(table.th, 'text-right')}>{t('reports.col.cases')}</th>
                <th className={cn(table.th, 'text-right')}>{t('reports.col.signed')}</th>
                <th className={cn(table.th, 'text-right')}>{t('reports.col.won')}</th>
                <th className={cn(table.th, 'text-right')}>{t('reports.col.lost')}</th>
              </tr>
            </thead>
            <tbody className={table.tbody}>
              {rows.map((r) => (
                <tr key={r.id ?? 'none'} className={table.tr}>
                  <td className={table.td}>{r.name || t('common.unassigned')}</td>
                  {showEnquiries && (
                    <td className={cn(table.td, 'tabular text-right')}>{r.enquiries}</td>
                  )}
                  {showEnquiries && (
                    <td className={cn(table.td, 'tabular text-right')}>
                      {r.converted}{' '}
                      <span className="text-xs text-subtle">{pct(r.converted, r.enquiries)}</span>
                    </td>
                  )}
                  <td className={cn(table.td, 'tabular text-right')}>{r.cases}</td>
                  <td className={cn(table.td, 'tabular text-right')}>
                    {r.signed} <span className="text-xs text-subtle">{pct(r.signed, r.cases)}</span>
                  </td>
                  <td className={cn(table.td, 'tabular text-right')}>{r.won}</td>
                  <td className={cn(table.td, 'tabular text-right')}>{r.lost}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

const EXPORTS = ['student-data', 'income-refunds', 'complaints'] as const;

function ExportsCard({ qs }: { qs: string }) {
  const { t } = useTranslation();
  const download = useMutation({
    mutationFn: ({ kind, format }: { kind: string; format: string }) =>
      downloadFile(`/exports/${kind}/${format}${qs}`),
  });
  return (
    <Card>
      <CardHeader title={t('reports.exports')} description={t('reports.exportsHint')} />
      <FormError message={errorMessage(download.error, t)} />
      <ul className="divide-y divide-border">
        {EXPORTS.map((kind) => (
          <li key={kind} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
            <div>
              <p className="text-sm font-medium text-ink">{t(`reports.export.${kind}.title`)}</p>
              <p className="text-xs text-muted">{t(`reports.export.${kind}.body`)}</p>
            </div>
            <div className="flex gap-2">
              {(['xlsx', 'csv'] as const).map((format) => (
                <Button
                  key={format}
                  size="sm"
                  variant="secondary"
                  loading={
                    download.isPending &&
                    download.variables?.kind === kind &&
                    download.variables.format === format
                  }
                  onClick={() => download.mutate({ kind, format })}
                >
                  <Download className="size-4" aria-hidden="true" />
                  {format.toUpperCase()}
                </Button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
