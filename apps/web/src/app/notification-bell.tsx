import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router';
import { api } from '../lib/api';
import { formatDate, formatDateTime } from '../lib/format';
import { cn } from '../lib/forms';

interface Notification {
  id: string;
  type: string;
  data: Record<string, string | number>;
  entityType: 'Case' | 'Enquiry' | null;
  entityId: string | null;
  readAt: string | null;
  createdAt: string;
}

const KEY = ['notifications'] as const;

/** Reminders and student activity for the signed-in user. Refreshes every few minutes. */
export function NotificationBell() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const list = useQuery({
    queryKey: KEY,
    queryFn: () => api<{ items: Notification[]; unread: number }>('/notifications'),
    refetchInterval: 5 * 60_000,
  });
  const read = useMutation({
    mutationFn: (id: string) => api(`/notifications/${id}/read`, { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });
  const readAll = useMutation({
    mutationFn: () => api('/notifications/read-all', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: KEY }),
  });

  const unread = list.data?.unread ?? 0;
  const message = (n: Notification) =>
    t(`notifications.${n.type}`, {
      ...n.data,
      stage: n.data.stage ? t(`stages.${n.data.stage}`) : undefined,
      date: n.data.dueAt
        ? formatDate(String(n.data.dueAt))
        : n.data.expiresOn
          ? formatDate(String(n.data.expiresOn))
          : undefined,
    });

  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        className="relative rounded-md p-2 text-muted hover:bg-surface hover:text-ink"
        aria-label={
          unread ? t('notifications.labelUnread', { count: unread }) : t('notifications.label')
        }
      >
        <Bell className="size-5" aria-hidden="true" />
        {unread > 0 && (
          <span className="tabular absolute top-1 right-1 min-w-4 rounded-full bg-danger px-1 text-center text-[10px] leading-4 font-semibold text-white">
            {unread > 9 ? '9+' : unread}
          </span>
        )}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={6}
          className="z-50 w-96 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-white shadow-lg"
        >
          <div className="flex items-center justify-between border-b border-border px-4 py-2">
            <p className="text-sm font-semibold text-ink">{t('notifications.title')}</p>
            {unread > 0 && (
              <DropdownMenu.Item
                className="cursor-pointer rounded px-1 text-xs font-medium text-primary outline-none data-[highlighted]:underline"
                onSelect={(e) => {
                  e.preventDefault();
                  readAll.mutate();
                }}
              >
                {t('notifications.markAll')}
              </DropdownMenu.Item>
            )}
          </div>
          {list.data?.items.length ? (
            <div className="max-h-96 divide-y divide-border overflow-y-auto">
              {list.data.items.map((n) => (
                <DropdownMenu.Item
                  key={n.id}
                  className={cn(
                    'block w-full cursor-pointer px-4 py-3 text-left text-sm outline-none data-[highlighted]:bg-surface',
                    n.readAt ? 'text-muted' : 'text-ink',
                  )}
                  onSelect={() => {
                    if (!n.readAt) read.mutate(n.id);
                    if (n.entityId) {
                      navigate(
                        n.entityType === 'Enquiry'
                          ? `/enquiries/${n.entityId}`
                          : `/cases/${n.entityId}`,
                      );
                    }
                  }}
                >
                  <span className="flex items-start gap-2">
                    {!n.readAt && (
                      <span
                        className="mt-1.5 size-2 shrink-0 rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    )}
                    <span>
                      {message(n)}
                      <span className="tabular mt-0.5 block text-xs text-subtle">
                        {formatDateTime(n.createdAt)}
                      </span>
                    </span>
                  </span>
                </DropdownMenu.Item>
              ))}
            </div>
          ) : (
            <p className="px-4 py-6 text-center text-sm text-muted">{t('notifications.empty')}</p>
          )}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
