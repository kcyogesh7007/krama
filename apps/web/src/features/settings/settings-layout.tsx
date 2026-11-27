import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { PageHeader } from '../../components/ui/layout';
import { useUser } from '../../lib/auth';
import { cn } from '../../lib/forms';
import { can } from '@krama/shared';

const TABS = [
  { to: 'organization', key: 'settings.organization' },
  { to: 'branches', key: 'settings.branches' },
  { to: 'team', key: 'settings.team' },
  { to: 'agreements', key: 'settings.agreements' },
  { to: 'checklists', key: 'settings.checklists' },
  { to: 'audit', key: 'settings.audit', permission: 'audit.read' },
] as const;

export function SettingsLayout() {
  const { t } = useTranslation();
  const user = useUser();
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title={t('settings.title')} />
      <nav aria-label={t('settings.title')} className="mb-6 flex gap-1 border-b border-border">
        {TABS.filter((tab) => !('permission' in tab) || can(user.role, tab.permission)).map(
          (tab) => (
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
          ),
        )}
      </nav>
      <Outlet />
    </div>
  );
}
