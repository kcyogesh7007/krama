import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { cn } from '../../lib/forms';

/** Centered card used by all signed-out screens. */
export function AuthShell({
  title,
  description,
  children,
  footer,
  wide,
}: {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  wide?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-4 py-10">
      <div className="mb-6 flex items-center gap-2">
        <img src="/favicon.svg" alt="" className="size-8" />
        <div>
          <p className="text-lg leading-tight font-semibold text-ink">{t('app.name')}</p>
          <p className="text-xs leading-tight text-subtle">{t('app.tagline')}</p>
        </div>
      </div>
      <div
        className={cn(
          'w-full rounded-lg border border-border bg-white p-6 shadow-sm sm:p-8',
          wide ? 'max-w-2xl' : 'max-w-sm',
        )}
      >
        <h1 className="text-lg font-semibold text-ink">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-4 text-sm text-muted">{footer}</div>}
    </main>
  );
}
