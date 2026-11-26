import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '../../components/ui/layout';
import { cn } from '../../lib/forms';

const TABS = [
  { to: 'organization', key: 'settings.organization' },
  { to: 'branches', key: 'settings.branches' },
  { to: 'team', key: 'settings.team' },
  { to: 'agreements', key: 'settings.agreements' },
  { to: 'checklists', key: 'settings.checklists' },
] as const;

export function SettingsLayout() {
  const { t } = useTranslation();
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('settings.title')} />
      <nav aria-label={t('settings.title')} className="mb-6 flex gap-1 border-b border-border">
        {TABS.map((tab) => (
          <NavLink
            key={tab.to}
            to={tab.to}
            className={({ isActive }) =>
              cn(
                '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
                isActive
                  ? 'border-primary text-primary'
                  : 'border-transparent text-muted hover:text-ink',
              )
            }
          >
            {t(tab.key)}
          </NavLink>
        ))}
      </nav>
      <Outlet />
    </div>
  );
}
