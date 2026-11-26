import { useTranslation } from 'react-i18next';
import { Button } from './button';

export function Pagination({
  page,
  pageSize,
  total,
  onPage,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
}) {
  const { t } = useTranslation();
  if (total <= pageSize) return null;
  const from = (page - 1) * pageSize + 1;
  const to = Math.min(page * pageSize, total);
  return (
    <div className="flex items-center justify-between border-t border-border px-5 py-3 text-sm text-muted">
      <span className="tabular">{t('common.pageOf', { from, to, total })}</span>
      <div className="flex gap-2">
        <Button variant="secondary" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          {t('common.previous')}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={to >= total}
          onClick={() => onPage(page + 1)}
        >
          {t('common.next')}
        </Button>
      </div>
    </div>
  );
}

/** Shared table styling so every list looks the same. */
export const table = {
  wrap: 'overflow-x-auto',
  table: 'w-full text-sm',
  thead: 'border-b border-border bg-surface/60 text-left text-xs text-subtle',
  th: 'px-4 py-2 font-medium whitespace-nowrap',
  tbody: 'divide-y divide-border',
  tr: 'hover:bg-surface/60',
  td: 'px-4 py-3 align-top',
};
